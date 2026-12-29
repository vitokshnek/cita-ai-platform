import { randomUUID } from "node:crypto";
import { z } from "zod";
import { requireAdmin } from "@/lib/admin-auth";
import {
  isCallSimulatorEnabled,
  normalizeSessionId,
  VERIFICATION_TRUST_TTL_MS,
} from "@/lib/phone-verification";
import { createAdminClient } from "@/lib/supabase";

export const runtime = "nodejs";

const simulateBodySchema = z.object({
  verificationId: z.string().uuid(),
  sessionId: z.string().min(16).max(128),
});

export async function POST(request: Request) {
  if (!isCallSimulatorEnabled()) {
    return Response.json(
      { ok: false, error: "Simulador desactivado." },
      { status: 404 },
    );
  }

  const authError = requireAdmin(request);
  if (authError) return authError;

  const parsed = simulateBodySchema.safeParse(
    await request.json().catch(() => null),
  );
  if (!parsed.success) {
    return Response.json(
      { ok: false, error: "Datos de simulaci\u00f3n inv\u00e1lidos." },
      { status: 400 },
    );
  }

  const sessionId = normalizeSessionId(parsed.data.sessionId);
  if (!sessionId) {
    return Response.json(
      { ok: false, error: "sessionId inv\u00e1lido." },
      { status: 400 },
    );
  }

  try {
    const supabase = createAdminClient();
    const { data: row, error: fetchError } = await supabase
      .from("booking_verifications")
      .select("id, status, expires_at, verified_until")
      .eq("id", parsed.data.verificationId)
      .eq("session_id", sessionId)
      .maybeSingle();

    if (fetchError || !row) {
      return Response.json(
        { ok: false, error: "Verificaci\u00f3n no encontrada." },
        { status: 404 },
      );
    }

    const nowMs = Date.now();
    if (
      row.status === "verified" &&
      row.verified_until &&
      new Date(row.verified_until).getTime() > nowMs
    ) {
      return Response.json({
        ok: true,
        status: "verified",
        verifiedUntil: row.verified_until,
      });
    }

    if (new Date(row.expires_at).getTime() <= nowMs) {
      return Response.json(
        { ok: false, error: "La solicitud de verificaci\u00f3n ha expirado." },
        { status: 410 },
      );
    }

    const nowIso = new Date(nowMs).toISOString();
    const verifiedUntil = new Date(nowMs + VERIFICATION_TRUST_TTL_MS).toISOString();

    const { error: updateError } = await supabase
      .from("booking_verifications")
      .update({
        status: "verified",
        verified_at: nowIso,
        verified_until: verifiedUntil,
        provider_call_sid: `sim:${randomUUID().slice(0, 8)}`,
      })
      .eq("id", row.id)
      .eq("session_id", sessionId);

    if (updateError) {
      console.error("[/api/verify/simulate] update error:", updateError);
      return Response.json(
        { ok: false, error: "No se pudo confirmar la verificaci\u00f3n." },
        { status: 500 },
      );
    }

    return Response.json({
      ok: true,
      status: "verified",
      verifiedUntil,
    });
  } catch (err) {
    console.error("[/api/verify/simulate] unexpected error:", err);
    return Response.json(
      { ok: false, error: "Error inesperado." },
      { status: 500 },
    );
  }
}