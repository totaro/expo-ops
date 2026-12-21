import { GoogleGenAI } from "@google/genai";

export const ALLOWED_MIME_TYPES = new Set([
  "image/png",
  "image/jpeg",
  "image/webp",
]);

export const ALLOWED_MODELS = new Set([
  "gemini-4-hydrogen",
  "gemini-3.8-flash",
  "gemini-3.5-flash-lite",
]);

export const ALLOWED_THINKING_LEVELS = new Set(["low", "medium", "high"]);

export const MODELS_WITHOUT_THINKING_CONFIG = new Set([
  "gemini-3.8-flash",
  "gemini-3.5-flash-lite",
]);

const RETRY_DELAYS_MS = [5000, 10000];

export interface ImagePayload {
  mimeType: string;
  data: string;
}

export interface AnalyzeRequestBody {
  floorPlan?: ImagePayload;
  referenceExample?: ImagePayload | null;
  instructions?: string;
  model?: string;
  thinkingLevel?: string;
}

interface RawBooth {
  booth_number?: unknown;
  box_2d?: unknown;
}

export interface NormalizedBooth {
  booth_number: string;
  box_2d: [number, number, number, number];
}

export interface ValidatedAnalyzeInput {
  floorPlan: ImagePayload;
  referenceExample: ImagePayload | null | undefined;
  instructions: string;
  model: string;
  thinkingLevel: "low" | "medium" | "high";
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function getErrorStatus(error: unknown): number | undefined {
  const errObj = error as { status?: unknown; code?: unknown };
  const status =
    typeof errObj?.status === "number" ? errObj.status : Number(errObj?.status);
  if (Number.isFinite(status) && status > 0) return status;
  const code =
    typeof errObj?.code === "number" ? errObj.code : Number(errObj?.code);
  if (Number.isFinite(code) && code > 0) return code;
  return undefined;
}

function extractRawErrorMessage(error: unknown): string {
  if (error instanceof Error) {
    return error.message || "Unknown error.";
  }
  const errObj = error as { message?: unknown };
  if (typeof errObj?.message === "string" && errObj.message.trim()) {
    return errObj.message;
  }
  try {
    return JSON.stringify(error);
  } catch {
    return String(error);
  }
}

function is429Error(error: unknown): boolean {
  const status = getErrorStatus(error);
  if (status === 429) return true;
  const msg = extractRawErrorMessage(error).toLowerCase();
  return (
    msg.includes("429") ||
    msg.includes("resource_exhausted") ||
    msg.includes("rate limit") ||
    msg.includes("quota")
  );
}

function is503Error(error: unknown): boolean {
  if (is429Error(error)) return false;
  const status = getErrorStatus(error);
  if (status === 503) return true;
  const msg = extractRawErrorMessage(error).toLowerCase();
  return (
    msg.includes("503") ||
    msg.includes("unavailable") ||
    msg.includes("high demand") ||
    msg.includes("overloaded")
  );
}

async function withRetry<T>(
  operation: () => Promise<T>,
  onRetry: (attempt: number, maxRetries: number, delayMs: number) => void
): Promise<T> {
  const maxRetries = RETRY_DELAYS_MS.length;

  for (let attempt = 0; attempt <= maxRetries; attempt++) {
    try {
      return await operation();
    } catch (error: unknown) {
      // Never retry 429 errors — fail fast to preserve per-minute quota
      if (is429Error(error)) {
        throw error;
      }

      if (attempt < maxRetries && is503Error(error)) {
        const delayMs = RETRY_DELAYS_MS[attempt];
        onRetry(attempt + 1, maxRetries, delayMs);
        await sleep(delayMs);
        continue;
      }
      throw error;
    }
  }

  throw new Error("Retry limit exceeded.");
}

function clampCoord(value: unknown): number {
  const num = typeof value === "number" ? value : Number(value);
  if (!Number.isFinite(num)) return 0;
  return Math.max(0, Math.min(1000, Math.round(num)));
}

function sanitizeBooths(raw: unknown): NormalizedBooth[] {
  const list = Array.isArray(raw)
    ? raw
    : raw &&
        typeof raw === "object" &&
        Array.isArray((raw as { booths?: unknown }).booths)
      ? (raw as { booths: unknown[] }).booths
      : [];

  const sanitized: NormalizedBooth[] = [];

  for (const item of list) {
    if (!item || typeof item !== "object") continue;
    const candidate = item as RawBooth;
    const boothNumber = String(candidate.booth_number ?? "").trim();
    if (
      !boothNumber ||
      !Array.isArray(candidate.box_2d) ||
      candidate.box_2d.length < 4
    ) {
      continue;
    }

    let ymin = clampCoord(candidate.box_2d[0]);
    let xmin = clampCoord(candidate.box_2d[1]);
    let ymax = clampCoord(candidate.box_2d[2]);
    let xmax = clampCoord(candidate.box_2d[3]);

    if (ymin > ymax) [ymin, ymax] = [ymax, ymin];
    if (xmin > xmax) [xmin, xmax] = [xmax, xmin];
    if (ymax - ymin < 2 || xmax - xmin < 2) continue;

    sanitized.push({
      booth_number: boothNumber,
      box_2d: [ymin, xmin, ymax, xmax],
    });
  }

  return sanitized;
}

const SYSTEM_INSTRUCTION = `You are a precision architectural CAD and exhibition hall floor plan spatial parser.

CRITICAL: This floor plan contains 100+ individual small exhibition booths. You MUST detect EVERY single individual small booth separately. NEVER draw large bounding boxes covering whole sections, aisles, or multiple booths. Each bounding box must tightly wrap ONLY ONE individual booth perimeter (the smallest enclosed red/magenta border containing one booth ID).

CRITICAL GEOMETRY RULE: Do NOT return a small bounding box around just the booth number text! Each box_2d MUST encompass the ENTIRE physical booth floor area from edge to edge, tightly following the outer dark-red/magenta perimeter lines of that booth (including the full grey 1x1m grid area inside it). A booth box is always significantly larger than the text label inside it.

Core Rules:
1. One Box = One Full Physical Booth Perimeter: Every single entry in your JSON array must represent exactly ONE individual booth with ONE booth_number. NEVER return a box that wraps only the letters/digits of the booth label (e.g., "A440"), and NEVER return a box spanning multiple adjacent booths or an entire section/island.
2. Reference Example for Scale & Style: Look at the Reference Example image to see the true size of a full booth perimeter relative to its booth number text. Apply that same full-perimeter bounding box scale to every booth on the main floor plan. Use it ONLY as a visual guide for a single booth's border, interior grid area, and ID format—do NOT restrict detection to only the booth numbers visible in the example.
3. Strict Exclusion of Noise: Ignore dimension labels (e.g., "6x4", "3x3", "10'x10'"), area measurements, aisle labels (e.g., "Aisle A", "Hall 2"), electrical/water symbols, structural pillars, exits, registration desks, legends, and title blocks.
4. Spatial Coordinates: Return box_2d as [ymin, xmin, ymax, xmax] integer coordinates normalized to 0-1000 across the Main Floor Plan image (top-left [0, 0], bottom-right [1000, 1000]). Align each edge flush with the outer dark-red/magenta perimeter lines of that booth.
5. Exhaustive Scan: Scan the entire floor plan systematically row by row, column by column, and block by block—left to right, top to bottom—so every individual booth is captured at full perimeter scale without merging or skipping.`;

export function validateAnalyzeRequestBody(
  rawBody: unknown
):
  | { ok: true; value: ValidatedAnalyzeInput }
  | { ok: false; status: number; error: string } {
  const body =
    rawBody && typeof rawBody === "object"
      ? (rawBody as AnalyzeRequestBody)
      : {};
  const floorPlan = body.floorPlan;
  const referenceExample = body.referenceExample;
  const instructions =
    typeof body.instructions === "string" ? body.instructions.trim() : "";

  const requestedModel =
    typeof body.model === "string" && body.model.trim()
      ? body.model.trim()
      : "gemini-3.8-flash";
  if (!ALLOWED_MODELS.has(requestedModel)) {
    return {
      ok: false,
      status: 400,
      error: `Unsupported model "${requestedModel}". Choose gemini-4-hydrogen, gemini-3.8-flash, or gemini-3.5-flash-lite.`,
    };
  }

  const requestedThinking =
    typeof body.thinkingLevel === "string" && body.thinkingLevel.trim()
      ? body.thinkingLevel.trim().toLowerCase()
      : "medium";
  if (!ALLOWED_THINKING_LEVELS.has(requestedThinking)) {
    return {
      ok: false,
      status: 400,
      error: `Unsupported reasoning depth "${body.thinkingLevel}". Choose LOW, MEDIUM, or HIGH.`,
    };
  }

  if (
    !floorPlan ||
    typeof floorPlan.data !== "string" ||
    !floorPlan.data.trim()
  ) {
    return {
      ok: false,
      status: 400,
      error: "A Main Floor Plan image is required.",
    };
  }

  if (!ALLOWED_MIME_TYPES.has(floorPlan.mimeType)) {
    return {
      ok: false,
      status: 400,
      error:
        "Unsupported Main Floor Plan image format. Use PNG, JPG, or WEBP.",
    };
  }

  if (referenceExample) {
    if (
      typeof referenceExample.data !== "string" ||
      !referenceExample.data.trim() ||
      !ALLOWED_MIME_TYPES.has(referenceExample.mimeType)
    ) {
      return {
        ok: false,
        status: 400,
        error:
          "Unsupported Reference Example image format. Use PNG, JPG, or WEBP.",
      };
    }
  }

  return {
    ok: true,
    value: {
      floorPlan,
      referenceExample,
      instructions,
      model: requestedModel,
      thinkingLevel: requestedThinking as "low" | "medium" | "high",
    },
  };
}

export async function runBoothDetection(
  apiKey: string,
  model: string,
  thinkingLevel: "low" | "medium" | "high",
  floorPlan: ImagePayload,
  referenceExample: ImagePayload | null | undefined,
  instructions: string,
  onStatusUpdate: (statusText: string) => void = () => {}
): Promise<NormalizedBooth[]> {
  const ai = new GoogleGenAI({
    apiKey,
    httpOptions: { headers: { "User-Agent": "aistudio-build" } },
  });

  const inputParts: Array<
    | { type: "text"; text: string }
    | { type: "image"; mime_type: string; data: string }
  > = [];

  if (referenceExample?.data) {
    inputParts.push({
      type: "text",
      text: "IMAGE 1 — REFERENCE EXAMPLE (Scale & Style Guide): Look closely at this image to see the true size of a FULL booth perimeter (outer dark-red/magenta lines including interior grey 1x1m grid area) relative to its booth number text. Apply that exact full-perimeter scale to every booth on the main floor plan—do NOT restrict detection to only the booth numbers visible in this example.",
    });
    inputParts.push({
      type: "image",
      mime_type: referenceExample.mimeType,
      data: referenceExample.data,
    });
    inputParts.push({
      type: "text",
      text: "IMAGE 2 — MAIN FLOOR PLAN (Target Image): CRITICAL — This floor plan contains 100+ individual booths. Detect EVERY single booth separately, wrapping each box_2d around the ENTIRE physical booth floor area edge-to-edge (NOT just around the booth number text, and NEVER grouping multiple booths into one box).",
    });
  } else {
    inputParts.push({
      type: "text",
      text: "MAIN FLOOR PLAN (Target Image): CRITICAL — This floor plan contains 100+ individual booths. Detect EVERY single booth separately, wrapping each box_2d around the ENTIRE physical booth floor area edge-to-edge (NOT just around the booth number text, and NEVER grouping multiple booths into one box).",
    });
  }

  inputParts.push({
    type: "image",
    mime_type: floorPlan.mimeType,
    data: floorPlan.data,
  });

  const promptInstructions = instructions
    ? `HIGH-PRIORITY USER LEGEND & INSTRUCTIONS (FOLLOW STRICTLY):\n"""\n${instructions}\n"""\n\nFINAL REMINDER: Do NOT return tight boxes around just the booth number text! Each box_2d [ymin, xmin, ymax, xmax] MUST cover the ENTIRE physical booth perimeter from outer border edge to outer border edge (including the interior grey 1x1m grid area), with one object per individual booth.`
    : "FINAL REMINDER: Do NOT return tight boxes around just the booth number text! Each box_2d [ymin, xmin, ymax, xmax] MUST cover the ENTIRE physical booth perimeter from outer border edge to outer border edge (including the interior grey 1x1m grid area), with one object per individual booth.";

  inputParts.push({
    type: "text",
    text: promptInstructions,
  });

  const shouldIncludeThinkingConfig = !MODELS_WITHOUT_THINKING_CONFIG.has(model);

  const interaction = await withRetry(
    async () => {
      const result = await ai.interactions.create({
        model,
        system_instruction: SYSTEM_INSTRUCTION,
        input: inputParts,
        ...(shouldIncludeThinkingConfig
          ? {
              generation_config: {
                thinking_level: thinkingLevel,
              },
            }
          : {}),
        response_format: {
          type: "text",
          mime_type: "application/json",
          schema: {
            type: "array",
            description:
              "Complete list of EVERY individual small exhibition booth across the entire floor plan (never grouped sections).",
            items: {
              type: "object",
              properties: {
                booth_number: {
                  type: "string",
                  description:
                    "The exact booth identifier/number for ONE single booth (e.g., 'C104', 'A12', '101').",
                },
                box_2d: {
                  type: "array",
                  description:
                    "CRITICAL GEOMETRY RULE: Do NOT return a small bounding box around just the booth number text! Each box_2d [ymin, xmin, ymax, xmax] (normalized 0-1000) MUST encompass the ENTIRE physical booth floor area from edge to edge, tightly following the outer dark-red/magenta perimeter lines of that booth (including the full grey 1x1m grid area inside it). A booth box is always significantly larger than the text label inside it.",
                  items: {
                    type: "integer",
                  },
                },
              },
              required: ["booth_number", "box_2d"],
            },
          },
        },
        store: false,
      });

      if (result.status === "failed") {
        throw Object.assign(
          new Error("Gemini analysis interaction failed (503)."),
          { status: 503 }
        );
      }

      return result;
    },
    (attempt, maxRetries) => {
      onStatusUpdate(`Server busy, retrying (${attempt}/${maxRetries})...`);
    }
  );

  onStatusUpdate("Parsing detected booths...");

  const rawText = interaction.output_text?.trim() || "[]";
  let parsed: unknown;
  try {
    parsed = JSON.parse(rawText);
  } catch {
    const cleaned = rawText
      .replace(/^```json\s*/i, "")
      .replace(/^```\s*/i, "")
      .replace(/```$/i, "")
      .trim();
    try {
      parsed = JSON.parse(cleaned);
    } catch {
      throw new Error(
        "The model returned malformed JSON output instead of booth coordinates. Please retry the analysis."
      );
    }
  }

  return sanitizeBooths(parsed);
}

export function formatGeminiError(error: unknown): {
  statusCode: number;
  message: string;
  rawError: string;
} {
  const statusCode = getErrorStatus(error) ?? 500;
  const rawMessage = extractRawErrorMessage(error);

  console.error("[Gemini API Error]", { statusCode, rawMessage });

  if (is429Error(error)) {
    return {
      statusCode: 429,
      message:
        "Free Tier per-minute rate limit reached. Please wait 60 seconds before trying again.",
      rawError: rawMessage,
    };
  }

  if (statusCode === 400 || statusCode === 403) {
    return {
      statusCode,
      message: `${rawMessage} Please verify your GEMINI_API_KEY in Settings > Secrets.`,
      rawError: rawMessage,
    };
  }

  if (is503Error(error)) {
    return {
      statusCode: 503,
      message:
        "The selected Gemini model is currently experiencing high demand (503) after 2 retries. Tip: Try switching the AI Model to gemini-3.8-flash or gemini-3.5-flash-lite, or lowering Reasoning Depth to LOW.",
      rawError: rawMessage,
    };
  }

  return {
    statusCode,
    message: rawMessage || "Failed to analyze the floor plan with Gemini.",
    rawError: rawMessage,
  };
}
