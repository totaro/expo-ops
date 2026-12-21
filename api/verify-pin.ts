import { handleVerifyPinRequest } from "./_lib/auth";
import { requirePostMethod, sendJson } from "./_lib/http";
import type { ApiRequest, ApiResponse } from "./_lib/http";

export default async function handler(
  req: ApiRequest,
  res: ApiResponse
): Promise<void> {
  if (!requirePostMethod(req, res)) return;
  try {
    await handleVerifyPinRequest(req, res);
  } catch {
    sendJson(res, 500, { ok: false, error: "Unexpected server error." });
  }
}
