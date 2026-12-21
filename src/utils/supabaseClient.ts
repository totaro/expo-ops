import { createClient } from "@supabase/supabase-js";
import type { SupabaseClient } from "@supabase/supabase-js";
import type {
  DetectedBooth,
  HallRecord,
  PersistedFloorPlan,
  UploadedImage,
} from "../types/booth";
import {
  DEFAULT_EVENT_ID,
  DEFAULT_EVENT_NAME,
  sanitizeBoothList,
  sanitizeFileName,
} from "./persistence";
import { loadHtmlImage, renderImageToJpegCanvas } from "./imageHelpers";
import { normalizeBoothRecord } from "./workflow";

export const HALLS_TABLE = "exhibition_halls";
export const FLOOR_PLANS_BUCKET = "floor-plans";

export interface SupabaseHallRow {
  id: string;
  event_id: string | null;
  event_name: string | null;
  event_dates: string | null;
  name: string;
  floor_plan_url: string | null;
  image_width: number | null;
  image_height: number | null;
  custom_instructions: string | null;
  hall_measurement_done: boolean | null;
  open_hall_truss_access: boolean | null;
  booths: unknown;
  updated_at: string | null;
}

function readSupabaseEnv(
  name: "VITE_SUPABASE_URL" | "VITE_SUPABASE_ANON_KEY"
): string {
  const viteVal = import.meta.env?.[name];
  if (typeof viteVal === "string" && viteVal.trim()) {
    return viteVal.trim();
  }
  const proc = (
    globalThis as { process?: { env?: Record<string, string | undefined> } }
  ).process;
  const procVal = proc?.env?.[name];
  if (typeof procVal === "string" && procVal.trim()) {
    return procVal.trim();
  }
  return "";
}

const SUPABASE_URL = readSupabaseEnv("VITE_SUPABASE_URL");
const SUPABASE_ANON_KEY = readSupabaseEnv("VITE_SUPABASE_ANON_KEY");

export const isSupabaseConfigured = Boolean(
  SUPABASE_URL &&
    SUPABASE_ANON_KEY &&
    /^https?:\/\//i.test(SUPABASE_URL)
);

export const supabase: SupabaseClient | null = isSupabaseConfigured
  ? createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
      realtime: {
        params: {
          eventsPerSecond: 10,
        },
      },
    })
  : null;

export function isRemoteHttpUrl(url: string | null | undefined): boolean {
  return typeof url === "string" && /^https?:\/\//i.test(url.trim());
}

function deriveFileNameFromUrl(url: string, fallbackHallName: string): string {
  try {
    const parsed = new URL(url);
    const segment = parsed.pathname.split("/").filter(Boolean).pop();
    if (segment) return decodeURIComponent(segment);
  } catch {
    // Ignore malformed URLs
  }
  return `${sanitizeFileName(fallbackHallName || "floor_plan")}.jpg`;
}

export function rowToHallRecord(row: SupabaseHallRow): {
  hall: HallRecord;
  eventName?: string;
  eventSubtitle?: string;
} {
  const booths: DetectedBooth[] = sanitizeBoothList(row.booths);
  const rawUrl = typeof row.floor_plan_url === "string" ? row.floor_plan_url.trim() : "";
  const floorPlan: PersistedFloorPlan | null =
    isRemoteHttpUrl(rawUrl) || rawUrl.startsWith("data:image/")
      ? {
          fileName: deriveFileNameFromUrl(rawUrl, row.name),
          mimeType: rawUrl.toLowerCase().endsWith(".png")
            ? "image/png"
            : rawUrl.toLowerCase().endsWith(".webp")
              ? "image/webp"
              : "image/jpeg",
          dataUrl: rawUrl,
          width: Number(row.image_width) || 1000,
          height: Number(row.image_height) || 700,
        }
      : null;

  const eventId = row.event_id?.trim() || DEFAULT_EVENT_ID;
  const eventName = row.event_name?.trim() || DEFAULT_EVENT_NAME;
  const eventSubtitle =
    typeof row.event_dates === "string" ? row.event_dates.trim() : "";

  const hall: HallRecord = {
    id: row.id,
    eventId,
    eventName,
    eventSubtitle,
    name: row.name?.trim() || "Hall A",
    customInstructions: row.custom_instructions ?? "",
    floorPlan,
    booths,
    workflow: {
      hallMeasurementCompleted: Boolean(row.hall_measurement_done),
      trussAccessMode: row.open_hall_truss_access ? "open_hall" : "strict",
    },
    activeModel: null,
    activeReasoningDepth: null,
    durationMs: null,
    hasAnalyzed: booths.length > 0,
    updatedAt: row.updated_at || new Date().toISOString(),
  };

  return {
    hall,
    eventName: row.event_name?.trim() || undefined,
    eventSubtitle:
      typeof row.event_dates === "string" ? row.event_dates.trim() : undefined,
  };
}

export function hallRecordToRow(
  hall: HallRecord,
  fallbackEventName: string,
  fallbackEventDates: string
): SupabaseHallRow {
  const rawUrl = hall.floorPlan?.dataUrl?.trim() ?? "";
  // Never store large base64 strings in Postgres rows — only public Storage URLs
  const safeFloorPlanUrl = isRemoteHttpUrl(rawUrl) ? rawUrl : null;
  const eventId = hall.eventId?.trim() || DEFAULT_EVENT_ID;
  const eventName =
    hall.eventName?.trim() || fallbackEventName.trim() || DEFAULT_EVENT_NAME;
  const eventDates =
    typeof hall.eventSubtitle === "string"
      ? hall.eventSubtitle.trim()
      : fallbackEventDates.trim();

  return {
    id: hall.id,
    event_id: eventId,
    event_name: eventName,
    event_dates: eventDates,
    name: hall.name.trim() || "Untitled Hall",
    floor_plan_url: safeFloorPlanUrl,
    image_width: hall.floorPlan ? Math.round(hall.floorPlan.width || 1000) : null,
    image_height: hall.floorPlan ? Math.round(hall.floorPlan.height || 700) : null,
    custom_instructions: hall.customInstructions ?? "",
    hall_measurement_done: Boolean(hall.workflow.hallMeasurementCompleted),
    open_hall_truss_access: hall.workflow.trussAccessMode === "open_hall",
    booths: hall.booths.map(normalizeBoothRecord),
    updated_at: hall.updatedAt || new Date().toISOString(),
  };
}

export function createHallSyncSnapshot(
  hall: HallRecord,
  fallbackEventName: string,
  fallbackEventDates: string
): string {
  return JSON.stringify({
    ...hallRecordToRow(hall, fallbackEventName, fallbackEventDates),
    updated_at: null,
  });
}

export async function fetchAllHallsFromSupabase(): Promise<{
  halls: HallRecord[];
  eventName?: string;
  eventSubtitle?: string;
}> {
  if (!supabase) {
    throw new Error("Supabase is not configured.");
  }

  const { data, error } = await supabase
    .from(HALLS_TABLE)
    .select("*")
    .order("updated_at", { ascending: true });

  if (error) {
    throw new Error(error.message || "Failed to load halls from Supabase.");
  }

  const rows = (data ?? []) as SupabaseHallRow[];
  const mapped = rows.map(rowToHallRecord);
  const firstEventName = mapped.find((m) => m.eventName)?.eventName;
  const firstEventSubtitle = mapped.find(
    (m) => typeof m.eventSubtitle === "string" && m.eventSubtitle.length > 0
  )?.eventSubtitle;

  return {
    halls: mapped.map((m) => m.hall),
    eventName: firstEventName,
    eventSubtitle: firstEventSubtitle,
  };
}

export async function upsertHallToSupabase(
  hall: HallRecord,
  eventName: string,
  eventDates: string
): Promise<SupabaseHallRow> {
  if (!supabase) {
    throw new Error("Supabase is not configured.");
  }

  const row = hallRecordToRow(hall, eventName, eventDates);
  const { data, error } = await supabase
    .from(HALLS_TABLE)
    .upsert(row, { onConflict: "id" })
    .select()
    .single();

  if (error) {
    throw new Error(error.message || "Failed to save hall to Supabase.");
  }

  return data as SupabaseHallRow;
}

export async function deleteHallFromSupabase(hallId: string): Promise<void> {
  if (!supabase) return;
  const { error } = await supabase.from(HALLS_TABLE).delete().eq("id", hallId);
  if (error) {
    throw new Error(error.message || "Failed to delete hall from Supabase.");
  }
}

export async function deleteHallsFromSupabase(hallIds: string[]): Promise<void> {
  if (!supabase || hallIds.length === 0) return;
  const { error } = await supabase.from(HALLS_TABLE).delete().in("id", hallIds);
  if (error) {
    throw new Error(error.message || "Failed to delete event halls from Supabase.");
  }
}

async function dataUrlToOptimizedJpegBlob(
  dataUrl: string,
  maxDimension = 2048,
  quality = 0.85
): Promise<{ blob: Blob; width: number; height: number }> {
  const imgEl = await loadHtmlImage(dataUrl, "Could not decode floor plan image.");
  const rendered = renderImageToJpegCanvas(imgEl, 1000, 700, maxDimension);
  if (!rendered) {
    throw new Error("Canvas context unavailable for image upload.");
  }

  const blob = await new Promise<Blob>((resolve, reject) => {
    rendered.canvas.toBlob(
      (b) => {
        if (b) resolve(b);
        else reject(new Error("Failed to encode floor plan JPEG."));
      },
      "image/jpeg",
      quality
    );
  });

  return { blob, width: rendered.width, height: rendered.height };
}

export async function uploadFloorPlanToSupabase(
  hallId: string,
  image: Pick<UploadedImage | PersistedFloorPlan, "dataUrl" | "fileName" | "width" | "height">
): Promise<PersistedFloorPlan> {
  if (!supabase) {
    throw new Error("Supabase is not configured.");
  }

  if (isRemoteHttpUrl(image.dataUrl)) {
    return {
      fileName: image.fileName,
      mimeType: "image/jpeg",
      dataUrl: image.dataUrl,
      width: image.width || 1000,
      height: image.height || 700,
    };
  }

  const { blob, width, height } = await dataUrlToOptimizedJpegBlob(image.dataUrl);
  const cleanName = sanitizeFileName(
    image.fileName.replace(/\.[^/.]+$/, "") || "floor_plan"
  );
  const filePath = `${sanitizeFileName(hallId)}/${Date.now()}_${cleanName}.jpg`;

  const { error: uploadError } = await supabase.storage
    .from(FLOOR_PLANS_BUCKET)
    .upload(filePath, blob, {
      contentType: "image/jpeg",
      upsert: true,
    });

  if (uploadError) {
    throw new Error(
      uploadError.message ||
        `Failed to upload image to '${FLOOR_PLANS_BUCKET}' bucket.`
    );
  }

  const { data: urlData } = supabase.storage
    .from(FLOOR_PLANS_BUCKET)
    .getPublicUrl(filePath);

  if (!urlData?.publicUrl) {
    throw new Error("Supabase did not return a public URL for the uploaded image.");
  }

  return {
    fileName: `${cleanName}.jpg`,
    mimeType: "image/jpeg",
    dataUrl: urlData.publicUrl,
    width: image.width || width,
    height: image.height || height,
  };
}
