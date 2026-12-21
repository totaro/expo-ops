import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { ChangeEvent } from "react";
import {
  AlertCircle,
  AlertTriangle,
  CheckCircle2,
  ChevronDown,
  Cloud,
  CloudOff,
  CloudUpload,
  Download,
  Eye,
  Flag,
  LayoutGrid,
  Loader2,
  Lock,
  LockOpen,
  Pencil,
  RotateCcw,
  ShieldAlert,
  ShieldCheck,
  SlidersHorizontal,
  Sparkles,
  Upload,
  Users,
  X,
} from "lucide-react";
import { InputSidebar } from "./components/InputSidebar";
import { FloorPlanCanvas } from "./components/FloorPlanCanvas";
import type { ViewTool } from "./components/FloorPlanCanvas";
import { InspectorDrawer } from "./components/InspectorDrawer";
import type { InspectorTab } from "./components/InspectorDrawer";
import { HallSwitcherMenu } from "./components/HallSwitcherMenu";
import { AllHallsOverviewModal } from "./components/AllHallsOverviewModal";
import { EventSwitcherMenu } from "./components/EventSwitcherMenu";
import { AdminPinModal } from "./components/AdminPinModal";
import {
  createSampleFloorPlanAssets,
  prepareImageForApi,
} from "./utils/imageHelpers";
import {
  clearProjectFromLocalStorage,
  compressFloorPlanForStorage,
  createHallRecord,
  DEFAULT_EVENT_ID,
  DEFAULT_EVENT_NAME,
  ensureUniqueEventId,
  loadProjectFromLocalStorage,
  parseImportedHallJson,
  persistedFloorPlanToUploadedImage,
  sanitizeFileName,
  saveProjectToLocalStorage,
  slugifyEventId,
  suggestNextHallName,
} from "./utils/persistence";
import {
  createHallSyncSnapshot,
  deleteHallFromSupabase,
  deleteHallsFromSupabase,
  fetchAllHallsFromSupabase,
  HALLS_TABLE,
  isRemoteHttpUrl,
  isSupabaseConfigured,
  rowToHallRecord,
  supabase,
  uploadFloorPlanToSupabase,
  upsertHallToSupabase,
} from "./utils/supabaseClient";
import type { SupabaseHallRow } from "./utils/supabaseClient";
import {
  collectKnownCrewNames,
  computeHallProgress,
  countActiveCrewAssignmentsInHall,
  createDefaultBoothStatus,
  DEFAULT_CREW_PRESETS,
  DEFAULT_WORKFLOW_STATE,
  doesBoothMatchCrew,
  isStageCompletedValue,
  normalizeBoothRecord,
  normalizeBoothStatus,
  ROLE_OPTIONS,
  roleToStageKey,
  summarizeHallsProgress,
  TRACKED_STAGE_LABELS,
  updateStageCrewMap,
} from "./utils/workflow";
import type {
  ActiveRole,
  BoothStatus,
  DetectedBooth,
  EditTool,
  ExhibitionEventSummary,
  ExhibitionProjectData,
  GeminiModelId,
  HallExportData,
  HallRecord,
  HallWorkflowState,
  PersistedFloorPlan,
  ReasoningDepth,
  TrackedStageKey,
  TrussAccessMode,
  TrussStatus,
  UploadedImage,
  WorkspaceMode,
} from "./types/booth";

interface StartJobResponse {
  jobId?: string;
  status?: "running" | "completed" | "failed";
  statusText?: string;
  booths?: DetectedBooth[];
  model?: string;
  reasoningDepth?: string;
  durationMs?: number;
  error?: string;
  details?: string;
}

interface PollJobResponse {
  jobId?: string;
  status?: "running" | "completed" | "failed";
  statusText?: string;
  elapsedMs?: number;
  booths?: DetectedBooth[];
  model?: string;
  reasoningDepth?: string;
  durationMs?: number;
  error?: string;
  details?: string;
}

function defaultHallNameFromFile(fileName: string): string {
  return fileName.replace(/\.[^/.]+$/, "").replace(/[_-]+/g, " ").trim();
}

async function parseJsonSafely<T>(response: Response): Promise<T> {
  const rawText = await response.text();
  if (!rawText) {
    throw new Error(`Empty response from server (HTTP ${response.status}).`);
  }

  try {
    return JSON.parse(rawText) as T;
  } catch {
    const trimmed = rawText.trim();
    if (trimmed.startsWith("<")) {
      throw new Error(
        `Server returned an HTML error page (HTTP ${response.status} ${response.statusText || "Error"}). Please try again shortly.`
      );
    }
    throw new Error(
      `Invalid JSON response from server (HTTP ${response.status}): ${trimmed.slice(0, 140)}`
    );
  }
}

const ADMIN_SESSION_KEY = "exhibition_admin_session_v1";
const ACTIVE_CREW_STORAGE_KEY = "exhibition_active_crew_v1";

export default function App() {
  const [initialHall] = useState<HallRecord>(() =>
    createHallRecord("Hall A", {
      eventId: DEFAULT_EVENT_ID,
      eventName: DEFAULT_EVENT_NAME,
      eventSubtitle: "",
    })
  );

  const [activeEventId, setActiveEventId] = useState<string>(DEFAULT_EVENT_ID);
  const [eventName, setEventName] = useState<string>(DEFAULT_EVENT_NAME);
  const [eventSubtitle, setEventSubtitle] = useState<string>("");
  const [halls, setHalls] = useState<HallRecord[]>(() => [initialHall]);
  const [activeHallId, setActiveHallId] = useState<string>(() => initialHall.id);
  const [isOverviewOpen, setIsOverviewOpen] = useState(false);
  const [isSetupSidebarOpen, setIsSetupSidebarOpen] = useState(false);
  const [isMobileControlsOpen, setIsMobileControlsOpen] = useState(false);
  const [isAdminUnlocked, setIsAdminUnlocked] = useState(false);
  const [adminSessionToken, setAdminSessionToken] = useState<string | null>(null);
  const [supervisorViewMode, setSupervisorViewMode] = useState<"demo" | "admin">("demo");
  const [isPinModalOpen, setIsPinModalOpen] = useState(false);

  const [floorPlan, setFloorPlan] = useState<UploadedImage | null>(null);
  const [referenceExample, setReferenceExample] = useState<UploadedImage | null>(null);
  const [instructions, setInstructions] = useState("");
  const [selectedModel, setSelectedModel] = useState<GeminiModelId>("gemini-3.8-flash");
  const [reasoningDepth, setReasoningDepth] = useState<ReasoningDepth>("MEDIUM");

  const [hallName, setHallName] = useState("Hall A");
  const [booths, setBooths] = useState<DetectedBooth[]>([]);
  const [hasAnalyzed, setHasAnalyzed] = useState(false);
  const [durationMs, setDurationMs] = useState<number | null>(null);
  const [activeModel, setActiveModel] = useState<string | null>(null);
  const [activeReasoningDepth, setActiveReasoningDepth] = useState<string | null>(null);
  const [isAnalyzing, setIsAnalyzing] = useState(false);
  const [loadingText, setLoadingText] = useState("Detecting exhibition booths...");
  const [elapsedSeconds, setElapsedSeconds] = useState(0);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [errorDetails, setErrorDetails] = useState<string | null>(null);
  const [noticeMessage, setNoticeMessage] = useState<string | null>(null);
  const [saveStatusMessage, setSaveStatusMessage] = useState<string | null>(null);

  const [workspaceMode, setWorkspaceMode] = useState<WorkspaceMode>("view");
  const [editTool, setEditTool] = useState<EditTool>("select");
  const [viewTool, setViewTool] = useState<ViewTool>("inspect");
  const [activeRole, setActiveRole] = useState<ActiveRole>("supervisor");
  const [activeCrew, setActiveCrew] = useState<string>(() => {
    try {
      const saved = window.localStorage.getItem(ACTIVE_CREW_STORAGE_KEY);
      if (saved && saved.trim()) return saved.trim();
    } catch {
      // Ignore storage errors
    }
    return DEFAULT_CREW_PRESETS[0];
  });
  const [isCustomCrewMode, setIsCustomCrewMode] = useState(false);
  const [onlyMyCrewFilter, setOnlyMyCrewFilter] = useState(false);
  const [supervisorCrewFilter, setSupervisorCrewFilter] = useState("");
  const [hallWorkflow, setHallWorkflow] = useState<HallWorkflowState>({
    ...DEFAULT_WORKFLOW_STATE,
  });

  useEffect(() => {
    try {
      window.localStorage.setItem(ACTIVE_CREW_STORAGE_KEY, activeCrew.trim());
    } catch {
      // Ignore storage errors
    }
  }, [activeCrew]);
  const [zoneSelectedIndices, setZoneSelectedIndices] = useState<number[]>([]);
  const [requestedDrawerTab, setRequestedDrawerTab] = useState<InspectorTab | null>(null);
  const [showOverlay, setShowOverlay] = useState(true);
  const [hoveredIndex, setHoveredIndex] = useState<number | null>(null);
  const [selectedIndex, setSelectedIndex] = useState<number | null>(null);
  const [autoFocusBoothInput, setAutoFocusBoothInput] = useState(false);
  const [isDrawerOpen, setIsDrawerOpen] = useState(() =>
    typeof window !== "undefined" ? window.innerWidth >= 1024 : true
  );

  const [storageFloorPlan, setStorageFloorPlan] = useState<PersistedFloorPlan | null>(null);
  const [isHydrated, setIsHydrated] = useState(false);

  // Supabase Cloud Sync state
  const [cloudStatus, setCloudStatus] = useState<
    "local" | "connecting" | "connected" | "error"
  >(isSupabaseConfigured ? "connecting" : "local");
  const [cloudError, setCloudError] = useState<string | null>(null);
  const [isPushingToCloud, setIsPushingToCloud] = useState(false);

  const activeRunIdRef = useRef(0);
  const importInputRef = useRef<HTMLInputElement>(null);
  const boothsLengthRef = useRef(0);
  const cloudReadyRef = useRef(false);
  const isRemoteUpdateRef = useRef(false);
  const remoteResetTimerRef = useRef<number | null>(null);
  const lastPushedSnapshotsRef = useRef<Map<string, string>>(new Map());
  const uploadingFloorPlanHallIdsRef = useRef<Set<string>>(new Set());
  const activeHallIdRef = useRef(activeHallId);
  const activeEventIdRef = useRef(activeEventId);
  const storageFloorPlanRef = useRef<PersistedFloorPlan | null>(null);
  const eventNameRef = useRef(eventName);
  const eventSubtitleRef = useRef(eventSubtitle);

  useEffect(() => {
    activeHallIdRef.current = activeHallId;
  }, [activeHallId]);
  useEffect(() => {
    activeEventIdRef.current = activeEventId;
  }, [activeEventId]);
  useEffect(() => {
    storageFloorPlanRef.current = storageFloorPlan;
  }, [storageFloorPlan]);
  useEffect(() => {
    eventNameRef.current = eventName;
  }, [eventName]);
  useEffect(() => {
    eventSubtitleRef.current = eventSubtitle;
  }, [eventSubtitle]);

  useEffect(() => {
    boothsLengthRef.current = booths.length;
  }, [booths.length]);

  const applyHallToWorkspace = useCallback((hall: HallRecord) => {
    setHallName(hall.name || "Hall A");
    setInstructions(hall.customInstructions ?? "");
    setBooths(hall.booths);
    boothsLengthRef.current = hall.booths.length;
    setHallWorkflow(
      hall.workflow
        ? { ...hall.workflow }
        : { ...DEFAULT_WORKFLOW_STATE }
    );
    setActiveModel(hall.activeModel ?? null);
    setActiveReasoningDepth(hall.activeReasoningDepth ?? null);
    setDurationMs(hall.durationMs ?? null);
    if (hall.floorPlan) {
      setFloorPlan(persistedFloorPlanToUploadedImage(hall.floorPlan));
      setStorageFloorPlan(hall.floorPlan);
    } else {
      setFloorPlan(null);
      setStorageFloorPlan(null);
    }
    const analyzed = Boolean(hall.hasAnalyzed || hall.booths.length > 0);
    setHasAnalyzed(analyzed);
    setShowOverlay(analyzed);
  }, []);

  // Hydrate saved multi-hall project from localStorage once on mount (auto-migrating legacy v1)
  useEffect(() => {
    const loaded = loadProjectFromLocalStorage();
    if (loaded) {
      const { project, migratedFromLegacy } = loaded;
      const targetHall =
        project.halls.find((h) => h.id === project.activeHallId) ??
        project.halls[0];
      const nextEventId = targetHall.eventId || project.activeEventId || DEFAULT_EVENT_ID;
      setHalls(project.halls);
      setActiveEventId(nextEventId);
      setActiveHallId(targetHall.id);
      const nextEventName =
        targetHall.eventName?.trim() || project.eventName?.trim() || DEFAULT_EVENT_NAME;
      const nextEventSubtitle =
        typeof targetHall.eventSubtitle === "string"
          ? targetHall.eventSubtitle
          : typeof project.eventSubtitle === "string"
            ? project.eventSubtitle.trim()
            : "";
      setEventName(nextEventName);
      setEventSubtitle(nextEventSubtitle);
      applyHallToWorkspace(targetHall);

      if (targetHall.booths.length > 0) {
        setIsSetupSidebarOpen(false);
      }

      if (migratedFromLegacy) {
        setNoticeMessage(`Migrated your existing workspace into ${targetHall.name}.`);
      }

      if (
        project.halls.length > 1 ||
        targetHall.floorPlan ||
        targetHall.booths.length > 0 ||
        targetHall.customInstructions.trim()
      ) {
        setSaveStatusMessage("Restored from local storage");
      }
    }
    setIsHydrated(true);
  }, [applyHallToWorkspace]);

  // Initial Supabase load & Realtime multi-device subscription
  useEffect(() => {
    if (!supabase || !isSupabaseConfigured) {
      setCloudStatus("local");
      return;
    }

    let cancelled = false;
    const markRemoteUpdate = () => {
      isRemoteUpdateRef.current = true;
      if (remoteResetTimerRef.current !== null) {
        window.clearTimeout(remoteResetTimerRef.current);
      }
      remoteResetTimerRef.current = window.setTimeout(() => {
        isRemoteUpdateRef.current = false;
        remoteResetTimerRef.current = null;
      }, 300);
    };

    const snapshotHall = createHallSyncSnapshot;

    const loadInitialCloud = async () => {
      try {
        setCloudStatus("connecting");
        setCloudError(null);
        const result = await fetchAllHallsFromSupabase();
        if (cancelled) return;

        if (result.halls.length > 0) {
          markRemoteUpdate();

          const snapMap = new Map<string, string>();
          for (const h of result.halls) {
            snapMap.set(
              h.id,
              snapshotHall(
                h,
                h.eventName || eventNameRef.current || DEFAULT_EVENT_NAME,
                h.eventSubtitle ?? ""
              )
            );
          }
          lastPushedSnapshotsRef.current = snapMap;

          // Keep active hall if still present; otherwise prefer default event 'kadentaidot-2026'
          const preferredEventId = result.halls.some(
            (h) => h.eventId === activeEventIdRef.current
          )
            ? activeEventIdRef.current
            : result.halls.some((h) => h.eventId === DEFAULT_EVENT_ID)
              ? DEFAULT_EVENT_ID
              : result.halls[0].eventId;
          const targetHall =
            result.halls.find(
              (h) =>
                h.id === activeHallIdRef.current &&
                h.eventId === preferredEventId
            ) ??
            result.halls.find((h) => h.eventId === preferredEventId) ??
            result.halls[0];

          setHalls(result.halls);
          setActiveEventId(targetHall.eventId || DEFAULT_EVENT_ID);
          setActiveHallId(targetHall.id);
          setEventName(
            targetHall.eventName || result.eventName || DEFAULT_EVENT_NAME
          );
          setEventSubtitle(
            typeof targetHall.eventSubtitle === "string"
              ? targetHall.eventSubtitle
              : result.eventSubtitle ?? ""
          );
          applyHallToWorkspace(targetHall);
          if (targetHall.booths.length > 0) {
            setIsSetupSidebarOpen(false);
          }
          setSaveStatusMessage("Synced with cloud");
        } else {
          // Keep local halls visible until Admin clicks "Push Local Halls to Cloud"
          const localLoaded = loadProjectFromLocalStorage();
          if (localLoaded) {
            const snapMap = new Map<string, string>();
            for (const h of localLoaded.project.halls) {
              snapMap.set(
                h.id,
                snapshotHall(
                  h,
                  h.eventName || localLoaded.project.eventName || eventNameRef.current,
                  typeof h.eventSubtitle === "string"
                    ? h.eventSubtitle
                    : localLoaded.project.eventSubtitle ?? eventSubtitleRef.current
                )
              );
            }
            lastPushedSnapshotsRef.current = snapMap;
          }
        }

        cloudReadyRef.current = true;
        setCloudStatus("connected");
      } catch (err) {
        if (cancelled) return;
        const msg =
          err instanceof Error ? err.message : "Failed to connect to Supabase.";
        setCloudStatus("error");
        setCloudError(msg);
      }
    };

    void loadInitialCloud();

    const channel = supabase
      .channel("exhibition_halls_realtime")
      .on(
        "postgres_changes",
        { event: "*", schema: "public", table: HALLS_TABLE },
        (payload) => {
          if (cancelled) return;

          if (payload.eventType === "DELETE") {
            const deletedId = (payload.old as { id?: string } | null)?.id;
            if (!deletedId) return;
            markRemoteUpdate();
            lastPushedSnapshotsRef.current.delete(deletedId);
            setHalls((prev) => {
              const remaining = prev.filter((h) => h.id !== deletedId);
              if (remaining.length === prev.length || remaining.length === 0) {
                return prev;
              }
              if (deletedId === activeHallIdRef.current) {
                const sameEventHall = remaining.find(
                  (h) => h.eventId === activeEventIdRef.current
                );
                const nextHall = sameEventHall ?? remaining[0];
                setActiveEventId(nextHall.eventId || DEFAULT_EVENT_ID);
                setActiveHallId(nextHall.id);
                setEventName(nextHall.eventName || DEFAULT_EVENT_NAME);
                setEventSubtitle(nextHall.eventSubtitle ?? "");
                applyHallToWorkspace(nextHall);
              }
              return remaining;
            });
            return;
          }

          const newRow = payload.new as SupabaseHallRow | null;
          if (!newRow || !newRow.id) return;

          const {
            hall: remoteHall,
            eventName: remoteEvName,
            eventSubtitle: remoteEvDates,
          } = rowToHallRecord(newRow);

          const effectiveEvName =
            remoteHall.eventName || remoteEvName || DEFAULT_EVENT_NAME;
          const effectiveEvDates =
            typeof remoteHall.eventSubtitle === "string"
              ? remoteHall.eventSubtitle
              : typeof remoteEvDates === "string"
                ? remoteEvDates
                : "";
          const incomingSnap = snapshotHall(
            remoteHall,
            effectiveEvName,
            effectiveEvDates
          );

          // Skip self-echo when content matches what this tab already pushed
          if (lastPushedSnapshotsRef.current.get(remoteHall.id) === incomingSnap) {
            return;
          }

          markRemoteUpdate();
          lastPushedSnapshotsRef.current.set(remoteHall.id, incomingSnap);

          setHalls((prev) => {
            const existing = prev.find((h) => h.id === remoteHall.id);
            if (!existing) return [...prev, remoteHall];
            // Preserve existing floor_plan_url or local base64 image if incoming row has null floor_plan_url
            const mergedHall: HallRecord = {
              ...remoteHall,
              floorPlan: remoteHall.floorPlan ?? existing.floorPlan ?? null,
            };
            return prev.map((h) => (h.id === remoteHall.id ? mergedHall : h));
          });

          // Only update active header metadata when the incoming update belongs to the active event
          if (remoteHall.eventId === activeEventIdRef.current) {
            if (effectiveEvName !== eventNameRef.current) {
              setEventName(effectiveEvName);
            }
            if (effectiveEvDates !== eventSubtitleRef.current) {
              setEventSubtitle(effectiveEvDates);
            }
          }

          // Live-update active workspace without resetting camera zoom or closing open panel
          if (remoteHall.id === activeHallIdRef.current) {
            setHallName(remoteHall.name);
            setInstructions(remoteHall.customInstructions);
            setBooths(remoteHall.booths);
            boothsLengthRef.current = remoteHall.booths.length;
            setHallWorkflow((prev) => ({
              hallMeasurementCompleted: remoteHall.workflow.hallMeasurementCompleted,
              trussAccessMode: remoteHall.workflow.trussAccessMode,
              hallMeasurementClaimedBy: remoteHall.workflow.hallMeasurementCompleted
                ? undefined
                : prev.hallMeasurementClaimedBy,
              hallMeasurementCompletedBy: remoteHall.workflow.hallMeasurementCompleted
                ? prev.hallMeasurementCompletedBy
                : undefined,
            }));
            setHasAnalyzed(remoteHall.booths.length > 0);

            // Preserve existing floor_plan_url or local base64 image when incoming DB row has null floor_plan_url
            if (remoteHall.floorPlan) {
              const currentUrl = storageFloorPlanRef.current?.dataUrl ?? "";
              const nextUrl = remoteHall.floorPlan.dataUrl;
              if (nextUrl !== currentUrl) {
                setFloorPlan(persistedFloorPlanToUploadedImage(remoteHall.floorPlan));
                setStorageFloorPlan(remoteHall.floorPlan);
              }
            }
            setSaveStatusMessage("Live update received");
          }
        }
      )
      .subscribe((status) => {
        if (cancelled) return;
        if (status === "SUBSCRIBED" && cloudReadyRef.current) {
          setCloudStatus("connected");
          setCloudError(null);
        } else if (status === "CHANNEL_ERROR" || status === "TIMED_OUT") {
          setCloudStatus("error");
          setCloudError("Realtime connection interrupted — retrying automatically.");
        }
      });

    return () => {
      cancelled = true;
      if (remoteResetTimerRef.current !== null) {
        window.clearTimeout(remoteResetTimerRef.current);
      }
      void supabase?.removeChannel(channel);
    };
  }, [applyHallToWorkspace]);

  // Re-verify any tab-scoped Admin session token stored in sessionStorage
  useEffect(() => {
    let cancelled = false;
    let savedToken = "";
    try {
      const raw = window.sessionStorage.getItem(ADMIN_SESSION_KEY);
      if (raw) {
        const parsed = JSON.parse(raw) as { unlocked?: boolean; token?: string };
        if (parsed?.unlocked && typeof parsed.token === "string" && parsed.token.trim()) {
          savedToken = parsed.token.trim();
        } else {
          // Clear any legacy plaintext session entry
          window.sessionStorage.removeItem(ADMIN_SESSION_KEY);
        }
      }
    } catch {
      savedToken = "";
    }

    if (!savedToken) return;

    void fetch("/api/verify-session", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${savedToken}`,
      },
    })
      .then((res) => {
        if (cancelled) return;
        if (res.ok) {
          setIsAdminUnlocked(true);
          setAdminSessionToken(savedToken);
          setSupervisorViewMode("admin");
        } else {
          try {
            window.sessionStorage.removeItem(ADMIN_SESSION_KEY);
          } catch {
            // ignore
          }
        }
      })
      .catch(() => {
        // Leave locked if server check fails
      });

    return () => {
      cancelled = true;
    };
  }, []);

  // Live merged halls list so EventSwitcher, HallSwitcher, and AllHallsOverview always reflect active edits
  const syncedHalls = useMemo(() => {
    const now = new Date().toISOString();
    return halls.map((hall) => {
      if (hall.id !== activeHallId) return hall;
      return {
        ...hall,
        eventId: hall.eventId || activeEventId || DEFAULT_EVENT_ID,
        eventName: eventName.trim() || hall.eventName || DEFAULT_EVENT_NAME,
        eventSubtitle: eventSubtitle.trim(),
        name: hallName.trim() || hall.name || "Hall A",
        customInstructions: instructions,
        floorPlan: storageFloorPlan,
        booths: booths.map(normalizeBoothRecord),
        workflow: hallWorkflow,
        activeModel,
        activeReasoningDepth,
        durationMs,
        hasAnalyzed,
        updatedAt: now,
      };
    });
  }, [
    halls,
    activeHallId,
    activeEventId,
    eventName,
    eventSubtitle,
    hallName,
    instructions,
    storageFloorPlan,
    booths,
    hallWorkflow,
    activeModel,
    activeReasoningDepth,
    durationMs,
    hasAnalyzed,
  ]);

  // Group all halls into Exhibition Events for the 3-tier Event -> Hall -> Booth hierarchy
  const exhibitionEvents = useMemo<ExhibitionEventSummary[]>(() => {
    const groups = new Map<string, HallRecord[]>();
    for (const hall of syncedHalls) {
      const key = hall.eventId?.trim() || DEFAULT_EVENT_ID;
      const list = groups.get(key);
      if (list) list.push(hall);
      else groups.set(key, [hall]);
    }

    const summaries: ExhibitionEventSummary[] = [];
    for (const [eventId, eventHalls] of groups.entries()) {
      const progress = summarizeHallsProgress(eventHalls);
      const firstWithName = eventHalls.find((h) => h.eventName?.trim());
      const firstWithSubtitle = eventHalls.find(
        (h) => typeof h.eventSubtitle === "string" && h.eventSubtitle.trim().length > 0
      );

      summaries.push({
        id: eventId,
        name:
          eventId === activeEventId
            ? eventName.trim() || firstWithName?.eventName || DEFAULT_EVENT_NAME
            : firstWithName?.eventName || DEFAULT_EVENT_NAME,
        subtitle:
          eventId === activeEventId
            ? eventSubtitle.trim()
            : firstWithSubtitle?.eventSubtitle ?? "",
        hallCount: progress.totalHalls,
        totalBooths: progress.totalBooths,
        overallPct: progress.overallPct,
        blockerCount: progress.totalBlockers,
        dangerZoneCount: progress.totalDangerZones,
      });
    }
    return summaries;
  }, [syncedHalls, activeEventId, eventName, eventSubtitle]);

  // Only halls belonging to the currently selected exhibition event
  const activeEventHalls = useMemo(
    () =>
      syncedHalls.filter(
        (h) => (h.eventId?.trim() || DEFAULT_EVENT_ID) === activeEventId
      ),
    [syncedHalls, activeEventId]
  );

  // Debounced auto-save of full multi-event, multi-hall project to localStorage
  useEffect(() => {
    if (!isHydrated) return;

    const hasEventCustomization =
      exhibitionEvents.length > 1 ||
      eventName.trim() !== DEFAULT_EVENT_NAME ||
      eventSubtitle.trim().length > 0;
    const hasAnyData =
      hasEventCustomization ||
      syncedHalls.some(
        (h) =>
          h.floorPlan !== null ||
          h.booths.length > 0 ||
          h.customInstructions.trim().length > 0
      );
    if (!hasAnyData && syncedHalls.length <= 1) {
      return;
    }

    const timer = window.setTimeout(() => {
      const projectPayload: ExhibitionProjectData = {
        version: 3,
        activeEventId,
        eventName: eventName.trim() || DEFAULT_EVENT_NAME,
        eventSubtitle: eventSubtitle.trim(),
        activeHallId,
        halls: syncedHalls,
        savedAt: new Date().toISOString(),
      };
      const result = saveProjectToLocalStorage(projectPayload);
      if (result.ok) {
        setSaveStatusMessage("Saved locally");
      } else if (result.error) {
        setSaveStatusMessage(result.error);
      }
    }, 450);

    return () => window.clearTimeout(timer);
  }, [
    isHydrated,
    activeEventId,
    activeHallId,
    syncedHalls,
    exhibitionEvents.length,
    eventName,
    eventSubtitle,
  ]);

  // Debounced auto-sync of changed halls to Supabase exhibition_halls
  useEffect(() => {
    if (
      !isHydrated ||
      !supabase ||
      !isSupabaseConfigured ||
      !cloudReadyRef.current ||
      isRemoteUpdateRef.current
    ) {
      return;
    }

    const timer = window.setTimeout(() => {
      if (isRemoteUpdateRef.current || !supabase) return;

      for (const hall of syncedHalls) {
        // Wait for any in-flight Storage upload for this hall before upserting its row
        if (uploadingFloorPlanHallIdsRef.current.has(hall.id)) {
          continue;
        }
        const hallEvName = hall.eventName?.trim() || DEFAULT_EVENT_NAME;
        const hallEvDates =
          typeof hall.eventSubtitle === "string" ? hall.eventSubtitle.trim() : "";
        const snap = createHallSyncSnapshot(hall, hallEvName, hallEvDates);
        if (lastPushedSnapshotsRef.current.get(hall.id) === snap) {
          continue;
        }
        lastPushedSnapshotsRef.current.set(hall.id, snap);

        void upsertHallToSupabase(hall, hallEvName, hallEvDates)
          .then(() => {
            setCloudStatus("connected");
            setCloudError(null);
            setSaveStatusMessage("Synced with cloud");
          })
          .catch((err) => {
            lastPushedSnapshotsRef.current.delete(hall.id);
            const msg =
              err instanceof Error ? err.message : "Cloud save failed.";
            setCloudStatus("error");
            setCloudError(msg);
          });
      }
    }, 300);

    return () => window.clearTimeout(timer);
  }, [isHydrated, syncedHalls]);

  // Clear temporary notice messages automatically
  useEffect(() => {
    if (!noticeMessage) return;
    const timer = window.setTimeout(() => setNoticeMessage(null), 4000);
    return () => window.clearTimeout(timer);
  }, [noticeMessage]);

  useEffect(() => {
    if (!isAnalyzing) {
      setElapsedSeconds(0);
      return;
    }

    const startedAt = Date.now();
    const timer = window.setInterval(() => {
      setElapsedSeconds(Math.floor((Date.now() - startedAt) / 1000));
    }, 500);

    return () => window.clearInterval(timer);
  }, [isAnalyzing]);

  const handleDeleteBooth = useCallback((index: number) => {
    setBooths((prev) => prev.filter((_, i) => i !== index));
    setSelectedIndex((prev) => {
      if (prev === null) return null;
      if (prev === index) return null;
      return prev > index ? prev - 1 : prev;
    });
    setHoveredIndex((prev) => {
      if (prev === null) return null;
      if (prev === index) return null;
      return prev > index ? prev - 1 : prev;
    });
    setZoneSelectedIndices((prev) =>
      prev.filter((i) => i !== index).map((i) => (i > index ? i - 1 : i))
    );
  }, []);

  // Keyboard Delete / Backspace shortcut in Edit Mode
  useEffect(() => {
    if (workspaceMode !== "edit" || selectedIndex === null) return;

    const handleKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const tag = target?.tagName?.toLowerCase();
      if (
        tag === "input" ||
        tag === "textarea" ||
        tag === "select" ||
        target?.isContentEditable
      ) {
        return;
      }

      if (e.key === "Delete" || e.key === "Backspace") {
        e.preventDefault();
        handleDeleteBooth(selectedIndex);
      }
    };

    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [workspaceMode, selectedIndex, handleDeleteBooth]);

  const compressAndStoreFloorPlan = async (
    image: UploadedImage | null,
    targetHallId = activeHallIdRef.current
  ) => {
    if (!image) {
      setStorageFloorPlan(null);
      return;
    }
    try {
      const compressed = await compressFloorPlanForStorage(image);
      setStorageFloorPlan(compressed);

      // When connected to Supabase, upload new floor plan images to the public 'floor-plans' bucket
      if (supabase && isSupabaseConfigured && !isRemoteUpdateRef.current && !isRemoteHttpUrl(image.dataUrl)) {
        uploadingFloorPlanHallIdsRef.current.add(targetHallId);
        try {
          setSaveStatusMessage("Uploading floor plan to cloud...");
          const uploaded = await uploadFloorPlanToSupabase(targetHallId, image);
          if (activeHallIdRef.current === targetHallId) {
            setStorageFloorPlan(uploaded);
            setFloorPlan(persistedFloorPlanToUploadedImage(uploaded));
          }
          setHalls((prev) =>
            prev.map((h) =>
              h.id === targetHallId
                ? {
                    ...h,
                    floorPlan: uploaded,
                    updatedAt: new Date().toISOString(),
                  }
                : h
            )
          );
          setSaveStatusMessage("Floor plan uploaded to cloud");
        } catch (err) {
          const msg =
            err instanceof Error
              ? err.message
              : "Could not upload floor plan to Supabase Storage.";
          setCloudStatus("error");
          setCloudError(msg);
          setErrorMessage(`Cloud Storage upload failed: ${msg}`);
        } finally {
          uploadingFloorPlanHallIdsRef.current.delete(targetHallId);
        }
      }
    } catch {
      setStorageFloorPlan(null);
    }
  };

  const handleFloorPlanChange = (image: UploadedImage | null) => {
    activeRunIdRef.current += 1;
    setIsAnalyzing(false);
    setLoadingText("Detecting exhibition booths...");
    setFloorPlan(image);
    setBooths([]);
    setHasAnalyzed(false);
    setDurationMs(null);
    setActiveModel(null);
    setActiveReasoningDepth(null);
    setHoveredIndex(null);
    setSelectedIndex(null);
    setZoneSelectedIndices([]);
    setHallWorkflow({ ...DEFAULT_WORKFLOW_STATE });
    setErrorMessage(null);
    setErrorDetails(null);
    setNoticeMessage(null);
    if (image) {
      if (!hallName.trim() || /^hall [a-z0-9]+$/i.test(hallName.trim())) {
        // Keep intentional Hall A / E / C naming unless user hasn't named it yet
        if (!hallName.trim()) {
          setHallName(defaultHallNameFromFile(image.fileName));
        }
      }
    } else if (halls.length <= 1) {
      clearProjectFromLocalStorage();
      setSaveStatusMessage(null);
    }
    void compressAndStoreFloorPlan(image);
  };

  const handleLoadSample = async () => {
    try {
      activeRunIdRef.current += 1;
      setIsAnalyzing(false);
      setLoadingText("Detecting exhibition booths...");
      setErrorMessage(null);
      setErrorDetails(null);
      setNoticeMessage(null);
      const sample = await createSampleFloorPlanAssets();
      setFloorPlan(sample.floorPlan);
      setReferenceExample(sample.referenceExample);
      setInstructions(sample.instructions);
      setHallName("Hall B Exhibition Floor Plan");
      setBooths([]);
      setHasAnalyzed(false);
      setDurationMs(null);
      setActiveModel(null);
      setActiveReasoningDepth(null);
      setHoveredIndex(null);
      setSelectedIndex(null);
      setZoneSelectedIndices([]);
      setHallWorkflow({ ...DEFAULT_WORKFLOW_STATE });
      setWorkspaceMode("view");
      setEditTool("select");
      setViewTool("inspect");
      setIsSetupSidebarOpen(true);
      void compressAndStoreFloorPlan(sample.floorPlan);
    } catch (err) {
      setErrorMessage(
        err instanceof Error ? err.message : "Failed to generate sample floor plan."
      );
    }
  };

  const handleReset = () => {
    activeRunIdRef.current += 1;
    setIsAnalyzing(false);
    setLoadingText("Detecting exhibition booths...");
    setFloorPlan(null);
    setStorageFloorPlan(null);
    setReferenceExample(null);
    setInstructions("");
    setBooths([]);
    setHasAnalyzed(false);
    setDurationMs(null);
    setActiveModel(null);
    setActiveReasoningDepth(null);
    setHoveredIndex(null);
    setSelectedIndex(null);
    setZoneSelectedIndices([]);
    setHallWorkflow({ ...DEFAULT_WORKFLOW_STATE });
    setErrorMessage(null);
    setErrorDetails(null);
    setNoticeMessage(null);
    setSaveStatusMessage(null);
    setWorkspaceMode("view");
    setEditTool("select");
    setViewTool("inspect");
    if (halls.length <= 1) {
      setHallName("Hall A");
      clearProjectFromLocalStorage();
    } else {
      setNoticeMessage(`Cleared "${hallName}". Other halls remain saved.`);
    }
    setIsSetupSidebarOpen(true);
  };

  const resetInteractionSelection = useCallback(() => {
    setHoveredIndex(null);
    setSelectedIndex(null);
    setZoneSelectedIndices([]);
    setWorkspaceMode("view");
    setEditTool("select");
    setViewTool("inspect");
    setErrorMessage(null);
    setErrorDetails(null);
  }, []);

  const handleSelectEvent = useCallback(
    (targetEventId: string) => {
      if (targetEventId === activeEventId) return;
      const targetHalls = syncedHalls.filter(
        (h) => (h.eventId?.trim() || DEFAULT_EVENT_ID) === targetEventId
      );
      if (targetHalls.length === 0) return;

      const firstHall = targetHalls[0];
      activeRunIdRef.current += 1;
      setIsAnalyzing(false);
      setHalls(syncedHalls);
      setActiveEventId(targetEventId);
      setActiveHallId(firstHall.id);
      setEventName(firstHall.eventName || DEFAULT_EVENT_NAME);
      setEventSubtitle(firstHall.eventSubtitle ?? "");
      setSupervisorCrewFilter("");
      setOnlyMyCrewFilter(false);
      applyHallToWorkspace(firstHall);
      resetInteractionSelection();
      if (firstHall.booths.length > 0 && activeRole === "supervisor") {
        setIsSetupSidebarOpen(false);
      }
      setNoticeMessage(
        `Switched event to "${firstHall.eventName || DEFAULT_EVENT_NAME}".`
      );
    },
    [activeEventId, syncedHalls, applyHallToWorkspace, resetInteractionSelection, activeRole]
  );

  const handleCreateEvent = useCallback(
    (input: { eventName: string; eventSubtitle: string; firstHallName: string }) => {
      if (activeRole !== "supervisor" || !isAdminUnlocked || supervisorViewMode !== "admin") {
        return;
      }
      const cleanEventName = input.eventName.trim() || DEFAULT_EVENT_NAME;
      const cleanSubtitle = input.eventSubtitle.trim();
      const cleanFirstHallName = input.firstHallName.trim() || "Hall A";
      const existingEventIds = new Set(
        syncedHalls.map((h) => h.eventId?.trim() || DEFAULT_EVENT_ID)
      );
      const newEventId = ensureUniqueEventId(
        slugifyEventId(cleanEventName),
        existingEventIds
      );
      const firstHall = createHallRecord(cleanFirstHallName, {
        eventId: newEventId,
        eventName: cleanEventName,
        eventSubtitle: cleanSubtitle,
      });

      activeRunIdRef.current += 1;
      setIsAnalyzing(false);
      setHalls([...syncedHalls, firstHall]);
      setActiveEventId(newEventId);
      setActiveHallId(firstHall.id);
      setEventName(cleanEventName);
      setEventSubtitle(cleanSubtitle);
      setSupervisorCrewFilter("");
      setOnlyMyCrewFilter(false);
      applyHallToWorkspace(firstHall);
      resetInteractionSelection();
      setReferenceExample(null);
      setIsOverviewOpen(false);
      setIsSetupSidebarOpen(true);
      setNoticeMessage(
        `Created event "${cleanEventName}" with ${cleanFirstHallName}. Upload a floor plan or import JSON.`
      );
    },
    [
      activeRole,
      isAdminUnlocked,
      supervisorViewMode,
      syncedHalls,
      applyHallToWorkspace,
      resetInteractionSelection,
    ]
  );

  const handleUpdateEventMetadata = useCallback(
    (
      targetEventId: string,
      next: { eventName: string; eventSubtitle: string }
    ) => {
      if (activeRole !== "supervisor" || !isAdminUnlocked || supervisorViewMode !== "admin") {
        return;
      }
      const cleanName = next.eventName.trim() || DEFAULT_EVENT_NAME;
      const cleanSubtitle = next.eventSubtitle.trim();
      const now = new Date().toISOString();

      setHalls((prev) =>
        prev.map((h) =>
          (h.eventId?.trim() || DEFAULT_EVENT_ID) === targetEventId
            ? {
                ...h,
                eventName: cleanName,
                eventSubtitle: cleanSubtitle,
                updatedAt: now,
              }
            : h
        )
      );
      if (targetEventId === activeEventId) {
        setEventName(cleanName);
        setEventSubtitle(cleanSubtitle);
      }
      setNoticeMessage(`Updated exhibition event "${cleanName}".`);
    },
    [activeRole, isAdminUnlocked, supervisorViewMode, activeEventId]
  );

  const handleDeleteEvent = useCallback(
    (targetEventId: string) => {
      if (activeRole !== "supervisor" || !isAdminUnlocked || supervisorViewMode !== "admin") {
        return;
      }
      const remaining = syncedHalls.filter(
        (h) => (h.eventId?.trim() || DEFAULT_EVENT_ID) === targetEventId
          ? false
          : true
      );
      if (remaining.length === 0) return;

      const hallsToRemove = syncedHalls.filter(
        (h) => (h.eventId?.trim() || DEFAULT_EVENT_ID) === targetEventId
      );
      const removedName =
        hallsToRemove[0]?.eventName || targetEventId;
      const removedIds = hallsToRemove.map((h) => h.id);

      setHalls(remaining);
      for (const id of removedIds) {
        lastPushedSnapshotsRef.current.delete(id);
      }

      if (targetEventId === activeEventId) {
        const nextHall = remaining[0];
        activeRunIdRef.current += 1;
        setIsAnalyzing(false);
        setActiveEventId(nextHall.eventId || DEFAULT_EVENT_ID);
        setActiveHallId(nextHall.id);
        setEventName(nextHall.eventName || DEFAULT_EVENT_NAME);
        setEventSubtitle(nextHall.eventSubtitle ?? "");
        setSupervisorCrewFilter("");
        setOnlyMyCrewFilter(false);
        applyHallToWorkspace(nextHall);
        resetInteractionSelection();
      }

      setNoticeMessage(`Deleted exhibition event "${removedName}".`);
      if (supabase && isSupabaseConfigured && removedIds.length > 0) {
        void deleteHallsFromSupabase(removedIds).catch((err) => {
          setCloudStatus("error");
          setCloudError(
            err instanceof Error
              ? err.message
              : "Failed to delete event from cloud."
          );
        });
      }
    },
    [
      activeRole,
      isAdminUnlocked,
      supervisorViewMode,
      syncedHalls,
      activeEventId,
      applyHallToWorkspace,
      resetInteractionSelection,
    ]
  );

  const handleSelectHall = useCallback(
    (targetHallId: string) => {
      if (targetHallId === activeHallId) return;
      const targetHall = syncedHalls.find((h) => h.id === targetHallId);
      if (!targetHall) return;

      activeRunIdRef.current += 1;
      setIsAnalyzing(false);
      setHalls(syncedHalls);
      const targetEventId = targetHall.eventId || DEFAULT_EVENT_ID;
      setActiveEventId(targetEventId);
      setActiveHallId(targetHallId);
      if (targetHall.eventName?.trim()) setEventName(targetHall.eventName.trim());
      if (typeof targetHall.eventSubtitle === "string") {
        setEventSubtitle(targetHall.eventSubtitle);
      }
      applyHallToWorkspace(targetHall);
      resetInteractionSelection();
      if (targetHall.booths.length > 0 && activeRole === "supervisor") {
        setIsSetupSidebarOpen(false);
      }
      setNoticeMessage(`Switched to ${targetHall.name}.`);
    },
    [activeHallId, syncedHalls, applyHallToWorkspace, resetInteractionSelection, activeRole]
  );

  const handleCreateHall = useCallback(() => {
    const nextName = suggestNextHallName(activeEventHalls);
    const newHall = createHallRecord(nextName, {
      eventId: activeEventId,
      eventName: eventName.trim() || DEFAULT_EVENT_NAME,
      eventSubtitle: eventSubtitle.trim(),
    });
    activeRunIdRef.current += 1;
    setIsAnalyzing(false);
    setHalls([...syncedHalls, newHall]);
    setActiveHallId(newHall.id);
    applyHallToWorkspace(newHall);
    resetInteractionSelection();
    setReferenceExample(null);
    setIsSetupSidebarOpen(true);
    setNoticeMessage(`Created ${newHall.name}. Upload a floor plan to get started.`);
  }, [
    activeEventHalls,
    activeEventId,
    eventName,
    eventSubtitle,
    syncedHalls,
    applyHallToWorkspace,
    resetInteractionSelection,
  ]);

  const handleDuplicateHall = useCallback(
    (sourceId: string) => {
      const source = syncedHalls.find((h) => h.id === sourceId);
      if (!source) return;

      const clonedHall = createHallRecord(`${source.name} (Copy)`, {
        eventId: source.eventId || activeEventId,
        eventName: source.eventName || eventName.trim() || DEFAULT_EVENT_NAME,
        eventSubtitle:
          typeof source.eventSubtitle === "string"
            ? source.eventSubtitle
            : eventSubtitle.trim(),
        customInstructions: source.customInstructions,
        floorPlan: source.floorPlan ? { ...source.floorPlan } : null,
        booths: source.booths.map((b) => ({
          booth_number: b.booth_number,
          box_2d: [...b.box_2d] as [number, number, number, number],
          status: createDefaultBoothStatus(),
        })),
        workflow: { ...DEFAULT_WORKFLOW_STATE },
        activeModel: source.activeModel,
        activeReasoningDepth: source.activeReasoningDepth,
        durationMs: source.durationMs,
        hasAnalyzed: source.hasAnalyzed || source.booths.length > 0,
      });

      activeRunIdRef.current += 1;
      setIsAnalyzing(false);
      setHalls([...syncedHalls, clonedHall]);
      setActiveHallId(clonedHall.id);
      applyHallToWorkspace(clonedHall);
      resetInteractionSelection();
      setIsOverviewOpen(false);
      setNoticeMessage(
        `Duplicated "${source.name}" into "${clonedHall.name}" with all stages reset to pending.`
      );
    },
    [syncedHalls, activeEventId, eventName, eventSubtitle, applyHallToWorkspace, resetInteractionSelection]
  );

  const handleReplaceFloorPlan = useCallback(() => {
    if (activeRole !== "supervisor" || !isAdminUnlocked || supervisorViewMode !== "admin") {
      return;
    }
    setWorkspaceMode("view");
    setEditTool("select");
    setIsSetupSidebarOpen(true);
    window.setTimeout(() => {
      document.getElementById("floor-plan-upload")?.click();
    }, 80);
  }, [activeRole, isAdminUnlocked, supervisorViewMode]);

  const handleRenameHall = useCallback(
    (hallId: string, newName: string) => {
      const trimmed = newName.trim();
      if (!trimmed) return;
      setHalls((prev) =>
        prev.map((h) =>
          h.id === hallId
            ? { ...h, name: trimmed, updatedAt: new Date().toISOString() }
            : h
        )
      );
      if (hallId === activeHallId) {
        setHallName(trimmed);
      }
    },
    [activeHallId]
  );

  const handleHallNameChange = useCallback(
    (nextName: string) => {
      setHallName(nextName);
      setHalls((prev) =>
        prev.map((h) => (h.id === activeHallId ? { ...h, name: nextName } : h))
      );
    },
    [activeHallId]
  );

  const handleDeleteHall = useCallback(
    (hallId: string) => {
      const removed = syncedHalls.find((h) => h.id === hallId);
      if (!removed) return;
      const sameEventHalls = syncedHalls.filter(
        (h) => (h.eventId?.trim() || DEFAULT_EVENT_ID) === (removed.eventId?.trim() || DEFAULT_EVENT_ID)
      );
      if (sameEventHalls.length <= 1) return;

      const remaining = syncedHalls.filter((h) => h.id !== hallId);
      setHalls(remaining);

      if (hallId === activeHallId) {
        const nextHall =
          remaining.find(
            (h) =>
              (h.eventId?.trim() || DEFAULT_EVENT_ID) ===
              (removed.eventId?.trim() || DEFAULT_EVENT_ID)
          ) ?? remaining[0];
        activeRunIdRef.current += 1;
        setIsAnalyzing(false);
        setActiveHallId(nextHall.id);
        applyHallToWorkspace(nextHall);
        resetInteractionSelection();
      }
      setNoticeMessage(`Deleted "${removed.name}".`);
      lastPushedSnapshotsRef.current.delete(hallId);
      if (supabase && isSupabaseConfigured) {
        void deleteHallFromSupabase(hallId).catch((err) => {
          setCloudStatus("error");
          setCloudError(
            err instanceof Error ? err.message : "Failed to delete hall from cloud."
          );
        });
      }
    },
    [syncedHalls, activeHallId, applyHallToWorkspace, resetInteractionSelection]
  );

  const handlePushLocalHallsToCloud = useCallback(async () => {
    if (!supabase || !isSupabaseConfigured) {
      setErrorMessage(
        "Supabase is not configured. Add VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY to enable cloud sync."
      );
      return;
    }
    if (isPushingToCloud) return;

    try {
      setIsPushingToCloud(true);
      setErrorMessage(null);

      // Merge halls stored in localStorage with live in-memory halls so no hall is missed
      const localLoaded = loadProjectFromLocalStorage();
      const mergedById = new Map<string, HallRecord>();
      if (localLoaded) {
        for (const h of localLoaded.project.halls) {
          mergedById.set(h.id, h);
        }
      }
      for (const h of syncedHalls) {
        const existing = mergedById.get(h.id);
        mergedById.set(h.id, {
          ...h,
          eventId: h.eventId || existing?.eventId || DEFAULT_EVENT_ID,
          eventName: h.eventName || existing?.eventName || eventName.trim() || DEFAULT_EVENT_NAME,
          eventSubtitle:
            typeof h.eventSubtitle === "string"
              ? h.eventSubtitle
              : existing?.eventSubtitle ?? eventSubtitle.trim(),
          floorPlan: h.floorPlan ?? existing?.floorPlan ?? null,
        });
      }

      const hallsToPush = Array.from(mergedById.values());
      if (hallsToPush.length === 0) {
        setNoticeMessage("No local halls found to push.");
        return;
      }

      let uploadedImageCount = 0;
      const migratedHalls: HallRecord[] = [];

      for (const hall of hallsToPush) {
        let nextFloorPlan = hall.floorPlan;
        if (nextFloorPlan?.dataUrl && nextFloorPlan.dataUrl.startsWith("data:image/")) {
          nextFloorPlan = await uploadFloorPlanToSupabase(hall.id, nextFloorPlan);
          uploadedImageCount += 1;
        }

        const hallEvName = hall.eventName?.trim() || DEFAULT_EVENT_NAME;
        const hallEvDates =
          typeof hall.eventSubtitle === "string" ? hall.eventSubtitle.trim() : "";

        const readyHall: HallRecord = {
          ...hall,
          eventId: hall.eventId?.trim() || DEFAULT_EVENT_ID,
          eventName: hallEvName,
          eventSubtitle: hallEvDates,
          floorPlan: nextFloorPlan,
          updatedAt: new Date().toISOString(),
        };

        await upsertHallToSupabase(readyHall, hallEvName, hallEvDates);
        lastPushedSnapshotsRef.current.set(
          readyHall.id,
          createHallSyncSnapshot(readyHall, hallEvName, hallEvDates)
        );
        migratedHalls.push(readyHall);
      }

      isRemoteUpdateRef.current = true;
      setHalls(migratedHalls);
      const activeMigrated = migratedHalls.find((h) => h.id === activeHallIdRef.current);
      if (activeMigrated?.floorPlan) {
        setStorageFloorPlan(activeMigrated.floorPlan);
        setFloorPlan(persistedFloorPlanToUploadedImage(activeMigrated.floorPlan));
      }
      cloudReadyRef.current = true;
      setCloudStatus("connected");
      setCloudError(null);
      setSaveStatusMessage("Synced with cloud");
      setNoticeMessage(
        `Pushed ${migratedHalls.length} ${migratedHalls.length === 1 ? "hall" : "halls"} to cloud${
          uploadedImageCount > 0
            ? ` (${uploadedImageCount} floor plan ${uploadedImageCount === 1 ? "image" : "images"} uploaded)`
            : ""
        }.`
      );
      window.setTimeout(() => {
        isRemoteUpdateRef.current = false;
      }, 250);
    } catch (err) {
      const msg =
        err instanceof Error ? err.message : "Failed to push local halls to Supabase.";
      setCloudStatus("error");
      setCloudError(msg);
      setErrorMessage(`Push to Cloud failed: ${msg}`);
    } finally {
      setIsPushingToCloud(false);
    }
  }, [isPushingToCloud, syncedHalls, eventName, eventSubtitle]);

  const handleUpdateBoothBox = useCallback(
    (index: number, nextBox: [number, number, number, number]) => {
      setBooths((prev) =>
        prev.map((booth, i) => (i === index ? { ...booth, box_2d: nextBox } : booth))
      );
    },
    []
  );

  const handleUpdateBoothNumber = useCallback((index: number, boothNumber: string) => {
    setBooths((prev) =>
      prev.map((booth, i) =>
        i === index ? { ...booth, booth_number: boothNumber } : booth
      )
    );
  }, []);

  const handleAddBooth = useCallback((box: [number, number, number, number]) => {
    const nextIndex = boothsLengthRef.current;
    const newBooth: DetectedBooth = {
      booth_number: `B${nextIndex + 1}`,
      box_2d: box,
      status: normalizeBoothStatus(undefined),
    };
    boothsLengthRef.current = nextIndex + 1;
    setBooths((prev) => [...prev, newBooth]);
    setSelectedIndex(nextIndex);
    setEditTool("select");
    setAutoFocusBoothInput(true);
    setHasAnalyzed(true);
    setShowOverlay(true);
  }, []);

  const handleBatchReplaceBooths = useCallback((nextBooths: DetectedBooth[]) => {
    setBooths(nextBooths);
  }, []);

  const handleModeChange = (mode: WorkspaceMode) => {
    setWorkspaceMode(mode);
    if (mode === "view") {
      setEditTool("select");
    } else if (floorPlan) {
      setShowOverlay(true);
      setZoneSelectedIndices([]);
      setViewTool("inspect");
    }
  };

  const handleLockAdmin = useCallback(() => {
    setIsAdminUnlocked(false);
    setAdminSessionToken(null);
    setSupervisorViewMode("demo");
    setWorkspaceMode("view");
    setEditTool("select");
    setIsSetupSidebarOpen(false);
    setZoneSelectedIndices([]);
    try {
      window.sessionStorage.removeItem(ADMIN_SESSION_KEY);
    } catch {
      // ignore storage errors
    }
    setNoticeMessage("Admin mode locked. Switched to Demo Mode (Read-Only).");
  }, []);

  const handleAdminVerified = useCallback((sessionToken: string) => {
    setIsAdminUnlocked(true);
    setAdminSessionToken(sessionToken);
    setActiveRole("supervisor");
    setSupervisorViewMode("admin");
    setIsPinModalOpen(false);
    try {
      window.sessionStorage.setItem(
        ADMIN_SESSION_KEY,
        JSON.stringify({ unlocked: true, token: sessionToken })
      );
    } catch {
      // ignore storage errors
    }
    setNoticeMessage("Supervisor (Full Admin) unlocked for this browser tab.");
  }, []);

  const handleRoleSelectChange = (value: string) => {
    if (value === "supervisor_admin") {
      if (isAdminUnlocked && adminSessionToken) {
        setActiveRole("supervisor");
        setSupervisorViewMode("admin");
      } else {
        setIsPinModalOpen(true);
      }
      return;
    }

    if (value === "supervisor_demo") {
      setActiveRole("supervisor");
      setSupervisorViewMode("demo");
      setWorkspaceMode("view");
      setEditTool("select");
      setIsSetupSidebarOpen(false);
      setZoneSelectedIndices([]);
      setViewTool("inspect");
      return;
    }

    const nextRole = value as ActiveRole;
    setActiveRole(nextRole);
    setWorkspaceMode("view");
    setEditTool("select");
    setIsOverviewOpen(false);
    if (nextRole !== "overhead_trusses") {
      setZoneSelectedIndices([]);
      setViewTool("inspect");
    }
  };

  const handleToggleHallMeasurement = useCallback(
    (completed: boolean) => {
      const crewLabel =
        activeRole === "hall_measurement" ? activeCrew.trim() || undefined : undefined;
      setHallWorkflow((prev) => ({
        ...prev,
        hallMeasurementCompleted: completed,
        hallMeasurementClaimedBy: undefined,
        hallMeasurementCompletedBy: completed ? crewLabel ?? prev.hallMeasurementCompletedBy : undefined,
      }));
      if (completed) {
        setNoticeMessage(
          crewLabel
            ? `Stage 1 Hall Measurement marked complete by ${crewLabel}.`
            : "Stage 1 Hall Measurement marked complete."
        );
      } else {
        setNoticeMessage("Stage 1 Hall Measurement reopened.");
      }
    },
    [activeRole, activeCrew]
  );

  const handleToggleHallMeasurementClaim = useCallback(
    (crewName: string | undefined) => {
      const clean = crewName?.trim() || undefined;
      setHallWorkflow((prev) => ({
        ...prev,
        hallMeasurementClaimedBy: clean,
      }));
      setNoticeMessage(
        clean
          ? `Hall Measurement claimed by ${clean}.`
          : "Hall Measurement released back to Pending."
      );
    },
    []
  );

  const handleSetTrussAccessMode = useCallback((mode: TrussAccessMode) => {
    setHallWorkflow((prev) => ({ ...prev, trussAccessMode: mode }));
  }, []);

  const handleSelectBooth = useCallback(
    (index: number | null) => {
      setSelectedIndex(index);
      if (index !== null && workspaceMode === "view") {
        setIsDrawerOpen(true);
      }
    },
    [workspaceMode]
  );

  const handleSetStageCrew = useCallback(
    (
      index: number,
      stage: TrackedStageKey,
      crewName: string | undefined,
      source: "claim" | "assign" | "release" = "claim"
    ) => {
      const cleanCrew = crewName?.trim() || undefined;
      const updatedAt = new Date().toISOString();
      const targetBooth = booths[index];
      setBooths((prev) =>
        prev.map((booth, i) => {
          if (i !== index) return booth;
          const current = normalizeBoothStatus(booth.status);
          const nextStageCrew = updateStageCrewMap(current, stage, {
            claimedBy: cleanCrew,
          });
          return {
            ...booth,
            status: {
              ...current,
              ...(nextStageCrew ? { stageCrew: nextStageCrew } : { stageCrew: undefined }),
              updatedAt,
            },
          };
        })
      );

      if (targetBooth) {
        const label = targetBooth.booth_number;
        const stageTitle = TRACKED_STAGE_LABELS[stage];
        if (!cleanCrew || source === "release") {
          setNoticeMessage(`Booth ${label} (${stageTitle}): Released back to Ready.`);
        } else if (source === "assign") {
          setNoticeMessage(`Booth ${label} (${stageTitle}): Assigned to ${cleanCrew}.`);
        } else {
          setNoticeMessage(`Booth ${label} (${stageTitle}): Claimed by ${cleanCrew}.`);
        }
      }
    },
    [booths]
  );

  const handleUpdateBoothStatus = useCallback(
    (index: number, patch: Partial<BoothStatus>) => {
      const updatedAt = new Date().toISOString();
      const targetBooth = booths[index];
      const activeStageKey = roleToStageKey(activeRole);
      const trimmedCrew =
        activeRole !== "supervisor" ? activeCrew.trim() || undefined : undefined;

      setBooths((prev) =>
        prev.map((booth, i) => {
          if (i !== index) return booth;
          const current = normalizeBoothStatus(booth.status);
          const merged: BoothStatus = {
            ...current,
            ...patch,
            updatedAt,
          };

          // Automatically record completedBy and clear claimedBy when a stage completes
          let nextStageCrew = current.stageCrew ? { ...current.stageCrew } : undefined;
          const syncStageCrew = (
            stage: TrackedStageKey,
            stagePatch: { claimedBy?: string; completedBy?: string }
          ) => {
            const temp: BoothStatus = { ...merged, stageCrew: nextStageCrew };
            nextStageCrew = updateStageCrewMap(temp, stage, stagePatch);
          };

          if ("truss" in patch && patch.truss) {
            if (patch.truss === "completed") {
              syncStageCrew("truss", {
                claimedBy: undefined,
                completedBy:
                  activeStageKey === "truss" ? trimmedCrew : current.stageCrew?.truss?.completedBy,
              });
            } else if (patch.truss === "pending") {
              syncStageCrew("truss", { completedBy: undefined });
            }
          }

          for (const key of [
            "electrical",
            "carpeting",
            "lighting",
            "furniture",
          ] as const) {
            if (key in patch && patch[key]) {
              if (patch[key] === "completed") {
                syncStageCrew(key, {
                  claimedBy: undefined,
                  completedBy:
                    activeStageKey === key ? trimmedCrew : current.stageCrew?.[key]?.completedBy,
                });
              } else {
                syncStageCrew(key, { completedBy: undefined });
              }
            }
          }

          if ("construction" in patch && patch.construction) {
            if (
              patch.construction === "completed" ||
              patch.construction === "built_missing_graphics"
            ) {
              syncStageCrew("construction", {
                claimedBy: undefined,
                completedBy:
                  activeStageKey === "construction"
                    ? trimmedCrew
                    : current.stageCrew?.construction?.completedBy,
              });
            } else {
              syncStageCrew("construction", { completedBy: undefined });
            }
          }

          if (nextStageCrew) {
            merged.stageCrew = nextStageCrew;
          } else {
            delete merged.stageCrew;
          }

          return {
            ...booth,
            status: merged,
          };
        })
      );

      if (targetBooth) {
        const label = targetBooth.booth_number;
        const bySuffix = trimmedCrew ? ` by ${trimmedCrew}` : "";
        if (patch.truss === "completed") {
          setNoticeMessage(`Booth ${label}: Overhead Trusses marked complete${bySuffix}.`);
        } else if (patch.truss === "danger_zone") {
          setNoticeMessage(`Booth ${label}: Marked Active Lift / Danger Zone.`);
        } else if (patch.electrical === "completed") {
          setNoticeMessage(`Booth ${label}: Electrical marked complete${bySuffix}.`);
        } else if (patch.carpeting === "completed") {
          setNoticeMessage(`Booth ${label}: Carpeting marked complete${bySuffix}.`);
        } else if (patch.construction === "completed") {
          setNoticeMessage(`Booth ${label}: Construction marked fully complete${bySuffix}.`);
        } else if (patch.construction === "built_missing_graphics") {
          setNoticeMessage(`Booth ${label}: Marked built (graphics pending)${bySuffix}.`);
        } else if (patch.lighting === "completed") {
          setNoticeMessage(`Booth ${label}: Lighting marked complete${bySuffix}.`);
        } else if (patch.furniture === "completed") {
          setNoticeMessage(`Booth ${label}: Furniture marked complete${bySuffix}.`);
        } else if (patch.hasBlocker === true) {
          setNoticeMessage(`Booth ${label}: Blocker reported.`);
        } else if (patch.hasBlocker === false) {
          setNoticeMessage(`Booth ${label}: Blocker cleared.`);
        }
      }
    },
    [booths, activeRole, activeCrew]
  );

  const handleBatchSetTrussStatus = useCallback(
    (indices: number[], truss: TrussStatus) => {
      if (indices.length === 0) return;
      const targetSet = new Set(indices);
      const updatedAt = new Date().toISOString();
      const trimmedCrew =
        activeRole === "overhead_trusses" ? activeCrew.trim() || undefined : undefined;
      setBooths((prev) =>
        prev.map((booth, i) => {
          if (!targetSet.has(i)) return booth;
          const current = normalizeBoothStatus(booth.status);
          const nextStageCrew =
            truss === "completed"
              ? updateStageCrewMap(current, "truss", {
                  claimedBy: undefined,
                  completedBy: trimmedCrew ?? current.stageCrew?.truss?.completedBy,
                })
              : truss === "pending"
                ? updateStageCrewMap(current, "truss", { completedBy: undefined })
                : current.stageCrew;
          const nextStatus: BoothStatus = {
            ...current,
            truss,
            updatedAt,
          };
          if (nextStageCrew) {
            nextStatus.stageCrew = nextStageCrew;
          } else {
            delete nextStatus.stageCrew;
          }
          return {
            ...booth,
            status: nextStatus,
          };
        })
      );
      setZoneSelectedIndices([]);
      const label =
        truss === "completed"
          ? "Truss Completed"
          : truss === "danger_zone"
            ? "Active Lift / Danger Zone"
            : "Pending";
      setNoticeMessage(
        `Set ${indices.length} ${indices.length === 1 ? "booth" : "booths"} to ${label}.`
      );
    },
    [activeRole, activeCrew]
  );

  const handleBatchAssignCrew = useCallback(
    (indices: number[], stage: TrackedStageKey, crewName: string | undefined) => {
      if (indices.length === 0) return;
      const targetSet = new Set(indices);
      const cleanCrew = crewName?.trim() || undefined;
      const updatedAt = new Date().toISOString();
      let affectedCount = 0;

      setBooths((prev) =>
        prev.map((booth, i) => {
          if (!targetSet.has(i)) return booth;
          const current = normalizeBoothStatus(booth.status);
          if (cleanCrew && isStageCompletedValue(current, stage)) {
            return booth;
          }
          affectedCount += 1;
          const nextStageCrew = updateStageCrewMap(current, stage, {
            claimedBy: cleanCrew,
          });
          const nextStatus: BoothStatus = {
            ...current,
            updatedAt,
          };
          if (nextStageCrew) {
            nextStatus.stageCrew = nextStageCrew;
          } else {
            delete nextStatus.stageCrew;
          }
          return {
            ...booth,
            status: nextStatus,
          };
        })
      );

      setZoneSelectedIndices([]);
      const stageLabel = TRACKED_STAGE_LABELS[stage];
      if (!cleanCrew) {
        setNoticeMessage(
          `Cleared crew assignment for ${affectedCount} ${affectedCount === 1 ? "booth" : "booths"} (${stageLabel}).`
        );
      } else {
        setNoticeMessage(
          `Assigned ${affectedCount} ${affectedCount === 1 ? "booth" : "booths"} to ${cleanCrew} (${stageLabel}).`
        );
      }
    },
    []
  );

  const handleFocusBoothIndex = useCallback((index: number) => {
    setWorkspaceMode("view");
    setShowOverlay(true);
    setIsDrawerOpen(true);
    setZoneSelectedIndices([]);
    setSelectedIndex(index);
  }, []);

  const handleOpenIssuesTab = useCallback(() => {
    setIsDrawerOpen(true);
    setSelectedIndex(null);
    setRequestedDrawerTab("issues");
  }, []);

  const handleExportHallJson = async () => {
    try {
      setErrorMessage(null);
      let persistedPlan = storageFloorPlan;
      if (floorPlan && !persistedPlan) {
        persistedPlan = await compressFloorPlanForStorage(floorPlan);
        setStorageFloorPlan(persistedPlan);
      }

      const exportPayload: HallExportData = {
        version: 2,
        eventId: activeEventId,
        eventName: eventName.trim() || DEFAULT_EVENT_NAME,
        eventSubtitle: eventSubtitle.trim(),
        hallName: hallName.trim() || "Untitled Hall",
        customInstructions: instructions,
        savedAt: new Date().toISOString(),
        floorPlan: persistedPlan,
        booths: booths.map(normalizeBoothRecord),
        workflow: hallWorkflow,
        activeModel,
        activeReasoningDepth,
        durationMs,
      };

      const blob = new Blob([JSON.stringify(exportPayload, null, 2)], {
        type: "application/json",
      });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `${sanitizeFileName(exportPayload.hallName)}_${exportPayload.booths.length}_booths.json`;
      a.click();
      URL.revokeObjectURL(url);
      setNoticeMessage(
        `Exported ${exportPayload.booths.length} ${exportPayload.booths.length === 1 ? "booth" : "booths"} to Hall JSON.`
      );
    } catch (err) {
      setErrorMessage(
        err instanceof Error ? err.message : "Failed to export Hall JSON."
      );
    }
  };

  const handleImportFileChange = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;

    try {
      setErrorMessage(null);
      setErrorDetails(null);
      const rawText = await file.text();
      const imported = parseImportedHallJson(rawText);

      activeRunIdRef.current += 1;
      setIsAnalyzing(false);

      // Full multi-hall project import (version 3)
      if (imported.project) {
        const shouldUploadCloud = Boolean(supabase && isSupabaseConfigured && cloudReadyRef.current);
        const importedHallIds = imported.project.halls.map((h) => h.id);
        if (shouldUploadCloud) {
          for (const id of importedHallIds) {
            uploadingFloorPlanHallIdsRef.current.add(id);
          }
        }

        const target =
          imported.project.halls.find((h) => h.id === imported.project!.activeHallId) ??
          imported.project.halls[0];
        const nextEventId = target.eventId || imported.project.activeEventId || DEFAULT_EVENT_ID;
        setActiveEventId(nextEventId);
        setEventName(
          target.eventName?.trim() ||
            imported.project.eventName?.trim() ||
            DEFAULT_EVENT_NAME
        );
        setEventSubtitle(
          typeof target.eventSubtitle === "string"
            ? target.eventSubtitle
            : imported.project.eventSubtitle?.trim() ?? ""
        );
        setHalls(imported.project.halls);
        setActiveHallId(target.id);
        applyHallToWorkspace(target);
        resetInteractionSelection();
        setIsOverviewOpen(false);
        if (typeof window === "undefined" || window.innerWidth >= 1024) {
          setIsDrawerOpen(true);
        }

        if (shouldUploadCloud) {
          try {
            let uploadedCount = 0;
            const uploadedHalls: HallRecord[] = [];
            for (const hall of imported.project.halls) {
              let nextPlan = hall.floorPlan;
              if (nextPlan?.dataUrl && nextPlan.dataUrl.startsWith("data:image/")) {
                setSaveStatusMessage(`Uploading ${hall.name} floor plan to cloud...`);
                nextPlan = await uploadFloorPlanToSupabase(hall.id, nextPlan);
                uploadedCount += 1;
              }
              const readyHall: HallRecord = {
                ...hall,
                floorPlan: nextPlan,
                updatedAt: new Date().toISOString(),
              };
              const hallEvName = readyHall.eventName?.trim() || DEFAULT_EVENT_NAME;
              const hallEvDates =
                typeof readyHall.eventSubtitle === "string"
                  ? readyHall.eventSubtitle.trim()
                  : "";
              await upsertHallToSupabase(readyHall, hallEvName, hallEvDates);
              lastPushedSnapshotsRef.current.set(
                readyHall.id,
                createHallSyncSnapshot(readyHall, hallEvName, hallEvDates)
              );
              uploadedHalls.push(readyHall);
            }
            setHalls(uploadedHalls);
            const activeUploaded = uploadedHalls.find((h) => h.id === activeHallIdRef.current);
            if (activeUploaded?.floorPlan) {
              setStorageFloorPlan(activeUploaded.floorPlan);
              setFloorPlan(persistedFloorPlanToUploadedImage(activeUploaded.floorPlan));
            }
            setCloudStatus("connected");
            setCloudError(null);
            setSaveStatusMessage("Synced with cloud");
            setNoticeMessage(
              `Imported ${uploadedHalls.length} ${uploadedHalls.length === 1 ? "hall" : "halls"} from ${file.name}${
                uploadedCount > 0
                  ? ` (${uploadedCount} floor plan ${uploadedCount === 1 ? "image" : "images"} uploaded to cloud)`
                  : ""
              }.`
            );
          } catch (uploadErr) {
            const msg =
              uploadErr instanceof Error
                ? uploadErr.message
                : "Could not upload imported floor plan(s) to Supabase Storage.";
            setCloudStatus("error");
            setCloudError(msg);
            setErrorMessage(`Imported locally, but cloud upload failed: ${msg}`);
          } finally {
            for (const id of importedHallIds) {
              uploadingFloorPlanHallIdsRef.current.delete(id);
            }
          }
          return;
        }

        setNoticeMessage(
          `Imported ${imported.project.halls.length} ${imported.project.halls.length === 1 ? "hall" : "halls"} from ${file.name}.`
        );
        return;
      }

      // Single-hall JSON import stays inside the currently active exhibition event
      const targetHallId = activeHallIdRef.current;
      const hasEmbeddedBase64Image = Boolean(
        imported.floorPlan?.dataUrl &&
          imported.floorPlan.dataUrl.startsWith("data:image/") &&
          !isRemoteHttpUrl(imported.floorPlan.dataUrl)
      );
      const shouldUploadEmbeddedImage = Boolean(
        hasEmbeddedBase64Image &&
          supabase &&
          isSupabaseConfigured &&
          cloudReadyRef.current
      );

      if (shouldUploadEmbeddedImage) {
        // Hold off debounced auto-sync until Storage upload returns public floor_plan_url
        uploadingFloorPlanHallIdsRef.current.add(targetHallId);
      }

      let nextEventName = eventName;
      if (imported.eventName?.trim() && booths.length === 0 && !floorPlan) {
        // Keep current event's metadata intact if importing into an already-named event
        if (eventName === DEFAULT_EVENT_NAME && imported.eventId === DEFAULT_EVENT_ID) {
          nextEventName = imported.eventName.trim();
          setEventName(nextEventName);
        }
      }

      const nextHallName =
        imported.hallName?.trim() ||
        hallName.trim() ||
        defaultHallNameFromFile(file.name);
      const nextInstructions =
        typeof imported.customInstructions === "string"
          ? imported.customInstructions
          : instructions;
      const nextWorkflow = imported.workflow ?? { ...DEFAULT_WORKFLOW_STATE };

      setBooths(imported.booths);
      boothsLengthRef.current = imported.booths.length;
      setHallWorkflow(nextWorkflow);
      setHasAnalyzed(true);
      setShowOverlay(true);
      if (typeof window === "undefined" || window.innerWidth >= 1024) {
        setIsDrawerOpen(true);
      }
      setSelectedIndex(null);
      setHoveredIndex(null);
      setZoneSelectedIndices([]);
      setWorkspaceMode("view");
      setEditTool("select");
      setViewTool("inspect");

      if (imported.hallName || !hallName.trim()) {
        setHallName(nextHallName);
      }

      if (typeof imported.customInstructions === "string") {
        setInstructions(nextInstructions);
      }

      if (imported.floorPlan) {
        setFloorPlan(persistedFloorPlanToUploadedImage(imported.floorPlan));
        setStorageFloorPlan(imported.floorPlan);
      }

      if (imported.activeModel !== undefined) setActiveModel(imported.activeModel);
      if (imported.activeReasoningDepth !== undefined) {
        setActiveReasoningDepth(imported.activeReasoningDepth);
      }
      if (imported.durationMs !== undefined) setDurationMs(imported.durationMs);

      if (shouldUploadEmbeddedImage && imported.floorPlan) {
        try {
          setSaveStatusMessage("Uploading imported floor plan to cloud...");
          const uploadedPlan = await uploadFloorPlanToSupabase(
            targetHallId,
            imported.floorPlan
          );

          if (activeHallIdRef.current === targetHallId) {
            setStorageFloorPlan(uploadedPlan);
            setFloorPlan(persistedFloorPlanToUploadedImage(uploadedPlan));
          }

          const updatedHallRecord: HallRecord = {
            ...(halls.find((h) => h.id === targetHallId) ??
              createHallRecord(nextHallName)),
            id: targetHallId,
            eventId: activeEventIdRef.current || DEFAULT_EVENT_ID,
            eventName: nextEventName.trim() || DEFAULT_EVENT_NAME,
            eventSubtitle: eventSubtitleRef.current.trim(),
            name: nextHallName,
            customInstructions: nextInstructions,
            floorPlan: uploadedPlan,
            booths: imported.booths.map(normalizeBoothRecord),
            workflow: nextWorkflow,
            activeModel:
              imported.activeModel !== undefined ? imported.activeModel : activeModel,
            activeReasoningDepth:
              imported.activeReasoningDepth !== undefined
                ? imported.activeReasoningDepth
                : activeReasoningDepth,
            durationMs:
              imported.durationMs !== undefined ? imported.durationMs : durationMs,
            hasAnalyzed: true,
            updatedAt: new Date().toISOString(),
          };

          setHalls((prev) =>
            prev.map((h) => (h.id === targetHallId ? updatedHallRecord : h))
          );

          const hallEvName = updatedHallRecord.eventName || DEFAULT_EVENT_NAME;
          const hallEvDates = updatedHallRecord.eventSubtitle ?? "";
          lastPushedSnapshotsRef.current.set(
            targetHallId,
            createHallSyncSnapshot(updatedHallRecord, hallEvName, hallEvDates)
          );
          await upsertHallToSupabase(updatedHallRecord, hallEvName, hallEvDates);

          setCloudStatus("connected");
          setCloudError(null);
          setSaveStatusMessage("Synced with cloud");
          setNoticeMessage(
            `Imported ${imported.booths.length} ${imported.booths.length === 1 ? "booth" : "booths"} and uploaded floor plan to cloud.`
          );
        } catch (uploadErr) {
          lastPushedSnapshotsRef.current.delete(targetHallId);
          const msg =
            uploadErr instanceof Error
              ? uploadErr.message
              : "Could not upload imported floor plan to Supabase Storage.";
          setCloudStatus("error");
          setCloudError(msg);
          setErrorMessage(
            `Imported ${imported.booths.length} booths locally, but floor plan upload failed: ${msg}`
          );
        } finally {
          uploadingFloorPlanHallIdsRef.current.delete(targetHallId);
        }
        return;
      }

      setNoticeMessage(
        `Imported ${imported.booths.length} ${imported.booths.length === 1 ? "booth" : "booths"} from ${file.name}.`
      );
    } catch (err) {
      setErrorMessage(
        err instanceof Error ? err.message : "Failed to import Hall JSON."
      );
    }
  };

  const handleAnalyze = async () => {
    if (!floorPlan || isAnalyzing) return;
    if (!isAdminUnlocked || !adminSessionToken) {
      setErrorMessage("Admin PIN is required to scan floor plans with AI.");
      setIsPinModalOpen(true);
      return;
    }

    const runId = ++activeRunIdRef.current;
    setIsAnalyzing(true);
    setLoadingText("Detecting exhibition booths...");
    setErrorMessage(null);
    setErrorDetails(null);
    setNoticeMessage(null);
    setHoveredIndex(null);
    setSelectedIndex(null);

    try {
      const [preparedFloorPlan, preparedReference] = await Promise.all([
        prepareImageForApi(floorPlan),
        referenceExample ? prepareImageForApi(referenceExample) : Promise.resolve(null),
      ]);

      if (activeRunIdRef.current !== runId) return;

      const startResponse = await fetch("/api/analyze-floor-plan", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${adminSessionToken}`,
        },
        body: JSON.stringify({
          floorPlan: preparedFloorPlan,
          referenceExample: preparedReference,
          instructions,
          model: selectedModel,
          thinkingLevel: reasoningDepth,
        }),
      });

      const startPayload = await parseJsonSafely<StartJobResponse>(startResponse);

      if (startResponse.status === 401) {
        handleLockAdmin();
        setIsPinModalOpen(true);
        throw new Error(
          startPayload.error || "Admin session expired or invalid PIN. Please unlock again."
        );
      }

      if (!startResponse.ok) {
        if (startPayload.details && startPayload.details !== startPayload.error) {
          setErrorDetails(startPayload.details);
        }
        throw new Error(
          startPayload.error || `Analysis failed with status ${startResponse.status}.`
        );
      }

      // Support synchronous responses from stateless serverless environments (e.g., Vercel)
      if (startPayload.status === "completed") {
        const detected = Array.isArray(startPayload.booths)
          ? startPayload.booths.map((b) => ({
              ...b,
              status: normalizeBoothStatus(b.status),
            }))
          : [];
        setBooths(detected);
        setZoneSelectedIndices([]);
        setDurationMs(
          typeof startPayload.durationMs === "number" ? startPayload.durationMs : null
        );
        setActiveModel(startPayload.model ?? selectedModel);
        setActiveReasoningDepth(startPayload.reasoningDepth ?? null);
        setHasAnalyzed(true);
        setShowOverlay(true);
        if (typeof window === "undefined" || window.innerWidth >= 1024) {
          setIsDrawerOpen(true);
        }
        return;
      }

      if (!startPayload.jobId) {
        throw new Error("Server did not return an analysis job ID.");
      }

      if (startPayload.statusText) {
        setLoadingText(startPayload.statusText);
      }

      const jobId = startPayload.jobId;

      while (activeRunIdRef.current === runId) {
        await new Promise((resolve) => window.setTimeout(resolve, 1500));
        if (activeRunIdRef.current !== runId) return;

        const pollResponse = await fetch(
          `/api/analyze-jobs/${encodeURIComponent(jobId)}`,
          {
            headers: {
              Authorization: `Bearer ${adminSessionToken}`,
            },
          }
        );
        const pollPayload = await parseJsonSafely<PollJobResponse>(pollResponse);

        if (pollResponse.status === 401) {
          handleLockAdmin();
          setIsPinModalOpen(true);
          throw new Error(
            pollPayload.error || "Admin session expired or invalid PIN. Please unlock again."
          );
        }

        if (!pollResponse.ok) {
          throw new Error(
            pollPayload.error || `Polling failed with status ${pollResponse.status}.`
          );
        }

        if (pollPayload.status === "running") {
          if (pollPayload.statusText) {
            setLoadingText(pollPayload.statusText);
          }
          continue;
        }

        if (pollPayload.status === "completed") {
          const detected = Array.isArray(pollPayload.booths)
            ? pollPayload.booths.map((b) => ({
                ...b,
                status: normalizeBoothStatus(b.status),
              }))
            : [];
          setBooths(detected);
          setZoneSelectedIndices([]);
          setDurationMs(
            typeof pollPayload.durationMs === "number" ? pollPayload.durationMs : null
          );
          setActiveModel(pollPayload.model ?? selectedModel);
          setActiveReasoningDepth(pollPayload.reasoningDepth ?? null);
          setHasAnalyzed(true);
          setShowOverlay(true);
          if (typeof window === "undefined" || window.innerWidth >= 1024) {
            setIsDrawerOpen(true);
          }
          return;
        }

        if (pollPayload.status === "failed") {
          if (pollPayload.details && pollPayload.details !== pollPayload.error) {
            setErrorDetails(pollPayload.details);
          }
          throw new Error(pollPayload.error || "Floor plan analysis failed.");
        }
      }
    } catch (err) {
      if (activeRunIdRef.current === runId) {
        setErrorMessage(
          err instanceof Error
            ? err.message
            : "An unexpected error occurred during analysis."
        );
      }
    } finally {
      if (activeRunIdRef.current === runId) {
        setIsAnalyzing(false);
        setLoadingText("Detecting exhibition booths...");
      }
    }
  };

  const isSupervisor = activeRole === "supervisor";
  const isAdminSupervisor =
    isSupervisor && isAdminUnlocked && supervisorViewMode === "admin";
  const isSupervisorDemo = isSupervisor && !isAdminSupervisor;
  const roleSelectValue = isSupervisor
    ? isAdminSupervisor
      ? "supervisor_admin"
      : "supervisor_demo"
    : activeRole;
  const canExport = Boolean(floorPlan || booths.length > 0);
  const canToggleHallMeasure =
    isAdminSupervisor || activeRole === "hall_measurement";
  const canToggleTrussAccess = isAdminSupervisor;
  const hallProgress = useMemo(
    () => computeHallProgress(booths, hallWorkflow),
    [booths, hallWorkflow]
  );
  const knownCrewInfo = useMemo(
    () => collectKnownCrewNames(activeEventHalls),
    [activeEventHalls]
  );
  const activeCrewCountsInHall = useMemo(
    () => countActiveCrewAssignmentsInHall(booths),
    [booths]
  );
  const effectiveCrewFilter = isSupervisor
    ? supervisorCrewFilter
    : onlyMyCrewFilter && activeRole !== "hall_measurement"
      ? activeCrew
      : "";
  const myCrewCount = useMemo(() => {
    if (isSupervisor || activeRole === "hall_measurement" || !activeCrew.trim()) {
      return 0;
    }
    return booths.filter((booth) => doesBoothMatchCrew(booth, activeRole, activeCrew))
      .length;
  }, [booths, activeRole, activeCrew, isSupervisor]);

  return (
    <div className="flex min-h-screen flex-col overflow-y-auto overflow-x-hidden bg-slate-50 text-slate-900 lg:h-screen lg:overflow-hidden">
      <input
        ref={importInputRef}
        type="file"
        accept="application/json,.json"
        onChange={handleImportFileChange}
        className="sr-only"
      />

      {/* Top Bar: Clean 2-row compact mobile header (<768px), flex-wrapping cleanly on md+ */}
      <header className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-b border-slate-200 bg-white px-3 py-2 md:min-h-14 md:gap-2 md:px-5 md:py-2">
        {/* Row 1 Left on mobile / Left group on desktop */}
        <div className="flex min-w-0 items-center gap-2 md:flex-none md:gap-3">
          {/* App Brand: ExpoOps */}
          <div className="flex shrink-0 items-center gap-2">
            <div
              aria-hidden="true"
              className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-blue-600 shadow-xs"
            >
              <svg
                viewBox="0 0 24 24"
                fill="none"
                className="h-4 w-4"
                xmlns="http://www.w3.org/2000/svg"
              >
                <rect x="3" y="3" width="7.5" height="7.5" rx="1.25" stroke="#ffffff" strokeWidth="1.9" />
                <rect x="13.5" y="3" width="7.5" height="7.5" rx="1.25" stroke="#ffffff" strokeWidth="1.9" />
                <rect x="3" y="13.5" width="18" height="7.5" rx="1.25" stroke="#ffffff" strokeWidth="1.9" />
              </svg>
            </div>
            <div className="flex flex-col leading-none">
              <span className="text-sm font-bold tracking-tight text-slate-900">
                ExpoOps
              </span>
              <span className="hidden text-[10px] font-medium text-slate-500 whitespace-nowrap lg:block">
                Exhibition Build &amp; Floor Plan Tracker
              </span>
            </div>
          </div>

          {/* Compact Cloud Sync Status Dot on Mobile (< sm) */}
          <span
            title={
              cloudStatus === "connected"
                ? "Live Cloud Sync (Supabase Realtime)"
                : cloudStatus === "error"
                  ? cloudError || "Sync Issue"
                  : cloudStatus === "connecting"
                    ? "Connecting..."
                    : "Local Mode"
            }
            className={`inline-flex shrink-0 items-center gap-1 rounded-md border px-1.5 py-0.5 text-[10px] font-semibold whitespace-nowrap sm:hidden ${
              cloudStatus === "connected"
                ? "border-emerald-200 bg-emerald-50 text-emerald-800"
                : cloudStatus === "error"
                  ? "border-red-200 bg-red-50 text-red-800"
                  : cloudStatus === "connecting"
                    ? "border-amber-200 bg-amber-50 text-amber-800"
                    : "border-slate-200 bg-slate-100 text-slate-600"
            }`}
          >
            <span
              className={`h-1.5 w-1.5 rounded-full ${
                cloudStatus === "connected"
                  ? "bg-emerald-500"
                  : cloudStatus === "error"
                    ? "bg-red-500"
                    : cloudStatus === "connecting"
                      ? "bg-amber-500"
                      : "bg-slate-400"
              }`}
            />
            {cloudStatus === "connected"
              ? "Cloud"
              : cloudStatus === "connecting"
                ? "Sync..."
                : cloudStatus === "error"
                  ? "Issue"
                  : "Local"}
          </span>
        </div>

        {/* Mobile Compact Toggle (< 768px) pinned right on Row 1 */}
        <button
          type="button"
          aria-expanded={isMobileControlsOpen}
          aria-label="Controls and progress"
          onClick={() => setIsMobileControlsOpen((prev) => !prev)}
          className={`ml-auto inline-flex min-h-[34px] shrink-0 items-center gap-1.5 rounded-lg border px-2.5 py-1 text-xs font-semibold transition-colors whitespace-nowrap md:hidden ${
            isMobileControlsOpen
              ? "border-blue-300 bg-blue-50 text-blue-800"
              : "border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100"
          }`}
        >
          <SlidersHorizontal className="h-3.5 w-3.5 shrink-0" />
          <span>Controls</span>
          {isSupervisor && booths.length > 0 && (
            <span className="font-mono text-[10px] font-bold text-slate-600 tabular-nums">
              {hallProgress.overallPct}%
            </span>
          )}
          <ChevronDown
            className={`h-3.5 w-3.5 shrink-0 text-slate-500 transition-transform ${
              isMobileControlsOpen ? "rotate-180" : ""
            }`}
          />
        </button>

        {/* Row 2 on Mobile: Event Switcher + Hall Switcher full width; wrapping cleanly on md+ */}
        <div className="order-3 flex w-full min-w-0 flex-wrap items-center gap-2 border-t border-slate-100 pt-1.5 md:order-none md:w-auto md:flex-wrap md:border-t-0 md:pt-0 md:gap-2">
          <div className="hidden h-6 w-px shrink-0 bg-slate-200 md:block" />
          <EventSwitcherMenu
            events={exhibitionEvents}
            activeEventId={activeEventId}
            isAdminSupervisor={isAdminSupervisor}
            onSelectEvent={handleSelectEvent}
            onCreateEvent={handleCreateEvent}
            onUpdateEvent={handleUpdateEventMetadata}
            onDeleteEvent={handleDeleteEvent}
          />
          <div className="hidden h-5 w-px shrink-0 bg-slate-200 md:block" />
          <HallSwitcherMenu
            halls={activeEventHalls}
            activeHallId={activeHallId}
            isSupervisor={isAdminSupervisor}
            canOpenOverview={isSupervisor}
            onSelectHall={handleSelectHall}
            onCreateHall={handleCreateHall}
            onDuplicateHall={handleDuplicateHall}
            onReplaceFloorPlan={handleReplaceFloorPlan}
            onRenameHall={handleRenameHall}
            onDeleteHall={handleDeleteHall}
            onOpenOverview={() => setIsOverviewOpen(true)}
          />
          {/* Cloud Sync Status Badge (sm+) */}
          <span
            title={
              cloudStatus === "connected"
                ? "Connected to Supabase Realtime"
                : cloudStatus === "error"
                  ? cloudError || "Supabase connection issue — working locally"
                  : cloudStatus === "connecting"
                    ? "Connecting to Supabase..."
                    : "Supabase keys not configured — saving locally in browser"
            }
            className={`hidden shrink-0 items-center gap-1.5 rounded-md border px-2 py-1 text-[11px] font-semibold whitespace-nowrap sm:inline-flex ${
              cloudStatus === "connected"
                ? "border-emerald-200 bg-emerald-50 text-emerald-800"
                : cloudStatus === "error"
                  ? "border-red-200 bg-red-50 text-red-800"
                  : cloudStatus === "connecting"
                    ? "border-amber-200 bg-amber-50 text-amber-800"
                    : "border-slate-200 bg-slate-100 text-slate-600"
            }`}
          >
            {cloudStatus === "connected" ? (
              <>
                <span className="h-2 w-2 rounded-full bg-emerald-500" />
                Live Cloud Sync
              </>
            ) : cloudStatus === "connecting" ? (
              <>
                <Loader2 className="h-3 w-3 animate-spin" />
                Connecting...
              </>
            ) : cloudStatus === "error" ? (
              <>
                <CloudOff className="h-3 w-3" />
                Sync Issue
              </>
            ) : (
              <>
                <Cloud className="h-3 w-3 text-slate-500" />
                Local Mode
              </>
            )}
          </span>
        </div>

        {/* Desktop Role-Specific Header Controls */}
        {isAdminSupervisor ? (
          <div className="hidden min-w-0 flex-wrap items-center gap-2 md:flex">
            {/* View / Edit Mode Switch */}
            <div
              role="group"
              aria-label="Workspace mode"
              className="flex items-center gap-1 rounded-lg bg-slate-100 p-1 shrink-0"
            >
              <button
                type="button"
                onClick={() => handleModeChange("view")}
                className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 ${
                  workspaceMode === "view"
                    ? "bg-white text-slate-900 shadow-xs"
                    : "text-slate-600 hover:text-slate-900"
                }`}
              >
                <Eye className="h-3.5 w-3.5" />
                View Mode
              </button>
              <button
                type="button"
                onClick={() => handleModeChange("edit")}
                disabled={!floorPlan}
                className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1 text-xs font-semibold transition-colors disabled:cursor-not-allowed disabled:opacity-50 whitespace-nowrap shrink-0 ${
                  workspaceMode === "edit"
                    ? "bg-blue-600 text-white shadow-xs"
                    : "text-slate-600 hover:text-slate-900"
                }`}
              >
                <Pencil className="h-3.5 w-3.5" />
                Edit Floor Plan
              </button>
            </div>

            {/* Supervisor Full Admin Actions */}
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => setIsSetupSidebarOpen((prev) => !prev)}
                className={`inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 ${
                  isSetupSidebarOpen
                    ? "border-blue-300 bg-blue-50 text-blue-800 hover:bg-blue-100"
                    : "border-slate-200 bg-white text-slate-700 hover:bg-slate-50"
                }`}
              >
                <SlidersHorizontal className="h-3.5 w-3.5" />
                Setup & AI
              </button>
              <button
                type="button"
                onClick={() => setIsOverviewOpen(true)}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-50 whitespace-nowrap shrink-0"
              >
                <LayoutGrid className="h-3.5 w-3.5 text-slate-500" />
                All Halls
              </button>
              <button
                type="button"
                onClick={() => importInputRef.current?.click()}
                disabled={isAnalyzing}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-50 disabled:opacity-50 whitespace-nowrap shrink-0"
              >
                <Upload className="h-3.5 w-3.5 text-slate-500" />
                Import Hall JSON
              </button>
              <button
                type="button"
                onClick={handleExportHallJson}
                disabled={!canExport || isAnalyzing}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-50 whitespace-nowrap shrink-0"
              >
                <Download className="h-3.5 w-3.5 text-slate-500" />
                Export Hall JSON
              </button>
              {(floorPlan || referenceExample || instructions.trim().length > 0 || booths.length > 0) && (
                <button
                  type="button"
                  onClick={handleReset}
                  disabled={isAnalyzing}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-600 transition-colors hover:bg-slate-50 hover:text-slate-900 disabled:opacity-50 whitespace-nowrap shrink-0"
                >
                  <RotateCcw className="h-3.5 w-3.5" />
                  Reset
                </button>
              )}
              <button
                type="button"
                onClick={handleLoadSample}
                disabled={isAnalyzing}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 transition-colors hover:bg-slate-50 disabled:opacity-50 whitespace-nowrap shrink-0"
              >
                <Sparkles className="h-3.5 w-3.5 text-blue-600" />
                Load Sample
              </button>
              <button
                type="button"
                onClick={handlePushLocalHallsToCloud}
                disabled={!isSupabaseConfigured || isPushingToCloud || isAnalyzing}
                title={
                  isSupabaseConfigured
                    ? "Upload localStorage halls & base64 floor plans to Supabase"
                    : "Configure VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY to push to cloud"
                }
                className="inline-flex items-center gap-1.5 rounded-lg border border-blue-200 bg-blue-50 px-3 py-1.5 text-xs font-semibold text-blue-800 transition-colors hover:bg-blue-100 disabled:cursor-not-allowed disabled:opacity-50 whitespace-nowrap shrink-0"
              >
                {isPushingToCloud ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <CloudUpload className="h-3.5 w-3.5" />
                )}
                {isPushingToCloud ? "Pushing..." : "Push Local Halls to Cloud"}
              </button>
              <button
                type="button"
                onClick={handleLockAdmin}
                title="Lock Supervisor Full Admin Mode"
                className="inline-flex items-center gap-1.5 rounded-lg border border-emerald-300 bg-emerald-50 px-3 py-1.5 text-xs font-semibold text-emerald-800 transition-colors hover:bg-emerald-100 whitespace-nowrap shrink-0"
              >
                <LockOpen className="h-3.5 w-3.5" />
                Lock Admin
              </button>
            </div>
          </div>
        ) : isSupervisorDemo ? (
          <div className="hidden min-w-0 flex-wrap items-center gap-2 md:flex">
            <span className="inline-flex items-center gap-1.5 rounded-md border border-amber-200 bg-amber-50 px-2.5 py-1 text-[11px] font-semibold text-amber-800 whitespace-nowrap">
              <Eye className="h-3 w-3" />
              Demo Mode (Read-Only)
            </span>
            <button
              type="button"
              onClick={() => setIsOverviewOpen(true)}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-50 whitespace-nowrap shrink-0"
            >
              <LayoutGrid className="h-3.5 w-3.5 text-slate-500" />
              All Halls
            </button>
            <button
              type="button"
              onClick={handleExportHallJson}
              disabled={!canExport}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-50 whitespace-nowrap shrink-0"
            >
              <Download className="h-3.5 w-3.5 text-slate-500" />
              Export Hall JSON
            </button>
            <button
              type="button"
              onClick={() => {
                if (isAdminUnlocked && adminSessionToken) {
                  setSupervisorViewMode("admin");
                } else {
                  setIsPinModalOpen(true);
                }
              }}
              className="inline-flex items-center gap-1.5 rounded-lg bg-slate-900 px-3 py-1.5 text-xs font-semibold text-white transition-colors hover:bg-slate-800 whitespace-nowrap shrink-0"
            >
              {isAdminUnlocked ? (
                <>
                  <ShieldCheck className="h-3.5 w-3.5" />
                  Full Admin
                </>
              ) : (
                <>
                  <Lock className="h-3.5 w-3.5" />
                  Unlock Admin
                </>
              )}
            </button>
          </div>
        ) : (
          <div className="hidden items-center gap-2 shrink-0 md:flex">
            <span className="text-xs font-medium text-slate-500 whitespace-nowrap">
              Field Worker Mode
            </span>
          </div>
        )}
      </header>

      {/* Collapsible Controls & Progress Wrapper (collapsed on mobile < 768px so map gets >=75-80% height) */}
      <div
        className={`${
          isMobileControlsOpen ? "block max-h-[50vh] overflow-y-auto" : "hidden"
        } shrink-0 md:block md:max-h-none md:overflow-visible`}
      >
        {/* Mobile Supervisor Secondary Actions (< 768px) */}
        {isAdminSupervisor && (
          <div className="flex flex-wrap items-center gap-2 border-b border-slate-200 bg-white px-3 py-2 md:hidden">
            <div
              role="group"
              aria-label="Mobile workspace mode"
              className="flex items-center gap-1 rounded-lg bg-slate-100 p-0.5"
            >
              <button
                type="button"
                onClick={() => handleModeChange("view")}
                className={`inline-flex items-center gap-1 rounded-md px-2.5 py-1 text-xs font-semibold transition-colors whitespace-nowrap ${
                  workspaceMode === "view"
                    ? "bg-white text-slate-900 shadow-xs"
                    : "text-slate-600"
                }`}
              >
                <Eye className="h-3.5 w-3.5" />
                View
              </button>
              <button
                type="button"
                onClick={() => handleModeChange("edit")}
                disabled={!floorPlan}
                className={`inline-flex items-center gap-1 rounded-md px-2.5 py-1 text-xs font-semibold transition-colors disabled:opacity-50 whitespace-nowrap ${
                  workspaceMode === "edit"
                    ? "bg-blue-600 text-white shadow-xs"
                    : "text-slate-600"
                }`}
              >
                <Pencil className="h-3.5 w-3.5" />
                Edit
              </button>
            </div>
            <button
              type="button"
              onClick={() => {
                setIsSetupSidebarOpen((prev) => !prev);
                setIsMobileControlsOpen(false);
              }}
              className={`inline-flex items-center gap-1 rounded-lg border px-2.5 py-1 text-xs font-semibold whitespace-nowrap ${
                isSetupSidebarOpen
                  ? "border-blue-300 bg-blue-50 text-blue-800"
                  : "border-slate-200 bg-white text-slate-700"
              }`}
            >
              <SlidersHorizontal className="h-3.5 w-3.5" />
              Setup & AI
            </button>
            <button
              type="button"
              onClick={() => {
                setIsOverviewOpen(true);
                setIsMobileControlsOpen(false);
              }}
              className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-xs font-medium text-slate-700 whitespace-nowrap"
            >
              <LayoutGrid className="h-3.5 w-3.5 text-slate-500" />
              All Halls
            </button>
            <button
              type="button"
              onClick={() => importInputRef.current?.click()}
              disabled={isAnalyzing}
              className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-xs font-medium text-slate-700 disabled:opacity-50 whitespace-nowrap"
            >
              <Upload className="h-3.5 w-3.5 text-slate-500" />
              Import
            </button>
            <button
              type="button"
              onClick={handleExportHallJson}
              disabled={!canExport || isAnalyzing}
              className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-xs font-medium text-slate-700 disabled:opacity-50 whitespace-nowrap"
            >
              <Download className="h-3.5 w-3.5 text-slate-500" />
              Export
            </button>
            {(floorPlan || referenceExample || instructions.trim().length > 0 || booths.length > 0) && (
              <button
                type="button"
                onClick={handleReset}
                disabled={isAnalyzing}
                className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-xs font-medium text-slate-600 disabled:opacity-50 whitespace-nowrap"
              >
                <RotateCcw className="h-3.5 w-3.5" />
                Reset
              </button>
            )}
            <button
              type="button"
              onClick={handleLoadSample}
              disabled={isAnalyzing}
              className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-xs font-semibold text-slate-700 disabled:opacity-50 whitespace-nowrap"
            >
              <Sparkles className="h-3.5 w-3.5 text-blue-600" />
              Sample
            </button>
            <button
              type="button"
              onClick={handlePushLocalHallsToCloud}
              disabled={!isSupabaseConfigured || isPushingToCloud || isAnalyzing}
              className="inline-flex items-center gap-1 rounded-lg border border-blue-200 bg-blue-50 px-2.5 py-1 text-xs font-semibold text-blue-800 disabled:opacity-50 whitespace-nowrap"
            >
              {isPushingToCloud ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <CloudUpload className="h-3.5 w-3.5" />
              )}
              {isPushingToCloud ? "Pushing..." : "Push to Cloud"}
            </button>
            <button
              type="button"
              onClick={handleLockAdmin}
              className="inline-flex items-center gap-1 rounded-lg border border-emerald-300 bg-emerald-50 px-2.5 py-1 text-xs font-semibold text-emerald-800 whitespace-nowrap"
            >
              <LockOpen className="h-3.5 w-3.5" />
              Lock
            </button>
          </div>
        )}

        {isSupervisorDemo && (
          <div className="flex flex-wrap items-center gap-2 border-b border-slate-200 bg-white px-3 py-2 md:hidden">
            <span className="inline-flex items-center gap-1 rounded-md border border-amber-200 bg-amber-50 px-2 py-1 text-[11px] font-semibold text-amber-800 whitespace-nowrap">
              <Eye className="h-3 w-3" />
              Demo Mode (Read-Only)
            </span>
            <button
              type="button"
              onClick={() => {
                setIsOverviewOpen(true);
                setIsMobileControlsOpen(false);
              }}
              className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-xs font-medium text-slate-700 whitespace-nowrap"
            >
              <LayoutGrid className="h-3.5 w-3.5 text-slate-500" />
              All Halls
            </button>
            <button
              type="button"
              onClick={handleExportHallJson}
              disabled={!canExport}
              className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-xs font-medium text-slate-700 disabled:opacity-50 whitespace-nowrap"
            >
              <Download className="h-3.5 w-3.5 text-slate-500" />
              Export
            </button>
            <button
              type="button"
              onClick={() => {
                if (isAdminUnlocked && adminSessionToken) {
                  setSupervisorViewMode("admin");
                } else {
                  setIsPinModalOpen(true);
                }
                setIsMobileControlsOpen(false);
              }}
              className="inline-flex items-center gap-1 rounded-lg bg-slate-900 px-2.5 py-1 text-xs font-semibold text-white whitespace-nowrap"
            >
              <Lock className="h-3.5 w-3.5" />
              {isAdminUnlocked ? "Full Admin" : "Unlock Admin"}
            </button>
          </div>
        )}

        {/* Workflow Control Bar */}
        <div className="flex w-full shrink-0 flex-col gap-2.5 border-b border-slate-200 bg-slate-50 px-3 py-2.5 md:flex-row md:flex-wrap md:items-center md:justify-between md:gap-x-4 md:gap-y-2 md:px-5 md:py-2">
          <div className="grid w-full grid-cols-1 gap-2.5 sm:flex sm:w-auto sm:flex-wrap sm:items-center sm:gap-3">
            {/* Active Role Selector (Three Access Tiers) */}
            <label className="flex w-full min-w-0 items-center justify-between gap-2 text-xs font-medium text-slate-600 sm:w-auto sm:justify-start">
              <span className="shrink-0 whitespace-nowrap">Active Role</span>
              <select
                value={roleSelectValue}
                onChange={(e) => handleRoleSelectChange(e.target.value)}
                className="min-w-0 flex-1 rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-900 focus:border-blue-500 focus:outline-none sm:flex-none sm:py-1"
              >
                <optgroup label="Supervisor">
                  <option value="supervisor_demo">
                    Supervisor (Demo – Read-Only)
                  </option>
                  <option value="supervisor_admin">
                    Supervisor (Full Admin){isAdminUnlocked ? " · Unlocked" : " · PIN"}
                  </option>
                </optgroup>
                <optgroup label="Trade Workers (Public)">
                  {ROLE_OPTIONS.filter((opt) => opt.value !== "supervisor").map(
                    (opt) => (
                      <option key={opt.value} value={opt.value}>
                        {opt.label}
                      </option>
                    )
                  )}
                </optgroup>
              </select>
            </label>

            <div className="hidden h-4 w-px bg-slate-300 md:block" />

            {/* Tier A: Hall Measurement Master Switch */}
            <div className="flex w-full items-center justify-between gap-2 sm:w-auto sm:justify-start">
              <span className="text-xs font-medium text-slate-600 whitespace-nowrap">
                1. Hall Measurement
              </span>
              <button
                type="button"
                disabled={!canToggleHallMeasure}
                onClick={() =>
                  handleToggleHallMeasurement(!hallWorkflow.hallMeasurementCompleted)
                }
                title={
                  canToggleHallMeasure
                    ? "Toggle Hall Layout & Measurement completion"
                    : "Controlled by Supervisor or 1. Hall Measurement role"
                }
                className={`inline-flex items-center gap-1.5 rounded-md border px-2.5 py-1 text-xs font-semibold transition-colors disabled:cursor-default whitespace-nowrap ${
                  hallWorkflow.hallMeasurementCompleted
                    ? "border-emerald-300 bg-emerald-50 text-emerald-800 hover:bg-emerald-100 disabled:hover:bg-emerald-50"
                    : "border-amber-300 bg-amber-50 text-amber-900 hover:bg-amber-100 disabled:hover:bg-amber-50"
                }`}
              >
                {hallWorkflow.hallMeasurementCompleted ? (
                  <>
                    <CheckCircle2 className="h-3.5 w-3.5 text-emerald-600" />
                    Completed
                  </>
                ) : (
                  <>
                    <Lock className="h-3.5 w-3.5 text-amber-700" />
                    Pending
                  </>
                )}
              </button>
            </div>

            {/* Tier B: Truss Access Override Switch */}
            <div className="flex w-full flex-col gap-1.5 sm:w-auto sm:flex-row sm:items-center sm:gap-2">
              <span className="text-xs font-medium text-slate-600 whitespace-nowrap">
                Truss Access
              </span>
              <div className="grid w-full grid-cols-2 rounded-md border border-slate-300 bg-white p-0.5 sm:flex sm:w-auto">
                <button
                  type="button"
                  disabled={!canToggleTrussAccess}
                  onClick={() => handleSetTrussAccessMode("strict")}
                  className={`rounded px-2 py-1 text-[11px] font-semibold transition-colors disabled:cursor-default sm:py-0.5 ${
                    hallWorkflow.trussAccessMode === "strict"
                      ? "bg-slate-800 text-white"
                      : "text-slate-600 hover:text-slate-900"
                  }`}
                >
                  Strict Zone Lock
                </button>
                <button
                  type="button"
                  disabled={!canToggleTrussAccess}
                  onClick={() => handleSetTrussAccessMode("open_hall")}
                  className={`rounded px-2 py-1 text-[11px] font-semibold transition-colors disabled:cursor-default sm:py-0.5 ${
                    hallWorkflow.trussAccessMode === "open_hall"
                      ? "bg-amber-500 text-white"
                      : "text-slate-600 hover:text-slate-900"
                  }`}
                >
                  <span className="sm:hidden">Open Hall (Alongside)</span>
                  <span className="hidden sm:inline">Open Hall / Work Alongside Trusses</span>
                </button>
              </div>
            </div>
            {/* My Crew / Work-Pair Identity (Trade Roles) */}
            {!isSupervisor ? (
              <>
                <div className="hidden h-4 w-px bg-slate-300 md:block" />
                <div className="flex w-full flex-col gap-2 sm:w-auto sm:flex-row sm:flex-wrap sm:items-center">
                  {(() => {
                    const matchedOption = knownCrewInfo.allKnownCrews.find(
                      (c) => c.toLowerCase() === activeCrew.trim().toLowerCase()
                    );
                    const showCustomInput = isCustomCrewMode || !matchedOption;
                    const selectValue = showCustomInput
                      ? "__custom__"
                      : matchedOption ?? "__custom__";
                    return (
                      <div className="flex w-full flex-wrap items-center gap-1.5 sm:w-auto">
                        <label
                          htmlFor="my-crew-select"
                          className="inline-flex shrink-0 items-center gap-1.5 text-xs font-medium text-slate-600 whitespace-nowrap"
                        >
                          <Users className="h-3.5 w-3.5 text-blue-600" />
                          <span>My Crew / Pair</span>
                        </label>
                        <select
                          id="my-crew-select"
                          aria-label="My Crew or Pair preset"
                          value={selectValue}
                          onChange={(e) => {
                            const val = e.target.value;
                            if (val === "__custom__") {
                              setIsCustomCrewMode(true);
                              if (matchedOption) setActiveCrew("");
                            } else {
                              setIsCustomCrewMode(false);
                              setActiveCrew(val);
                            }
                          }}
                          className="min-w-0 flex-1 rounded-md border border-slate-300 bg-white px-2 py-1.5 text-xs font-semibold text-slate-900 focus:border-blue-500 focus:outline-none sm:flex-none sm:py-1"
                        >
                          {knownCrewInfo.customCrews.length > 0 && (
                            <optgroup label="Active Custom Crews">
                              {knownCrewInfo.customCrews.map((crew) => (
                                <option key={crew} value={crew}>
                                  {crew}
                                </option>
                              ))}
                            </optgroup>
                          )}
                          <optgroup label="Crew Presets (1–20)">
                            {DEFAULT_CREW_PRESETS.map((preset) => (
                              <option key={preset} value={preset}>
                                {preset}
                              </option>
                            ))}
                          </optgroup>
                          <option value="__custom__">Custom Crew Name...</option>
                        </select>
                        {showCustomInput && (
                          <input
                            type="text"
                            value={activeCrew}
                            onChange={(e) => setActiveCrew(e.target.value)}
                            placeholder="e.g. Matti & Teppo"
                            aria-label="Custom crew name"
                            autoFocus
                            className="w-full rounded-md border border-blue-400 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-900 placeholder:text-slate-400 focus:border-blue-500 focus:outline-none sm:w-36 sm:px-2 sm:py-1"
                          />
                        )}
                      </div>
                    );
                  })()}
                  {activeRole !== "hall_measurement" && (
                    <button
                      type="button"
                      aria-pressed={onlyMyCrewFilter}
                      disabled={!activeCrew.trim()}
                      onClick={() => setOnlyMyCrewFilter((prev) => !prev)}
                      className={`inline-flex w-full items-center justify-between gap-1.5 rounded-md border px-2.5 py-1.5 text-xs font-semibold transition-colors disabled:cursor-not-allowed disabled:opacity-50 sm:w-auto sm:justify-center sm:py-1 ${
                        onlyMyCrewFilter && activeCrew.trim()
                          ? "border-blue-600 bg-blue-600 text-white hover:bg-blue-700"
                          : "border-slate-300 bg-white text-slate-700 hover:bg-slate-100"
                      }`}
                    >
                      <span>Show Only My Crew's Booths</span>
                      <span
                        className={`rounded px-1.5 py-0.5 font-mono text-[10px] tabular-nums sm:px-1 sm:py-0 ${
                          onlyMyCrewFilter && activeCrew.trim()
                            ? "bg-white/20 text-white"
                            : "bg-slate-100 text-slate-600"
                        }`}
                      >
                        {myCrewCount}
                      </span>
                    </button>
                  )}
                </div>
              </>
            ) : (
              /* Supervisor Crew Filter (Dynamic Active Crews + Presets) */
              booths.length > 0 && (
                <>
                  <div className="hidden h-4 w-px bg-slate-300 md:block" />
                  <div className="flex w-full min-w-0 items-center gap-2 sm:w-auto sm:gap-1.5">
                    <label
                      htmlFor="supervisor-crew-filter"
                      className="inline-flex shrink-0 items-center gap-1.5 text-xs font-medium text-slate-600 whitespace-nowrap"
                    >
                      <Users className="h-3.5 w-3.5 text-blue-600" />
                      <span>Filter Crew</span>
                    </label>
                    <select
                      id="supervisor-crew-filter"
                      aria-label="Filter map by crew"
                      value={supervisorCrewFilter}
                      onChange={(e) => setSupervisorCrewFilter(e.target.value)}
                      className={`min-w-0 flex-1 rounded-md border px-2 py-1.5 text-xs font-semibold focus:border-blue-500 focus:outline-none sm:flex-none sm:py-1 ${
                        supervisorCrewFilter
                          ? "border-blue-500 bg-blue-50 text-blue-900"
                          : "border-slate-300 bg-white text-slate-900"
                      }`}
                    >
                      <option value="">
                        All Crews
                        {activeCrewCountsInHall.length > 0
                          ? ` (${activeCrewCountsInHall.length} active)`
                          : ""}
                      </option>
                      {activeCrewCountsInHall.length > 0 && (
                        <optgroup label="Active in This Hall">
                          {activeCrewCountsInHall.map((entry) => (
                            <option key={`act-${entry.name}`} value={entry.name}>
                              {entry.name} ({entry.count})
                            </option>
                          ))}
                        </optgroup>
                      )}
                      {(() => {
                        const activeLower = new Set(
                          activeCrewCountsInHall.map((e) => e.name.toLowerCase())
                        );
                        const others = knownCrewInfo.allKnownCrews.filter(
                          (c) => !activeLower.has(c.toLowerCase())
                        );
                        return (
                          others.length > 0 && (
                            <optgroup label="Other Crews (0 active here)">
                              {others.map((crew) => (
                                <option key={`oth-${crew}`} value={crew}>
                                  {crew}
                                </option>
                              ))}
                            </optgroup>
                          )
                        );
                      })()}
                    </select>
                    {supervisorCrewFilter && (
                      <button
                        type="button"
                        onClick={() => setSupervisorCrewFilter("")}
                        title="Clear crew filter"
                        aria-label="Clear crew filter"
                        className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded border border-slate-200 bg-white text-slate-500 hover:bg-slate-100 hover:text-slate-900 sm:h-6 sm:w-6"
                      >
                        <X className="h-3.5 w-3.5" />
                      </button>
                    )}
                  </div>
                </>
              )
            )}
          </div>

          {/* Inline Color Legend */}
          <div className="hidden items-center gap-3 text-[11px] font-medium text-slate-600 2xl:flex whitespace-nowrap shrink-0">
            <span className="inline-flex items-center gap-1.5">
              <span className="h-2.5 w-2.5 rounded-xs border border-slate-500 bg-slate-300" />
              Locked
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="h-2.5 w-2.5 rounded-xs border border-amber-600 bg-amber-300" />
              Ready
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="h-2.5 w-2.5 rounded-xs border border-blue-700 bg-blue-400" />
              In Progress
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="h-2.5 w-2.5 rounded-xs border border-emerald-700 bg-emerald-400" />
              Done
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="h-2.5 w-2.5 rounded-xs border border-red-700 bg-red-400" />
              Danger / Blocked
            </span>
          </div>
        </div>

        {/* Compact Supervisor Hall Progress Bar */}
        {activeRole === "supervisor" && booths.length > 0 && (
          <div className="flex w-full shrink-0 flex-col gap-2.5 border-b border-slate-200 bg-white px-3 py-2.5 lg:flex-row lg:items-center lg:justify-between lg:gap-x-5 lg:px-5 lg:py-2">
            <div className="grid w-full grid-cols-2 gap-x-3 gap-y-2 sm:grid-cols-4 lg:flex lg:flex-1 lg:flex-wrap lg:items-center lg:gap-x-4 lg:gap-y-1.5">
              {hallProgress.stages.map((stage) => (
                <div key={stage.key} className="min-w-0 lg:min-w-[84px] lg:max-w-[130px] lg:flex-1">
                  <div className="flex items-baseline justify-between gap-1 text-[11px]">
                    <span className="truncate font-medium text-slate-600">{stage.label}</span>
                    <span className="font-mono font-semibold text-slate-900 tabular-nums">
                      {stage.pct}%
                    </span>
                  </div>
                  <div className="mt-1 h-1.5 w-full overflow-hidden rounded-full bg-slate-200">
                    <div
                      style={{ width: `${stage.pct}%` }}
                      className={`h-full rounded-full transition-all ${
                        stage.pct === 100
                          ? "bg-emerald-600"
                          : stage.pct > 0
                            ? "bg-blue-600"
                            : "bg-slate-300"
                      }`}
                    />
                  </div>
                </div>
              ))}
            </div>

            <div className="flex w-full flex-wrap items-center gap-2 border-t border-slate-100 pt-2 lg:w-auto lg:border-t-0 lg:border-l lg:border-slate-200 lg:pt-0 lg:pl-4 shrink-0">
              <button
                type="button"
                onClick={handleOpenIssuesTab}
                className={`inline-flex items-center gap-1.5 rounded-md border px-2.5 py-1 text-xs font-semibold tabular-nums transition-colors whitespace-nowrap ${
                  hallProgress.dangerZoneCount > 0
                    ? "border-red-300 bg-red-50 text-red-800 hover:bg-red-100"
                    : "border-slate-200 bg-slate-50 text-slate-600 hover:bg-slate-100"
                }`}
              >
                <ShieldAlert className="h-3.5 w-3.5" />
                {hallProgress.dangerZoneCount} Danger
              </button>
              <button
                type="button"
                onClick={handleOpenIssuesTab}
                className={`inline-flex items-center gap-1.5 rounded-md border px-2.5 py-1 text-xs font-semibold tabular-nums transition-colors whitespace-nowrap ${
                  hallProgress.blockerCount > 0
                    ? "border-red-300 bg-red-50 text-red-800 hover:bg-red-100"
                    : "border-slate-200 bg-slate-50 text-slate-600 hover:bg-slate-100"
                }`}
              >
                <Flag className="h-3.5 w-3.5" />
                {hallProgress.blockerCount} Blockers
              </button>
              {hallProgress.graphicsPendingCount > 0 && (
                <span className="inline-flex items-center gap-1 text-[11px] font-medium text-emerald-800 tabular-nums whitespace-nowrap">
                  <AlertTriangle className="h-3.5 w-3.5 text-amber-600" />
                  {hallProgress.graphicsPendingCount} No Graphics
                </span>
              )}
            </div>
          </div>
        )}
      </div>

      {/* Subtle Confirmation Notice */}
      {noticeMessage && !errorMessage && (
        <div
          role="status"
          className="flex items-center justify-between gap-2 border-b border-emerald-200 bg-emerald-50 px-3 py-2 text-xs text-emerald-900 sm:gap-3 sm:px-5"
        >
          <span className="min-w-0 font-medium break-words">{noticeMessage}</span>
          <button
            type="button"
            onClick={() => setNoticeMessage(null)}
            aria-label="Dismiss notice"
            className="shrink-0 rounded p-0.5 text-emerald-700 hover:bg-emerald-100"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      )}

      {/* Readable Error Alert Box */}
      {errorMessage && (
        <div
          role="alert"
          className="border-b border-red-200 bg-red-50 px-3 py-3 text-red-900 sm:px-5"
        >
          <div className="flex flex-wrap items-start justify-between gap-3 sm:flex-nowrap sm:gap-4">
            <div className="flex items-start gap-2.5">
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-red-600" />
              <div className="space-y-1">
                <p className="text-xs font-semibold text-red-900">
                  Unable to complete request
                </p>
                <p className="text-xs leading-relaxed text-red-800">{errorMessage}</p>
                {errorDetails && (
                  <details className="pt-0.5 text-[11px] text-red-700">
                    <summary className="cursor-pointer font-medium hover:text-red-900">
                      Show raw API error details
                    </summary>
                    <pre className="mt-1.5 max-h-32 overflow-auto rounded border border-red-200 bg-white/80 p-2 font-mono text-[11px] whitespace-pre-wrap break-words text-red-900">
                      {errorDetails}
                    </pre>
                  </details>
                )}
              </div>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              {isAdminSupervisor && floorPlan && !isAnalyzing && (
                <button
                  type="button"
                  onClick={handleAnalyze}
                  className="rounded-md border border-red-200 bg-white px-2.5 py-1 text-xs font-semibold text-red-800 transition-colors hover:bg-red-100 whitespace-nowrap"
                >
                  Retry
                </button>
              )}
              <button
                type="button"
                onClick={() => {
                  setErrorMessage(null);
                  setErrorDetails(null);
                }}
                aria-label="Dismiss error"
                className="rounded p-1 text-red-600 hover:bg-red-100"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Main Workspace */}
      <main
        className="flex min-h-0 flex-1 flex-col lg:flex-row lg:overflow-hidden"
      >
        {isAdminSupervisor && isSetupSidebarOpen && (
          <InputSidebar
            floorPlan={floorPlan}
            referenceExample={referenceExample}
            instructions={instructions}
            selectedModel={selectedModel}
            reasoningDepth={reasoningDepth}
            isAnalyzing={isAnalyzing}
            onFloorPlanChange={handleFloorPlanChange}
            onReferenceExampleChange={(img) => {
              setReferenceExample(img);
              setErrorMessage(null);
            }}
            onInstructionsChange={setInstructions}
            onModelChange={setSelectedModel}
            onReasoningDepthChange={setReasoningDepth}
            onAnalyze={handleAnalyze}
            onUploadError={setErrorMessage}
          />
        )}

        <FloorPlanCanvas
          hallKey={activeHallId}
          floorPlan={floorPlan}
          booths={booths}
          hasAnalyzed={hasAnalyzed}
          isAnalyzing={isAnalyzing}
          loadingText={loadingText}
          elapsedSeconds={elapsedSeconds}
          workspaceMode={workspaceMode}
          editTool={editTool}
          viewTool={viewTool}
          activeRole={activeRole}
          activeCrew={activeCrew}
          onlyMyCrewFilter={onlyMyCrewFilter}
          crewFilterTarget={effectiveCrewFilter}
          availableCrews={knownCrewInfo.allKnownCrews}
          isReadOnly={isSupervisorDemo}
          hallWorkflow={hallWorkflow}
          showOverlay={showOverlay}
          hoveredIndex={hoveredIndex}
          selectedIndex={selectedIndex}
          zoneSelectedIndices={zoneSelectedIndices}
          autoFocusBoothInput={autoFocusBoothInput}
          isDrawerOpen={isDrawerOpen}
          onToggleOverlay={() => setShowOverlay((prev) => !prev)}
          onEditToolChange={setEditTool}
          onViewToolChange={setViewTool}
          onHoverBooth={setHoveredIndex}
          onSelectBooth={handleSelectBooth}
          onZoneSelectionChange={setZoneSelectedIndices}
          onBatchSetTrussStatus={handleBatchSetTrussStatus}
          onBatchAssignCrew={isAdminSupervisor ? handleBatchAssignCrew : undefined}
          onUpdateBoothBox={handleUpdateBoothBox}
          onUpdateBoothNumber={handleUpdateBoothNumber}
          onAddBooth={handleAddBooth}
          onDeleteBooth={handleDeleteBooth}
          onBatchReplaceBooths={handleBatchReplaceBooths}
          onAutoFocusHandled={() => setAutoFocusBoothInput(false)}
          onToggleDrawer={() => setIsDrawerOpen((prev) => !prev)}
          onLoadSample={handleLoadSample}
          onTriggerUpload={isAdminSupervisor ? handleReplaceFloorPlan : undefined}
        />

        <InspectorDrawer
          isOpen={isDrawerOpen}
          hallName={hallName}
          booths={booths}
          hasAnalyzed={hasAnalyzed}
          workspaceMode={workspaceMode}
          activeRole={activeRole}
          activeCrew={activeCrew}
          onlyMyCrewFilter={onlyMyCrewFilter}
          crewFilterTarget={effectiveCrewFilter}
          availableCrews={knownCrewInfo.allKnownCrews}
          isReadOnly={isSupervisorDemo}
          hallWorkflow={hallWorkflow}
          durationMs={durationMs}
          activeModel={activeModel}
          activeReasoningDepth={activeReasoningDepth}
          saveStatusMessage={saveStatusMessage}
          hoveredIndex={hoveredIndex}
          selectedIndex={selectedIndex}
          requestedTab={requestedDrawerTab}
          onRequestedTabHandled={() => setRequestedDrawerTab(null)}
          onClearCrewFilter={() => {
            if (isSupervisor) {
              setSupervisorCrewFilter("");
            } else {
              setOnlyMyCrewFilter(false);
            }
          }}
          onHallNameChange={handleHallNameChange}
          onHoverBooth={setHoveredIndex}
          onSelectBooth={handleSelectBooth}
          onFocusBoothIndex={handleFocusBoothIndex}
          onDeleteBooth={handleDeleteBooth}
          onToggleHallMeasurement={handleToggleHallMeasurement}
          onToggleHallMeasurementClaim={handleToggleHallMeasurementClaim}
          onUpdateBoothStatus={handleUpdateBoothStatus}
          onSetStageCrew={handleSetStageCrew}
          onExportHallJson={handleExportHallJson}
          onClose={() => setIsDrawerOpen(false)}
        />
      </main>

      <AllHallsOverviewModal
        isOpen={isSupervisor && isOverviewOpen}
        isReadOnly={isSupervisorDemo}
        eventName={eventName}
        eventSubtitle={eventSubtitle}
        halls={activeEventHalls}
        activeHallId={activeHallId}
        onClose={() => setIsOverviewOpen(false)}
        onOpenHall={handleSelectHall}
        onCreateHall={handleCreateHall}
        onDuplicateHall={handleDuplicateHall}
        onRenameHall={handleRenameHall}
        onDeleteHall={handleDeleteHall}
        onUpdateEventMetadata={({ eventName: nextName, eventSubtitle: nextSubtitle }) =>
          handleUpdateEventMetadata(activeEventId, {
            eventName: nextName,
            eventSubtitle: nextSubtitle,
          })
        }
      />

      <AdminPinModal
        isOpen={isPinModalOpen}
        onClose={() => setIsPinModalOpen(false)}
        onVerified={handleAdminVerified}
      />
    </div>
  );
}
