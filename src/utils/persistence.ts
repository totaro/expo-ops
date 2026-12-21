import type {
  DetectedBooth,
  ExhibitionProjectData,
  HallExportData,
  HallRecord,
  HallWorkflowState,
  PersistedFloorPlan,
  UploadedImage,
} from "../types/booth";
import {
  DEFAULT_WORKFLOW_STATE,
  normalizeBoothRecord,
  normalizeBoothStatus,
  normalizeCrewName,
} from "./workflow";
import { loadHtmlImage, renderImageToJpegCanvas } from "./imageHelpers";

const STORAGE_KEY = "exhibition_booth_detector_workspace_v1";
const PROJECT_STORAGE_KEY = "exhibition_booth_detector_project_v2";
const POOL_REF_PREFIX = "__IMG_POOL__:";

export const DEFAULT_EVENT_ID = "kadentaidot-2026";
export const DEFAULT_EVENT_NAME =
  "Tampere Exhibition & Sports Centre – Event Build";

export function slugifyEventId(name: string): string {
  const normalized = name
    .trim()
    .toLowerCase()
    .replace(/[äå]/g, "a")
    .replace(/ö/g, "o")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
  return normalized || `event-${Date.now()}`;
}

export function ensureUniqueEventId(
  baseSlug: string,
  existingIds: Iterable<string>
): string {
  const used = new Set(Array.from(existingIds, (id) => id.trim().toLowerCase()));
  const cleanBase = baseSlug.trim().toLowerCase() || `event-${Date.now()}`;
  if (!used.has(cleanBase)) return cleanBase;
  let suffix = 2;
  while (used.has(`${cleanBase}-${suffix}`)) {
    suffix += 1;
  }
  return `${cleanBase}-${suffix}`;
}

export function formatEventSubtitle(dates: string, venue: string): string {
  const d = dates.trim();
  const v = venue.trim();
  if (d && v) return `${d} · ${v}`;
  return d || v;
}

export function parseEventSubtitle(subtitle: string): {
  dates: string;
  venue: string;
} {
  const clean = subtitle.trim();
  if (!clean) return { dates: "", venue: "" };
  const parts = clean.split(/\s+·\s+/);
  if (parts.length >= 2) {
    return {
      dates: parts[0].trim(),
      venue: parts.slice(1).join(" · ").trim(),
    };
  }
  return { dates: clean, venue: "" };
}

export function generateHallId(): string {
  return `hall_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
}

export function createHallRecord(
  name: string,
  partial?: Partial<Omit<HallRecord, "id" | "name">>
): HallRecord {
  const booths = Array.isArray(partial?.booths)
    ? partial.booths.map(normalizeBoothRecord)
    : [];

  return {
    id: generateHallId(),
    eventId: partial?.eventId?.trim() || DEFAULT_EVENT_ID,
    ...(partial?.eventName?.trim() ? { eventName: partial.eventName.trim() } : {}),
    ...(typeof partial?.eventSubtitle === "string"
      ? { eventSubtitle: partial.eventSubtitle.trim() }
      : {}),
    name: name.trim() || "Hall A",
    customInstructions: partial?.customInstructions ?? "",
    floorPlan: partial?.floorPlan ? { ...partial.floorPlan } : null,
    booths,
    workflow: partial?.workflow
      ? sanitizeWorkflowState(partial.workflow)
      : { ...DEFAULT_WORKFLOW_STATE },
    activeModel: partial?.activeModel ?? null,
    activeReasoningDepth: partial?.activeReasoningDepth ?? null,
    durationMs: partial?.durationMs ?? null,
    hasAnalyzed: Boolean(partial?.hasAnalyzed ?? booths.length > 0),
    updatedAt: partial?.updatedAt ?? new Date().toISOString(),
  };
}

export function suggestNextHallName(halls: HallRecord[]): string {
  const used = new Set(halls.map((h) => h.name.trim().toLowerCase()));
  const letters = ["A", "E", "C", "D", "B", "F", "G", "H", "I", "J"];
  for (const letter of letters) {
    const candidate = `Hall ${letter}`;
    if (!used.has(candidate.toLowerCase())) return candidate;
  }
  let idx = halls.length + 1;
  while (used.has(`hall ${idx}`)) idx += 1;
  return `Hall ${idx}`;
}

function clampCoord(value: unknown): number {
  const num = typeof value === "number" ? value : Number(value);
  if (!Number.isFinite(num)) return 0;
  return Math.max(0, Math.min(1000, Math.round(num)));
}

function sanitizeWorkflowState(raw: unknown): HallWorkflowState {
  if (!raw || typeof raw !== "object") {
    return { ...DEFAULT_WORKFLOW_STATE };
  }
  const obj = raw as Record<string, unknown>;
  const hallMeasurementClaimedBy = normalizeCrewName(obj.hallMeasurementClaimedBy);
  const hallMeasurementCompletedBy = normalizeCrewName(obj.hallMeasurementCompletedBy);
  return {
    hallMeasurementCompleted: Boolean(obj.hallMeasurementCompleted),
    ...(hallMeasurementClaimedBy ? { hallMeasurementClaimedBy } : {}),
    ...(hallMeasurementCompletedBy ? { hallMeasurementCompletedBy } : {}),
    trussAccessMode: obj.trussAccessMode === "open_hall" ? "open_hall" : "strict",
  };
}

export function sanitizeBoothList(raw: unknown): DetectedBooth[] {
  if (!Array.isArray(raw)) return [];
  const clean: DetectedBooth[] = [];

  for (const item of raw) {
    if (!item || typeof item !== "object") continue;
    const candidate = item as {
      booth_number?: unknown;
      box_2d?: unknown;
      status?: unknown;
    };
    const boothNumber = String(candidate.booth_number ?? "").trim() || "NEW";
    if (!Array.isArray(candidate.box_2d) || candidate.box_2d.length < 4) continue;

    let ymin = clampCoord(candidate.box_2d[0]);
    let xmin = clampCoord(candidate.box_2d[1]);
    let ymax = clampCoord(candidate.box_2d[2]);
    let xmax = clampCoord(candidate.box_2d[3]);

    if (ymin > ymax) [ymin, ymax] = [ymax, ymin];
    if (xmin > xmax) [xmin, xmax] = [xmax, xmin];
    if (ymax - ymin < 2 || xmax - xmin < 2) continue;

    clean.push({
      booth_number: boothNumber,
      box_2d: [ymin, xmin, ymax, xmax],
      status: normalizeBoothStatus(candidate.status),
    });
  }

  return clean;
}

function isValidFloorPlanUrl(value: unknown): value is string {
  return (
    typeof value === "string" &&
    (value.startsWith("data:image/") || /^https?:\/\//i.test(value.trim()))
  );
}

export async function compressFloorPlanForStorage(
  image: UploadedImage
): Promise<PersistedFloorPlan> {
  if (/^https?:\/\//i.test(image.dataUrl.trim())) {
    return {
      fileName: image.fileName,
      mimeType: image.mimeType || "image/jpeg",
      dataUrl: image.dataUrl.trim(),
      width: image.width,
      height: image.height,
    };
  }

  const attempts = [
    { maxDimension: 1600, quality: 0.72 },
    { maxDimension: 1280, quality: 0.65 },
  ];

  const imgEl = await loadHtmlImage(
    image.dataUrl,
    "Could not load floor plan for local storage."
  );

  for (const { maxDimension, quality } of attempts) {
    const rendered = renderImageToJpegCanvas(
      imgEl,
      image.width,
      image.height,
      maxDimension
    );
    if (!rendered) break;

    const dataUrl = rendered.canvas.toDataURL("image/jpeg", quality);
    // Keep below typical localStorage ~5MB budget with headroom for JSON booths
    if (dataUrl.length <= 2_800_000 || maxDimension === 1280) {
      return {
        fileName: image.fileName,
        mimeType: "image/jpeg",
        dataUrl,
        width: image.width,
        height: image.height,
      };
    }
  }

  return {
    fileName: image.fileName,
    mimeType: image.mimeType,
    dataUrl: image.dataUrl,
    width: image.width,
    height: image.height,
  };
}

export function persistedFloorPlanToUploadedImage(
  plan: PersistedFloorPlan
): UploadedImage {
  const isDataUrl = plan.dataUrl.startsWith("data:");
  const base64 = isDataUrl ? plan.dataUrl.split(",")[1] || "" : "";
  const byteSize = isDataUrl ? Math.round((base64.length * 3) / 4) : 0;
  return {
    fileName: plan.fileName,
    mimeType: plan.mimeType || "image/jpeg",
    dataUrl: plan.dataUrl,
    base64,
    width: plan.width,
    height: plan.height,
    byteSize,
  };
}

function sanitizeFloorPlan(raw: unknown): PersistedFloorPlan | null {
  if (!raw || typeof raw !== "object") return null;
  const fp = raw as Partial<PersistedFloorPlan>;
  if (!isValidFloorPlanUrl(fp.dataUrl)) {
    return null;
  }
  return {
    fileName: String(fp.fileName || "floor_plan.jpg"),
    mimeType: String(fp.mimeType || "image/jpeg"),
    dataUrl: fp.dataUrl.trim(),
    width: Number(fp.width) || 1000,
    height: Number(fp.height) || 700,
  };
}

interface StoredProjectShape {
  version: 3;
  activeEventId?: string;
  eventName?: string;
  eventSubtitle?: string;
  activeHallId: string;
  halls: HallRecord[];
  savedAt: string;
  imagePool?: Record<string, string>;
}

export function saveProjectToLocalStorage(project: ExhibitionProjectData): {
  ok: boolean;
  error?: string;
} {
  // Deduplicate identical floorPlan dataUrls so duplicated halls use minimal quota
  const imagePool: Record<string, string> = {};
  const dataUrlToPoolKey = new Map<string, string>();
  let poolCounter = 0;

  const compactHalls: HallRecord[] = project.halls.map((hall) => {
    if (!hall.floorPlan?.dataUrl) return hall;
    const rawUrl = hall.floorPlan.dataUrl;
    let poolKey = dataUrlToPoolKey.get(rawUrl);
    if (!poolKey) {
      poolKey = `img_${poolCounter++}`;
      dataUrlToPoolKey.set(rawUrl, poolKey);
      imagePool[poolKey] = rawUrl;
    }
    return {
      ...hall,
      floorPlan: {
        ...hall.floorPlan,
        dataUrl: `${POOL_REF_PREFIX}${poolKey}`,
      },
    };
  });

  const normalizedEventId = project.activeEventId?.trim() || DEFAULT_EVENT_ID;
  const normalizedEventName = project.eventName?.trim() || DEFAULT_EVENT_NAME;
  const normalizedEventSubtitle = project.eventSubtitle?.trim() || "";

  const payload: StoredProjectShape = {
    version: 3,
    activeEventId: normalizedEventId,
    eventName: normalizedEventName,
    eventSubtitle: normalizedEventSubtitle,
    activeHallId: project.activeHallId,
    halls: compactHalls,
    savedAt: project.savedAt,
    imagePool,
  };

  try {
    window.localStorage.setItem(PROJECT_STORAGE_KEY, JSON.stringify(payload));
    return { ok: true };
  } catch (err) {
    // Fallback: keep only the active hall's image to fit inside quota
    try {
      const activeHall = project.halls.find((h) => h.id === project.activeHallId);
      const fallbackPool: Record<string, string> = {};
      if (activeHall?.floorPlan?.dataUrl) {
        fallbackPool.active = activeHall.floorPlan.dataUrl;
      }
      const fallbackHalls: HallRecord[] = project.halls.map((hall) => {
        if (hall.id === project.activeHallId && hall.floorPlan?.dataUrl) {
          return {
            ...hall,
            floorPlan: {
              ...hall.floorPlan,
              dataUrl: `${POOL_REF_PREFIX}active`,
            },
          };
        }
        return {
          ...hall,
          floorPlan: null,
        };
      });
      const fallbackPayload: StoredProjectShape = {
        version: 3,
        activeEventId: normalizedEventId,
        eventName: normalizedEventName,
        eventSubtitle: normalizedEventSubtitle,
        activeHallId: project.activeHallId,
        halls: fallbackHalls,
        savedAt: project.savedAt,
        imagePool: fallbackPool,
      };
      window.localStorage.setItem(PROJECT_STORAGE_KEY, JSON.stringify(fallbackPayload));
      return {
        ok: false,
        error:
          "Browser storage is tight — saved all booth data and the active hall image.",
      };
    } catch {
      // Last resort: save all booth data without any floor plan images
      try {
        const noImgPayload: StoredProjectShape = {
          version: 3,
          activeEventId: normalizedEventId,
          eventName: normalizedEventName,
          eventSubtitle: normalizedEventSubtitle,
          activeHallId: project.activeHallId,
          halls: project.halls.map((h) => ({ ...h, floorPlan: null })),
          savedAt: project.savedAt,
          imagePool: {},
        };
        window.localStorage.setItem(PROJECT_STORAGE_KEY, JSON.stringify(noImgPayload));
        return {
          ok: false,
          error:
            "Browser storage is full for images — all halls and booth statuses were saved without images.",
        };
      } catch {
        return {
          ok: false,
          error:
            err instanceof Error
              ? err.message
              : "Could not save project to browser storage.",
        };
      }
    }
  }
}

export function sanitizeHallRecord(
  raw: unknown,
  imagePool?: Record<string, string>,
  fallbackName = "Hall A",
  fallbackEvent?: { eventId?: string; eventName?: string; eventSubtitle?: string }
): HallRecord | null {
  if (!raw || typeof raw !== "object") return null;
  const obj = raw as Partial<HallRecord> & { event_id?: unknown; event_name?: unknown; event_dates?: unknown };
  const id = typeof obj.id === "string" && obj.id.trim() ? obj.id : generateHallId();
  const rawEventId =
    typeof obj.eventId === "string" && obj.eventId.trim()
      ? obj.eventId.trim()
      : typeof obj.event_id === "string" && obj.event_id.trim()
        ? obj.event_id.trim()
        : fallbackEvent?.eventId?.trim() || DEFAULT_EVENT_ID;
  const rawEventName =
    typeof obj.eventName === "string" && obj.eventName.trim()
      ? obj.eventName.trim()
      : typeof obj.event_name === "string" && obj.event_name.trim()
        ? obj.event_name.trim()
        : fallbackEvent?.eventName?.trim() || undefined;
  const rawEventSubtitle =
    typeof obj.eventSubtitle === "string"
      ? obj.eventSubtitle.trim()
      : typeof obj.event_dates === "string"
        ? obj.event_dates.trim()
        : fallbackEvent?.eventSubtitle;
  const name = typeof obj.name === "string" && obj.name.trim() ? obj.name.trim() : fallbackName;
  const booths = sanitizeBoothList(obj.booths);

  let floorPlan: PersistedFloorPlan | null = null;
  if (obj.floorPlan && typeof obj.floorPlan === "object") {
    const fp = obj.floorPlan as Partial<PersistedFloorPlan>;
    let dataUrl = typeof fp.dataUrl === "string" ? fp.dataUrl : "";
    if (dataUrl.startsWith(POOL_REF_PREFIX) && imagePool) {
      const refKey = dataUrl.slice(POOL_REF_PREFIX.length);
      dataUrl = imagePool[refKey] ?? "";
    }
    if (isValidFloorPlanUrl(dataUrl)) {
      floorPlan = {
        fileName: String(fp.fileName || "floor_plan.jpg"),
        mimeType: String(fp.mimeType || "image/jpeg"),
        dataUrl: dataUrl.trim(),
        width: Number(fp.width) || 1000,
        height: Number(fp.height) || 700,
      };
    }
  }

  return {
    id,
    eventId: rawEventId,
    ...(rawEventName ? { eventName: rawEventName } : {}),
    ...(typeof rawEventSubtitle === "string" ? { eventSubtitle: rawEventSubtitle } : {}),
    name,
    customInstructions: typeof obj.customInstructions === "string" ? obj.customInstructions : "",
    floorPlan,
    booths,
    workflow: sanitizeWorkflowState(obj.workflow),
    activeModel: typeof obj.activeModel === "string" ? obj.activeModel : null,
    activeReasoningDepth:
      typeof obj.activeReasoningDepth === "string" ? obj.activeReasoningDepth : null,
    durationMs: typeof obj.durationMs === "number" ? obj.durationMs : null,
    hasAnalyzed: Boolean(obj.hasAnalyzed ?? booths.length > 0),
    updatedAt: typeof obj.updatedAt === "string" ? obj.updatedAt : new Date().toISOString(),
  };
}

export function loadProjectFromLocalStorage(): {
  project: ExhibitionProjectData;
  migratedFromLegacy: boolean;
} | null {
  try {
    const rawProject = window.localStorage.getItem(PROJECT_STORAGE_KEY);
    if (rawProject) {
      const parsed = JSON.parse(rawProject) as Partial<StoredProjectShape>;
      if (parsed && typeof parsed === "object" && Array.isArray(parsed.halls)) {
        const imagePool =
          parsed.imagePool && typeof parsed.imagePool === "object"
            ? parsed.imagePool
            : undefined;
        const fallbackEvent = {
          eventId:
            typeof parsed.activeEventId === "string" && parsed.activeEventId.trim()
              ? parsed.activeEventId.trim()
              : DEFAULT_EVENT_ID,
          eventName:
            typeof parsed.eventName === "string" && parsed.eventName.trim()
              ? parsed.eventName.trim()
              : DEFAULT_EVENT_NAME,
          eventSubtitle:
            typeof parsed.eventSubtitle === "string"
              ? parsed.eventSubtitle.trim()
              : "",
        };
        const halls = parsed.halls
          .map((h, i) => sanitizeHallRecord(h, imagePool, `Hall ${i + 1}`, fallbackEvent))
          .filter((h): h is HallRecord => h !== null);

        if (halls.length > 0) {
          const activeHallId = halls.some((h) => h.id === parsed.activeHallId)
            ? (parsed.activeHallId as string)
            : halls[0].id;
          const activeHall = halls.find((h) => h.id === activeHallId) ?? halls[0];
          const activeEventId =
            typeof parsed.activeEventId === "string" &&
            parsed.activeEventId.trim() &&
            halls.some((h) => h.eventId === parsed.activeEventId!.trim())
              ? parsed.activeEventId.trim()
              : activeHall.eventId || DEFAULT_EVENT_ID;
          return {
            project: {
              version: 3,
              activeEventId,
              eventName: activeHall.eventName || fallbackEvent.eventName,
              eventSubtitle:
                typeof activeHall.eventSubtitle === "string"
                  ? activeHall.eventSubtitle
                  : fallbackEvent.eventSubtitle,
              activeHallId,
              halls,
              savedAt:
                typeof parsed.savedAt === "string"
                  ? parsed.savedAt
                  : new Date().toISOString(),
            },
            migratedFromLegacy: false,
          };
        }
      }
    }
  } catch {
    // Fall through to legacy migration check
  }

  // Automatic migration from Sprint 1–3 single-hall storage
  const legacy = loadWorkspaceFromLocalStorage();
  if (legacy) {
    const legacyEventName =
      typeof legacy.eventName === "string" && legacy.eventName.trim()
        ? legacy.eventName.trim()
        : DEFAULT_EVENT_NAME;
    const legacyEventSubtitle =
      typeof legacy.eventSubtitle === "string" ? legacy.eventSubtitle.trim() : "";
    const migratedHall = createHallRecord(legacy.hallName?.trim() || "Hall A", {
      eventId: legacy.eventId?.trim() || DEFAULT_EVENT_ID,
      eventName: legacyEventName,
      eventSubtitle: legacyEventSubtitle,
      customInstructions: legacy.customInstructions ?? "",
      floorPlan: legacy.floorPlan,
      booths: legacy.booths,
      workflow: legacy.workflow ?? { ...DEFAULT_WORKFLOW_STATE },
      activeModel: legacy.activeModel ?? null,
      activeReasoningDepth: legacy.activeReasoningDepth ?? null,
      durationMs: legacy.durationMs ?? null,
      hasAnalyzed: legacy.booths.length > 0,
      updatedAt: legacy.savedAt,
    });
    const project: ExhibitionProjectData = {
      version: 3,
      activeEventId: migratedHall.eventId,
      eventName: legacyEventName,
      eventSubtitle: legacyEventSubtitle,
      activeHallId: migratedHall.id,
      halls: [migratedHall],
      savedAt: new Date().toISOString(),
    };
    saveProjectToLocalStorage(project);
    return { project, migratedFromLegacy: true };
  }

  return null;
}

export function clearProjectFromLocalStorage(): void {
  try {
    window.localStorage.removeItem(PROJECT_STORAGE_KEY);
    window.localStorage.removeItem(STORAGE_KEY);
  } catch {
    // Ignore storage errors on clear
  }
}

function loadWorkspaceFromLocalStorage(): HallExportData | null {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<HallExportData>;
    if (!parsed || typeof parsed !== "object") return null;

    const booths = sanitizeBoothList(parsed.booths);
    const floorPlan = sanitizeFloorPlan(parsed.floorPlan);

    return {
      version: parsed.version === 2 ? 2 : 1,
      eventName:
        typeof parsed.eventName === "string" ? parsed.eventName.trim() : undefined,
      eventSubtitle:
        typeof parsed.eventSubtitle === "string"
          ? parsed.eventSubtitle.trim()
          : undefined,
      hallName: typeof parsed.hallName === "string" ? parsed.hallName : "",
      customInstructions:
        typeof parsed.customInstructions === "string" ? parsed.customInstructions : "",
      savedAt: typeof parsed.savedAt === "string" ? parsed.savedAt : new Date().toISOString(),
      floorPlan,
      booths,
      workflow: sanitizeWorkflowState(parsed.workflow),
      activeModel: typeof parsed.activeModel === "string" ? parsed.activeModel : null,
      activeReasoningDepth:
        typeof parsed.activeReasoningDepth === "string"
          ? parsed.activeReasoningDepth
          : null,
      durationMs: typeof parsed.durationMs === "number" ? parsed.durationMs : null,
    };
  } catch {
    return null;
  }
}

export function parseImportedHallJson(rawText: string): {
  project?: ExhibitionProjectData;
  eventId?: string;
  eventName?: string;
  eventSubtitle?: string;
  hallName?: string;
  customInstructions?: string;
  floorPlan?: PersistedFloorPlan | null;
  booths: DetectedBooth[];
  workflow?: HallWorkflowState;
  activeModel?: string | null;
  activeReasoningDepth?: string | null;
  durationMs?: number | null;
} {
  let parsed: unknown;
  try {
    parsed = JSON.parse(rawText);
  } catch {
    throw new Error("Selected file is not valid JSON.");
  }

  // Allow importing a raw array of booths (from Sprint 1 exports)
  if (Array.isArray(parsed)) {
    const booths = sanitizeBoothList(parsed);
    return { booths, workflow: { ...DEFAULT_WORKFLOW_STATE } };
  }

  if (!parsed || typeof parsed !== "object") {
    throw new Error("Hall JSON must be an object or an array of booths.");
  }

  // Support importing a full multi-hall project export (version: 3)
  const maybeProject = parsed as Partial<ExhibitionProjectData>;
  if (maybeProject.version === 3 && Array.isArray(maybeProject.halls)) {
    const fallbackEvent = {
      eventId:
        typeof maybeProject.activeEventId === "string" && maybeProject.activeEventId.trim()
          ? maybeProject.activeEventId.trim()
          : DEFAULT_EVENT_ID,
      eventName:
        typeof maybeProject.eventName === "string" && maybeProject.eventName.trim()
          ? maybeProject.eventName.trim()
          : DEFAULT_EVENT_NAME,
      eventSubtitle:
        typeof maybeProject.eventSubtitle === "string"
          ? maybeProject.eventSubtitle.trim()
          : "",
    };
    const halls = maybeProject.halls
      .map((h, i) => sanitizeHallRecord(h, undefined, `Hall ${i + 1}`, fallbackEvent))
      .filter((h): h is HallRecord => h !== null);
    if (halls.length === 0) {
      throw new Error("Project JSON does not contain any valid halls.");
    }
    const activeHallId = halls.some((h) => h.id === maybeProject.activeHallId)
      ? (maybeProject.activeHallId as string)
      : halls[0].id;
    const activeHall = halls.find((h) => h.id === activeHallId) ?? halls[0];
    return {
      project: {
        version: 3,
        activeEventId: activeHall.eventId || fallbackEvent.eventId,
        eventName: activeHall.eventName || fallbackEvent.eventName,
        eventSubtitle:
          typeof activeHall.eventSubtitle === "string"
            ? activeHall.eventSubtitle
            : fallbackEvent.eventSubtitle,
        activeHallId,
        halls,
        savedAt:
          typeof maybeProject.savedAt === "string"
            ? maybeProject.savedAt
            : new Date().toISOString(),
      },
      booths: [],
    };
  }

  const obj = parsed as Partial<HallExportData> & { event_id?: unknown };
  if (!Array.isArray(obj.booths)) {
    throw new Error("Hall JSON is missing a valid 'booths' array.");
  }

  const booths = sanitizeBoothList(obj.booths);
  let floorPlan: PersistedFloorPlan | null | undefined = undefined;

  if (obj.floorPlan && typeof obj.floorPlan === "object") {
    floorPlan = sanitizeFloorPlan(obj.floorPlan) ?? undefined;
  } else if (obj.floorPlan === null) {
    floorPlan = null;
  }

  const eventId =
    typeof obj.eventId === "string" && obj.eventId.trim()
      ? obj.eventId.trim()
      : typeof obj.event_id === "string" && obj.event_id.trim()
        ? obj.event_id.trim()
        : undefined;

  return {
    eventId,
    eventName:
      typeof obj.eventName === "string" && obj.eventName.trim()
        ? obj.eventName.trim()
        : undefined,
    eventSubtitle:
      typeof obj.eventSubtitle === "string" ? obj.eventSubtitle.trim() : undefined,
    hallName: typeof obj.hallName === "string" ? obj.hallName : undefined,
    customInstructions:
      typeof obj.customInstructions === "string" ? obj.customInstructions : undefined,
    floorPlan,
    booths,
    workflow: obj.workflow ? sanitizeWorkflowState(obj.workflow) : { ...DEFAULT_WORKFLOW_STATE },
    activeModel: typeof obj.activeModel === "string" ? obj.activeModel : null,
    activeReasoningDepth:
      typeof obj.activeReasoningDepth === "string" ? obj.activeReasoningDepth : null,
    durationMs: typeof obj.durationMs === "number" ? obj.durationMs : null,
  };
}

export function sanitizeFileName(name: string): string {
  const cleaned = name
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9-_]+/g, "_")
    .replace(/^_+|_+$/g, "");
  return cleaned || "hall_layout";
}
