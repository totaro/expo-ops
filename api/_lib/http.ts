import type { IncomingMessage, ServerResponse } from "node:http";

export interface ApiRequest extends IncomingMessage {
  body?: unknown;
  ip?: string;
}

export type ApiResponse = ServerResponse;

export function sendJson(res: ApiResponse, statusCode: number, data: unknown): void {
  if (res.writableEnded || res.headersSent) return;
  res.setHeader("Cache-Control", "no-store");
  res.statusCode = statusCode;
  res.setHeader("Content-Type", "application/json; charset=utf-8");
  res.end(JSON.stringify(data));
}

export function readHeader(req: ApiRequest, name: string): string {
  const lower = name.toLowerCase();
  const value = req.headers?.[lower];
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
  if (req.body !== undefined && req.body !== null) {
    if (typeof req.body === "string") {
      const trimmed = req.body.trim();
      if (!trimmed) return {};
      try {
        return JSON.parse(trimmed);
      } catch {
        return null;
      }
    }
    if (Buffer.isBuffer(req.body)) {
      const text = req.body.toString("utf8").trim();
      if (!text) return {};
      try {
        return JSON.parse(text);
      } catch {
        return null;
      }
    }
    if (typeof req.body === "object") {
      return req.body;
    }
    return null;
  }

  if (req.readableEnded) {
    return {};
  }

  return new Promise((resolve) => {
    const chunks: Buffer[] = [];
    let settled = false;
    const finish = (value: unknown) => {
      if (settled) return;
      settled = true;
      resolve(value);
    };

    req.on("data", (chunk: Buffer | string) => {
      chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
    });
    req.on("end", () => {
      if (chunks.length === 0) {
        finish({});
        return;
      }
      const text = Buffer.concat(chunks).toString("utf8").trim();
      if (!text) {
        finish({});
        return;
      }
      try {
        finish(JSON.parse(text));
      } catch {
        finish(null);
      }
    });
    req.on("error", () => {
      finish(null);
    });
  });
}

export function requirePostMethod(req: ApiRequest, res: ApiResponse): boolean {
  if (req.method === "POST") return true;
  res.setHeader("Allow", "POST");
  sendJson(res, 405, { ok: false, error: "Method Not Allowed. Use POST." });
  return false;
}
