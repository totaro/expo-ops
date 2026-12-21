import "dotenv/config";
import crypto from "crypto";
import express from "express";
import type { NextFunction, Request, Response } from "express";
import path from "path";
import { fileURLToPath } from "url";
import { GoogleGenAI } from "@google/genai";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT) || 3000;
const ALLOWED_MIME_TYPES = new Set(["image/png", "image/jpeg", "image/webp"]);
const ALLOWED_MODELS = new Set([
  "gemini-4-hydrogen",
  "gemini-3.8-flash",
  "gemini-3.5-flash-lite",
]);
const ALLOWED_THINKING_LEVELS = new Set(["low", "medium", "high"]);
const MODELS_WITHOUT_THINKING_CONFIG = new Set([
  "gemini-3.8-flash",
  "gemini-3.5-flash-lite",
]);
const JOB_TTL_MS = 30 * 60 * 1000;
const RETRY_DELAYS_MS = [5000, 10000];

interface ImagePayload {
  mimeType: string;
  data: string;
}

interface AnalyzeRequestBody {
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

interface NormalizedBooth {
  booth_number: string;
  box_2d: [number, number, number, number];
}

interface AnalysisJob {
  id: string;
  status: "running" | "completed" | "failed";
  statusText: string;
  createdAt: number;
  booths?: NormalizedBooth[];
  model?: string;
  reasoningDepth?: string;
  durationMs?: number;
  error?: string;
  rawError?: string;
  statusCode?: number;
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function getErrorStatus(error: unknown): number | undefined {
  const errObj = error as { status?: unknown; code?: unknown };
  const status = typeof errObj?.status === "number" ? errObj.status : Number(errObj?.status);
  if (Number.isFinite(status) && status > 0) return status;
  const code = typeof errObj?.code === "number" ? errObj.code : Number(errObj?.code);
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
    : raw && typeof raw === "object" && Array.isArray((raw as { booths?: unknown }).booths)
      ? (raw as { booths: unknown[] }).booths
      : [];

  const sanitized: NormalizedBooth[] = [];

  for (const item of list) {
    if (!item || typeof item !== "object") continue;
    const candidate = item as RawBooth;
    const boothNumber = String(candidate.booth_number ?? "").trim();
    if (!boothNumber || !Array.isArray(candidate.box_2d) || candidate.box_2d.length < 4) {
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

async function runBoothDetection(
  apiKey: string,
  model: string,
  thinkingLevel: "low" | "medium" | "high",
  floorPlan: ImagePayload,
  referenceExample: ImagePayload | null | undefined,
  instructions: string,
  onStatusUpdate: (statusText: string) => void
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
        throw Object.assign(new Error("Gemini analysis interaction failed (503)."), {
          status: 503,
        });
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

function formatGeminiError(error: unknown): {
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

const PIN_RATE_LIMIT_WINDOW_MS = 60 * 1000;
const PIN_RATE_LIMIT_MAX_ATTEMPTS = 12;
const ADMIN_SESSION_TTL_MS = 12 * 60 * 60 * 1000;
const SESSION_SIGNING_KEY = crypto.randomBytes(32);

function getConfiguredAdminPin(): string | null {
  const envPin = process.env.ADMIN_PIN?.trim();
  return envPin ? envPin : null;
}

function constantTimeMatch(submitted: string, expected: string): boolean {
  const submittedHash = crypto.createHash("sha256").update(submitted).digest();
  const expectedHash = crypto.createHash("sha256").update(expected).digest();
  return crypto.timingSafeEqual(submittedHash, expectedHash);
}

function createAdminSessionToken(): string {
  const exp = Date.now() + ADMIN_SESSION_TTL_MS;
  const nonce = crypto.randomBytes(12).toString("hex");
  const payload = Buffer.from(JSON.stringify({ exp, nonce })).toString("base64url");
  const signature = crypto
    .createHmac("sha256", SESSION_SIGNING_KEY)
    .update(payload)
    .digest("base64url");
  return `${payload}.${signature}`;
}

function verifyAdminSessionToken(token: string): boolean {
  const parts = token.split(".");
  if (parts.length !== 2) return false;
  const [payload, signature] = parts;
  if (!payload || !signature) return false;

  const expectedSig = crypto
    .createHmac("sha256", SESSION_SIGNING_KEY)
    .update(payload)
    .digest("base64url");
  if (!constantTimeMatch(signature, expectedSig)) return false;

  try {
    const decoded = JSON.parse(Buffer.from(payload, "base64url").toString("utf8")) as {
      exp?: unknown;
    };
    return typeof decoded.exp === "number" && Date.now() < decoded.exp;
  } catch {
    return false;
  }
}

function readBearerToken(req: Request): string {
  const authHeader = req.headers.authorization;
  if (typeof authHeader !== "string") return "";
  const match = authHeader.match(/^Bearer\s+(.+)$/i);
  return match ? match[1].trim() : "";
}

function readSubmittedPin(req: Request): string {
  const headerVal = req.headers["x-admin-pin"];
  if (typeof headerVal === "string") return headerVal.trim();
  if (Array.isArray(headerVal) && typeof headerVal[0] === "string") {
    return headerVal[0].trim();
  }
  return "";
}

function verifyAdminAccess(req: Request): {
  ok: boolean;
  status: number;
  error?: string;
} {
  const configuredPin = getConfiguredAdminPin();
  if (!configuredPin) {
    return {
      ok: false,
      status: 503,
      error:
        "ADMIN_PIN is not configured on the server. Set it in your environment variables (Settings > Secrets or .env).",
    };
  }

  const bearerToken = readBearerToken(req);
  if (bearerToken && verifyAdminSessionToken(bearerToken)) {
    return { ok: true, status: 200 };
  }

  const submittedPin = readSubmittedPin(req);
  if (submittedPin && constantTimeMatch(submittedPin, configuredPin)) {
    return { ok: true, status: 200 };
  }

  return {
    ok: false,
    status: 401,
    error: "Unauthorized. A valid Admin session or PIN is required.",
  };
}

async function createServer() {
  const app = express();
  const jobs = new Map<string, AnalysisJob>();
  const pinAttempts = new Map<string, { count: number; resetAt: number }>();

  app.set("trust proxy", 1);

  const pruneExpiredJobs = () => {
    const now = Date.now();
    for (const [id, job] of jobs.entries()) {
      if (job.status !== "running" && now - job.createdAt > JOB_TTL_MS) {
        jobs.delete(id);
      }
    }
    for (const [ip, record] of pinAttempts.entries()) {
      if (now > record.resetAt) {
        pinAttempts.delete(ip);
      }
    }
  };

  app.use(express.json({ limit: "30mb" }));

  app.get("/api/health", (_req: Request, res: Response) => {
    res.json({ ok: true });
  });

  app.post("/api/verify-pin", (req: Request, res: Response) => {
    res.setHeader("Cache-Control", "no-store");
    pruneExpiredJobs();

    const clientIp = req.ip || req.socket.remoteAddress || "unknown";
    const now = Date.now();
    const record = pinAttempts.get(clientIp);
    if (record && now <= record.resetAt) {
      if (record.count >= PIN_RATE_LIMIT_MAX_ATTEMPTS) {
        res.status(429).json({
          ok: false,
          error: "Too many PIN attempts. Please wait a minute and try again.",
        });
        return;
      }
      record.count += 1;
    } else {
      pinAttempts.set(clientIp, {
        count: 1,
        resetAt: now + PIN_RATE_LIMIT_WINDOW_MS,
      });
    }

    const bodyPin =
      req.body && typeof req.body === "object" && typeof req.body.pin === "string"
        ? req.body.pin.trim()
        : "";
    const submitted = readSubmittedPin(req) || bodyPin;
    const configuredPin = getConfiguredAdminPin();

    if (!configuredPin) {
      res.status(503).json({
        ok: false,
        error:
          "ADMIN_PIN is not configured on the server. Set it in your environment variables (Settings > Secrets or .env).",
      });
      return;
    }

    if (!submitted || !constantTimeMatch(submitted, configuredPin)) {
      res.status(401).json({
        ok: false,
        error: "Incorrect Admin PIN.",
      });
      return;
    }

    pinAttempts.delete(clientIp);
    res.json({
      ok: true,
      sessionToken: createAdminSessionToken(),
    });
  });

  app.post("/api/verify-session", (req: Request, res: Response) => {
    res.setHeader("Cache-Control", "no-store");
    const accessCheck = verifyAdminAccess(req);
    if (!accessCheck.ok) {
      res.status(accessCheck.status).json({ ok: false, error: accessCheck.error });
      return;
    }
    res.json({ ok: true });
  });

  app.post("/api/analyze-floor-plan", (req: Request, res: Response) => {
    res.setHeader("Cache-Control", "no-store");
    pruneExpiredJobs();

    const accessCheck = verifyAdminAccess(req);
    if (!accessCheck.ok) {
      res.status(accessCheck.status).json({ error: accessCheck.error });
      return;
    }

    const apiKey = process.env.GEMINI_API_KEY;
    if (!apiKey) {
      res.status(500).json({
        error:
          "GEMINI_API_KEY is not configured on the server. Please add it in the Settings > Secrets panel.",
      });
      return;
    }

    const body = (req.body ?? {}) as AnalyzeRequestBody;
    const floorPlan = body.floorPlan;
    const referenceExample = body.referenceExample;
    const instructions = typeof body.instructions === "string" ? body.instructions.trim() : "";

    const requestedModel =
      typeof body.model === "string" && body.model.trim()
        ? body.model.trim()
        : "gemini-3.8-flash";
    if (!ALLOWED_MODELS.has(requestedModel)) {
      res.status(400).json({
        error: `Unsupported model "${requestedModel}". Choose gemini-4-hydrogen, gemini-3.8-flash, or gemini-3.5-flash-lite.`,
      });
      return;
    }

    const requestedThinking =
      typeof body.thinkingLevel === "string" && body.thinkingLevel.trim()
        ? body.thinkingLevel.trim().toLowerCase()
        : "medium";
    if (!ALLOWED_THINKING_LEVELS.has(requestedThinking)) {
      res.status(400).json({
        error: `Unsupported reasoning depth "${body.thinkingLevel}". Choose LOW, MEDIUM, or HIGH.`,
      });
      return;
    }

    const thinkingLevel = requestedThinking as "low" | "medium" | "high";

    if (!floorPlan || typeof floorPlan.data !== "string" || !floorPlan.data.trim()) {
      res.status(400).json({ error: "A Main Floor Plan image is required." });
      return;
    }

    if (!ALLOWED_MIME_TYPES.has(floorPlan.mimeType)) {
      res.status(400).json({
        error: "Unsupported Main Floor Plan image format. Use PNG, JPG, or WEBP.",
      });
      return;
    }

    if (referenceExample) {
      if (
        typeof referenceExample.data !== "string" ||
        !referenceExample.data.trim() ||
        !ALLOWED_MIME_TYPES.has(referenceExample.mimeType)
      ) {
        res.status(400).json({
          error: "Unsupported Reference Example image format. Use PNG, JPG, or WEBP.",
        });
        return;
      }
    }

    const jobId = crypto.randomUUID();
    const job: AnalysisJob = {
      id: jobId,
      status: "running",
      statusText: "Detecting exhibition booths...",
      createdAt: Date.now(),
    };
    jobs.set(jobId, job);

    void runBoothDetection(
      apiKey,
      requestedModel,
      thinkingLevel,
      floorPlan,
      referenceExample,
      instructions,
      (statusText) => {
        job.statusText = statusText;
      }
    )
      .then((booths) => {
        job.status = "completed";
        job.statusText = "Completed";
        job.booths = booths;
        job.model = requestedModel;
        job.reasoningDepth = MODELS_WITHOUT_THINKING_CONFIG.has(requestedModel)
          ? undefined
          : thinkingLevel.toUpperCase();
        job.durationMs = Date.now() - job.createdAt;
      })
      .catch((error: unknown) => {
        const formatted = formatGeminiError(error);
        job.status = "failed";
        job.statusText = "Failed";
        job.error = formatted.message;
        job.rawError = formatted.rawError;
        job.statusCode = formatted.statusCode;
        job.durationMs = Date.now() - job.createdAt;
      });

    res.status(202).json({
      jobId,
      status: "running",
      statusText: job.statusText,
    });
  });

  app.get("/api/analyze-jobs/:jobId", (req: Request, res: Response) => {
    res.setHeader("Cache-Control", "no-store");

    const accessCheck = verifyAdminAccess(req);
    if (!accessCheck.ok) {
      res.status(accessCheck.status).json({ error: accessCheck.error });
      return;
    }

    const rawId = req.params.jobId;
    const jobId = Array.isArray(rawId) ? rawId[0] : rawId;
    const job = jobs.get(jobId);

    if (!job) {
      res.status(404).json({
        error: "Analysis job not found or expired. Please run the analysis again.",
      });
      return;
    }

    if (job.status === "running") {
      res.json({
        jobId: job.id,
        status: "running",
        statusText: job.statusText,
        elapsedMs: Date.now() - job.createdAt,
      });
      return;
    }

    if (job.status === "failed") {
      res.json({
        jobId: job.id,
        status: "failed",
        error: job.error || "Analysis failed.",
        details: job.rawError || job.error || "Analysis failed.",
        statusCode: job.statusCode || 500,
        durationMs: job.durationMs ?? Date.now() - job.createdAt,
      });
      return;
    }

    res.json({
      jobId: job.id,
      status: "completed",
      booths: job.booths ?? [],
      model: job.model ?? "gemini-4-hydrogen",
      reasoningDepth: job.reasoningDepth,
      durationMs: job.durationMs ?? Date.now() - job.createdAt,
    });
  });

  app.use("/api", (err: unknown, _req: Request, res: Response, _next: NextFunction) => {
    const errObj = err as { status?: number; type?: string; message?: string };
    const status = typeof errObj?.status === "number" ? errObj.status : 500;
    const message =
      errObj?.type === "entity.too.large"
        ? "Uploaded images exceed the maximum request size. Try a smaller or compressed image."
        : status >= 400 && status < 500 && typeof errObj?.message === "string"
          ? errObj.message
          : "Unexpected server error.";
    res.status(status).json({ error: message });
  });

  if (process.env.NODE_ENV !== "production") {
    const { createServer: createViteServer } = await import("vite");
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: "spa",
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, "dist");
    app.use(express.static(distDir));
    app.get("*", (_req: Request, res: Response) => {
      res.sendFile(path.join(distDir, "index.html"));
    });
  }

  app.listen(PORT, "0.0.0.0", () => {
    console.log(`Server listening on http://0.0.0.0:${PORT}`);
  });
}

createServer().catch((err) => {
  console.error("Failed to start server:", err);
  process.exit(1);
});
