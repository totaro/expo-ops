import { verifyAdminAccess } from "./_lib/auth.js";
import {
  formatGeminiError,
  MODELS_WITHOUT_THINKING_CONFIG,
  runBoothDetection,
  validateAnalyzeRequestBody,
} from "./_lib/floorPlan.js";
import { readJsonBody, requirePostMethod, sendJson } from "./_lib/http.js";
import type { ApiRequest, ApiResponse } from "./_lib/http.js";

// Extend execution budget on Vercel where supported (Fluid Compute / Pro).
export const maxDuration = 60;

export default async function handler(
  req: ApiRequest,
  res: ApiResponse
): Promise<void> {
  const startedAt = Date.now();
  try {
    if (!requirePostMethod(req, res)) return;

    const accessCheck = verifyAdminAccess(req);
    if (!accessCheck.ok) {
      sendJson(res, accessCheck.status, { error: accessCheck.error });
      return;
    }

    const apiKey = process.env.GEMINI_API_KEY?.trim();
    if (!apiKey) {
      sendJson(res, 500, {
        error:
          "GEMINI_API_KEY is not configured on the server. Add it in your Vercel Environment Variables.",
      });
      return;
    }

    const rawBody = await readJsonBody(req);
    if (rawBody === null) {
      sendJson(res, 400, { error: "Invalid JSON request body." });
      return;
    }

    const validated = validateAnalyzeRequestBody(rawBody);
    if (!validated.ok) {
      sendJson(res, validated.status, { error: validated.error });
      return;
    }

    const { floorPlan, referenceExample, instructions, model, thinkingLevel } =
      validated.value;

    const booths = await runBoothDetection(
      apiKey,
      model,
      thinkingLevel,
      floorPlan,
      referenceExample,
      instructions
    );

    sendJson(res, 200, {
      status: "completed",
      booths,
      model,
      reasoningDepth: MODELS_WITHOUT_THINKING_CONFIG.has(model)
        ? undefined
        : thinkingLevel.toUpperCase(),
      durationMs: Date.now() - startedAt,
    });
  } catch (error: unknown) {
    const formatted = formatGeminiError(error);
    sendJson(res, formatted.statusCode, {
      status: "failed",
      error: formatted.message,
      details: formatted.rawError || formatted.message,
      statusCode: formatted.statusCode,
      durationMs: Date.now() - startedAt,
    });
  }
}
