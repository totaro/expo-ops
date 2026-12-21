import { handleVerifySessionRequest } from "./_lib/auth";
import { requirePostMethod, sendJson } from "./_lib/http";
import type { ApiRequest, ApiResponse } from "./_lib/http";

export default function handler(req: ApiRequest, res: ApiResponse): void {
  if (!requirePostMethod(req, res)) return;
  try {
    handleVerifySessionRequest(req, res);
  } catch {
    sendJson(res, 500, { ok: false, error: "Unexpected server error." });
  }
}
