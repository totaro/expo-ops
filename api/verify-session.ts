import { handleVerifySessionRequest } from "./_lib/auth.js";
import { requirePostMethod, sendJson } from "./_lib/http.js";
import type { ApiRequest, ApiResponse } from "./_lib/http.js";

export default function handler(req: ApiRequest, res: ApiResponse): void {
  try {
    if (!requirePostMethod(req, res)) return;
    handleVerifySessionRequest(req, res);
  } catch (error: unknown) {
    console.error("[api/verify-session] Unexpected error:", error);
    sendJson(res, 500, { ok: false, error: "Unexpected server error." });
  }
}
