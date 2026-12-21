import { NextResponse } from "next/server";
import { z } from "zod";
import {
  ADMIN_COOKIE_NAME,
  createAdminSessionToken,
  getAdminCookieOptions,
  isAdminAuthenticated,
  isAdminConfigured,
  verifyAdminPassword,
} from "@/lib/admin-auth";
import {
  consumeRateLimit,
  getClientIpHash,
  resetRateLimit,
} from "@/lib/rate-limit";
import { createAdminClient } from "@/lib/supabase";

export const runtime = "nodejs";

const ADMIN_LOGIN_MAX_ATTEMPTS = 5;
const ADMIN_LOGIN_WINDOW_SECONDS = 15 * 60;

const loginSchema = z.object({
  password: z.string().min(1),
  includeToken: z.boolean().optional(),
});

export async function GET(request: Request) {
  const configured = isAdminConfigured();
  const authenticated = configured && isAdminAuthenticated(request);
  return NextResponse.json({
    ok: true,
    configured,
    authenticated,
  });
}

export async function POST(request: Request) {
  if (!isAdminConfigured()) {
    return NextResponse.json(
      {
        ok: false,
        error:
          "ADMIN_PASSWORD no está configurada en el servidor (mínimo 8 caracteres).",
      },
      { status: 503 },
    );
  }

  let supabase: ReturnType<typeof createAdminClient> | null = null;
  const authRateKey = `auth:${getClientIpHash(request)}`;
  let currentAttempts = 0;
  let rateLimitDegraded = true;

  try {
    supabase = createAdminClient();
    const limitResult = await consumeRateLimit(supabase, {
      key: authRateKey,
      limit: ADMIN_LOGIN_MAX_ATTEMPTS,
      windowSeconds: ADMIN_LOGIN_WINDOW_SECONDS,
    });
    currentAttempts = limitResult.currentCount;
    rateLimitDegraded = limitResult.degraded;

    if (!limitResult.allowed) {
      const minutes = Math.max(1, Math.ceil(limitResult.retryAfterSeconds / 60));
      return NextResponse.json(
        {
          ok: false,
          error: `Demasiados intentos fallidos. Espera unos ${minutes} min antes de volver a intentarlo.`,
        },
        {
          status: 429,
          headers: {
            "Retry-After": String(limitResult.retryAfterSeconds),
          },
        },
      );
    }
  } catch (error) {
    console.error("[/api/admin/auth] rate limit setup error:", error);
  }

  const parsed = loginSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json(
      { ok: false, error: "Introduce la contraseña de administración." },
      { status: 400 },
    );
  }

  if (!verifyAdminPassword(parsed.data.password)) {
    const remaining =
      !rateLimitDegraded && currentAttempts > 0
        ? Math.max(0, ADMIN_LOGIN_MAX_ATTEMPTS - currentAttempts)
        : null;
    const message =
      remaining !== null && remaining <= 2
        ? `Contraseña incorrecta. Te quedan ${remaining} intento(s) antes del bloqueo temporal.`
        : "Contraseña incorrecta.";

    return NextResponse.json({ ok: false, error: message }, { status: 401 });
  }

  if (supabase) {
    await resetRateLimit(supabase, authRateKey);
  }

  const token = createAdminSessionToken();
  const payload = parsed.data.includeToken
    ? { ok: true, authenticated: true, token }
    : { ok: true, authenticated: true };

  const response = NextResponse.json(payload);
  response.cookies.set(ADMIN_COOKIE_NAME, token, getAdminCookieOptions());
  return response;
}

export async function DELETE() {
  const response = NextResponse.json({ ok: true, authenticated: false });
  response.cookies.set(ADMIN_COOKIE_NAME, "", {
    ...getAdminCookieOptions(),
    maxAge: 0,
  });
  return response;
}