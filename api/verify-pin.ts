import { handleVerifyPinRequest } from "./_lib/auth.js";
import { requirePostMethod, sendJson } from "./_lib/http.js";
import type { ApiRequest, ApiResponse } from "./_lib/http.js";

export default async function handler(
  req: ApiRequest,
  res: ApiResponse
): Promise<void> {
  try {
    if (!requirePostMethod(req, res)) return;
    await handleVerifyPinRequest(req, res);
  } catch (error: unknown) {
    console.error("[api/verify-pin] Unexpected error:", error);
    sendJson(res, 500, { ok: false, error: "Unexpected server error." });
  }
}
