import "server-only";
import { createHash, createHmac, timingSafeEqual } from "node:crypto";

export const ADMIN_COOKIE_NAME = "cita_admin_session";
export const ADMIN_SESSION_MAX_AGE_SECONDS = 60 * 60 * 24 * 7;

const MIN_PASSWORD_LENGTH = 8;

function getConfiguredPassword(): string | null {
  const raw = process.env.ADMIN_PASSWORD?.trim();
  if (!raw || raw.length < MIN_PASSWORD_LENGTH) {
    return null;
  }
  return raw;
}

function sha256(value: string): Buffer {
  return createHash("sha256").update(value, "utf8").digest();
}

function deriveSigningKey(password: string): Buffer {
  return createHmac("sha256", "cita-admin-session-key-v1")
    .update(password, "utf8")
    .digest();
}

function signExpiresAt(expiresAt: number, password: string): string {
  return createHmac("sha256", deriveSigningKey(password))
    .update(`v1:${expiresAt}`, "utf8")
    .digest("hex");
}

function readCookieFromHeader(
  cookieHeader: string | null,
  name: string,
): string | undefined {
  if (!cookieHeader) return undefined;
  const prefix = `${name}=`;
  for (const part of cookieHeader.split(";")) {
    const trimmed = part.trim();
    if (!trimmed.startsWith(prefix)) continue;
    const raw = trimmed.slice(prefix.length);
    try {
      return decodeURIComponent(raw);
    } catch {
      return raw;
    }
  }
  return undefined;
}

function readBearerTokenFromHeader(
  authorizationHeader: string | null,
): string | undefined {
  if (!authorizationHeader) return undefined;
  const match = authorizationHeader.match(/^Bearer\s+(.+)$/i);
  const token = match?.[1]?.trim();
  return token ? token : undefined;
}

export function isAdminConfigured(): boolean {
  return getConfiguredPassword() !== null;
}

export function verifyAdminPassword(candidate: string): boolean {
  const configured = getConfiguredPassword();
  if (!configured) return false;
  return timingSafeEqual(sha256(candidate.trim()), sha256(configured));
}

export function createAdminSessionToken(): string {
  const configured = getConfiguredPassword();
  if (!configured) {
    throw new Error("ADMIN_PASSWORD no está configurada.");
  }
  const expiresAt = Date.now() + ADMIN_SESSION_MAX_AGE_SECONDS * 1000;
  const signature = signExpiresAt(expiresAt, configured);
  return `${expiresAt}.${signature}`;
}

export function isValidAdminToken(token: string | undefined): boolean {
  const configured = getConfiguredPassword();
  if (!configured || !token) return false;

  const parts = token.split(".");
  if (parts.length !== 2) return false;

  const [expiresRaw, signatureHex] = parts;
  if (!/^\d+$/.test(expiresRaw) || !/^[a-f0-9]{64}$/i.test(signatureHex)) {
    return false;
  }

  const expiresAt = Number(expiresRaw);
  if (!Number.isSafeInteger(expiresAt) || expiresAt <= Date.now()) {
    return false;
  }

  const expectedHex = signExpiresAt(expiresAt, configured);
  const actualBuf = Buffer.from(signatureHex, "hex");
  const expectedBuf = Buffer.from(expectedHex, "hex");
  if (actualBuf.length !== expectedBuf.length) return false;

  return timingSafeEqual(actualBuf, expectedBuf);
}

export function isAdminAuthenticated(request: Request): boolean {
  const cookieToken = readCookieFromHeader(
    request.headers.get("cookie"),
    ADMIN_COOKIE_NAME,
  );
  if (isValidAdminToken(cookieToken)) {
    return true;
  }

  const bearerToken = readBearerTokenFromHeader(
    request.headers.get("authorization"),
  );
  return isValidAdminToken(bearerToken);
}

export function getAdminCookieOptions() {
  return {
    httpOnly: true,
    sameSite: "lax" as const,
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge: ADMIN_SESSION_MAX_AGE_SECONDS,
  };
}

export function requireAdmin(request: Request): Response | null {
  if (!isAdminConfigured()) {
    return Response.json(
      {
        ok: false,
        error:
          "ADMIN_PASSWORD no está configurada en el servidor (mínimo 8 caracteres).",
      },
      { status: 503 },
    );
  }

  if (!isAdminAuthenticated(request)) {
    return Response.json(
      { ok: false, error: "Acceso no autorizado. Inicia sesión en /admin." },
      { status: 401 },
    );
  }

  return null;
}