import crypto from "node:crypto";
import { getClientIp, readHeader, readJsonBody, sendJson } from "./http.js";
import type { ApiRequest, ApiResponse } from "./http.js";

const PIN_RATE_LIMIT_WINDOW_MS = 60 * 1000;
const PIN_RATE_LIMIT_MAX_ATTEMPTS = 12;
const ADMIN_SESSION_TTL_MS = 12 * 60 * 60 * 1000;
const SESSION_KEY_CONTEXT = "expoops-admin-session-v1";

const pinAttempts = new Map<string, { count: number; resetAt: number }>();

export function getConfiguredAdminPin(): string | null {
  const envPin = process.env.ADMIN_PIN?.trim();
  return envPin ? envPin : null;
}

function deriveSigningKey(configuredPin: string): Buffer {
  const customSecret = process.env.SESSION_SECRET?.trim();
  if (customSecret) {
    return crypto.createHash("sha256").update(customSecret).digest();
  }
  // Derive deterministically from ADMIN_PIN so separate Vercel serverless isolates
  // verify tokens signed by /api/verify-pin without requiring an extra env var.
  return crypto
    .createHmac("sha256", configuredPin)
    .update(SESSION_KEY_CONTEXT)
    .digest();
}

export function constantTimeMatch(submitted: string, expected: string): boolean {
  const submittedHash = crypto.createHash("sha256").update(submitted).digest();
  const expectedHash = crypto.createHash("sha256").update(expected).digest();
  return crypto.timingSafeEqual(submittedHash, expectedHash);
}

export function createAdminSessionToken(configuredPin: string): string {
  const exp = Date.now() + ADMIN_SESSION_TTL_MS;
  const nonce = crypto.randomBytes(12).toString("hex");
  const payload = Buffer.from(JSON.stringify({ exp, nonce })).toString("base64url");
  const signature = crypto
    .createHmac("sha256", deriveSigningKey(configuredPin))
    .update(payload)
    .digest("base64url");
  return `${payload}.${signature}`;
}

export function verifyAdminSessionToken(
  token: string,
  configuredPin: string
): boolean {
  const parts = token.split(".");
  if (parts.length !== 2) return false;
  const [payload, signature] = parts;
  if (!payload || !signature) return false;

  const expectedSig = crypto
    .createHmac("sha256", deriveSigningKey(configuredPin))
    .update(payload)
    .digest("base64url");
  if (!constantTimeMatch(signature, expectedSig)) return false;

  try {
    const decoded = JSON.parse(
      Buffer.from(payload, "base64url").toString("utf8")
    ) as { exp?: unknown };
    return typeof decoded.exp === "number" && Date.now() < decoded.exp;
  } catch {
    return false;
  }
}

export function readBearerToken(req: ApiRequest): string {
  const authHeader = readHeader(req, "authorization");
  if (!authHeader) return "";
  const match = authHeader.match(/^Bearer\s+(.+)$/i);
  return match ? match[1].trim() : "";
}

export function readSubmittedPin(req: ApiRequest): string {
  return readHeader(req, "x-admin-pin");
}

export function pruneExpiredPinAttempts(): void {
  const now = Date.now();
  for (const [ip, record] of pinAttempts.entries()) {
    if (now > record.resetAt) {
      pinAttempts.delete(ip);
    }
  }
}

export function verifyAdminAccess(req: ApiRequest): {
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
        "ADMIN_PIN is not configured on the server. Set it in your environment variables (Settings > Secrets, Vercel, or .env).",
    };
  }

  const bearerToken = readBearerToken(req);
  if (bearerToken && verifyAdminSessionToken(bearerToken, configuredPin)) {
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

export async function handleVerifyPinRequest(
  req: ApiRequest,
  res: ApiResponse
): Promise<void> {
  pruneExpiredPinAttempts();

  const clientIp = getClientIp(req);
  const now = Date.now();
  const record = pinAttempts.get(clientIp);
  if (record && now <= record.resetAt) {
    if (record.count >= PIN_RATE_LIMIT_MAX_ATTEMPTS) {
      sendJson(res, 429, {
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

  const body = await readJsonBody(req);
  const headerPin = readSubmittedPin(req);
  if (body === null && !headerPin) {
    sendJson(res, 400, {
      ok: false,
      error: "Invalid JSON request body.",
    });
    return;
  }
  const bodyPin =
    body &&
    typeof body === "object" &&
    typeof (body as { pin?: unknown }).pin === "string"
      ? (body as { pin: string }).pin.trim()
      : "";
  const submitted = headerPin || bodyPin;
  const configuredPin = getConfiguredAdminPin();

  if (!configuredPin) {
    sendJson(res, 503, {
      ok: false,
      error:
        "ADMIN_PIN is not configured on the server. Set it in your environment variables (Settings > Secrets, Vercel, or .env).",
    });
    return;
  }

  if (!submitted || !constantTimeMatch(submitted, configuredPin)) {
    sendJson(res, 401, {
      ok: false,
      error: "Incorrect Admin PIN.",
    });
    return;
  }

  pinAttempts.delete(clientIp);
  sendJson(res, 200, {
    ok: true,
    sessionToken: createAdminSessionToken(configuredPin),
  });
}

export function handleVerifySessionRequest(
  req: ApiRequest,
  res: ApiResponse
): void {
  const accessCheck = verifyAdminAccess(req);
  if (!accessCheck.ok) {
    sendJson(res, accessCheck.status, { ok: false, error: accessCheck.error });
    return;
  }
  sendJson(res, 200, { ok: true });
}
