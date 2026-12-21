import type { IncomingMessage, ServerResponse } from "http";

export interface ApiRequest extends IncomingMessage {
  body?: unknown;
  ip?: string;
}

export type ApiResponse = ServerResponse;

export function sendJson(res: ApiResponse, statusCode: number, data: unknown): void {
  res.setHeader("Cache-Control", "no-store");
  res.statusCode = statusCode;
  res.setHeader("Content-Type", "application/json; charset=utf-8");
  res.end(JSON.stringify(data));
}

export function readHeader(req: ApiRequest, name: string): string {
  const lower = name.toLowerCase();
  const value = req.headers[lower];
  if (typeof value === "string") return value.trim();
  if (Array.isArray(value) && typeof value[0] === "string") return value[0].trim();
  return "";
}

export function getClientIp(req: ApiRequest): string {
  const forwarded = readHeader(req, "x-forwarded-for");
  if (forwarded) {
    const first = forwarded.split(",")[0]?.trim();
    if (first) return first;
  }
  const realIp = readHeader(req, "x-real-ip");
  if (realIp) return realIp;
  return req.ip || req.socket?.remoteAddress || "unknown";
}

export async function readJsonBody(req: ApiRequest): Promise<unknown> {
  if (req.body !== undefined) {
    if (typeof req.body === "string") {
      try {
        return JSON.parse(req.body);
      } catch {
        return null;
      }
    }
    if (Buffer.isBuffer(req.body)) {
      try {
        return JSON.parse(req.body.toString("utf8"));
      } catch {
        return null;
      }
    }
    return req.body;
  }

  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    req.on("data", (chunk: Buffer | string) => {
      chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
    });
    req.on("end", () => {
      if (chunks.length === 0) {
        resolve({});
        return;
      }
      try {
        resolve(JSON.parse(Buffer.concat(chunks).toString("utf8")));
      } catch {
        resolve(null);
      }
    });
    req.on("error", reject);
  });
}

export function requirePostMethod(req: ApiRequest, res: ApiResponse): boolean {
  if (req.method === "POST") return true;
  res.setHeader("Allow", "POST");
  sendJson(res, 405, { ok: false, error: "Method Not Allowed. Use POST." });
  return false;
}
