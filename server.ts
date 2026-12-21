import "dotenv/config";
import crypto from "crypto";
import express from "express";
import type { NextFunction, Request, Response } from "express";
import path from "path";
import { fileURLToPath } from "url";
import {
  handleVerifyPinRequest,
  handleVerifySessionRequest,
  pruneExpiredPinAttempts,
  verifyAdminAccess,
} from "./api/_lib/auth.js";
import {
  formatGeminiError,
  MODELS_WITHOUT_THINKING_CONFIG,
  runBoothDetection,
  validateAnalyzeRequestBody,
} from "./api/_lib/floorPlan.js";
import type { NormalizedBooth } from "./api/_lib/floorPlan.js";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT) || 3000;
const JOB_TTL_MS = 30 * 60 * 1000;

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

async function createServer() {
  const app = express();
  const jobs = new Map<string, AnalysisJob>();

  app.set("trust proxy", 1);

  const pruneExpiredJobs = () => {
    const now = Date.now();
    for (const [id, job] of jobs.entries()) {
      if (job.status !== "running" && now - job.createdAt > JOB_TTL_MS) {
        jobs.delete(id);
      }
    }
    pruneExpiredPinAttempts();
  };

  app.use(express.json({ limit: "30mb" }));

  app.get("/api/health", (_req: Request, res: Response) => {
    res.json({ ok: true });
  });

  app.post("/api/verify-pin", (req: Request, res: Response) => {
    pruneExpiredJobs();
    void handleVerifyPinRequest(req, res).catch(() => {
      if (!res.headersSent) {
        res.status(500).json({ ok: false, error: "Unexpected server error." });
      }
    });
  });

  app.post("/api/verify-session", (req: Request, res: Response) => {
    handleVerifySessionRequest(req, res);
  });

  app.post("/api/analyze-floor-plan", (req: Request, res: Response) => {
    res.setHeader("Cache-Control", "no-store");
    pruneExpiredJobs();

    const accessCheck = verifyAdminAccess(req);
    if (!accessCheck.ok) {
      res.status(accessCheck.status).json({ error: accessCheck.error });
      return;
    }

    const apiKey = process.env.GEMINI_API_KEY?.trim();
    if (!apiKey) {
      res.status(500).json({
        error:
          "GEMINI_API_KEY is not configured on the server. Please add it in the Settings > Secrets panel.",
      });
      return;
    }

    const validated = validateAnalyzeRequestBody(req.body);
    if (!validated.ok) {
      res.status(validated.status).json({ error: validated.error });
      return;
    }

    const { floorPlan, referenceExample, instructions, model, thinkingLevel } =
      validated.value;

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
      model,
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
        job.model = model;
        job.reasoningDepth = MODELS_WITHOUT_THINKING_CONFIG.has(model)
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
