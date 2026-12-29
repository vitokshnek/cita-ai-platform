import { z } from "zod";
import { isAdminAuthenticated } from "@/lib/admin-auth";
import {
  generateTelQrDataUrl,
  getVerificationCallNumber,
  isCallSimulatorEnabled,
  normalizeSessionId,
} from "@/lib/phone-verification";
import { createAdminClient } from "@/lib/supabase";

export const runtime = "nodejs";

const uuidSchema = z.string().uuid();

export async function GET(request: Request) {
  const { searchParams } = new URL(request.url);
  const rawVerificationId = searchParams.get("verificationId");
  const rawSessionId = searchParams.get("sessionId");
  const includeQr = searchParams.get("includeQr") === "1";

  const parsedId = uuidSchema.safeParse(rawVerificationId);
  const sessionId = normalizeSessionId(rawSessionId);

  if (!parsedId.success || !sessionId) {
    return Response.json(
      { ok: false, error: "Par\u00e1metros de verificaci\u00f3n inv\u00e1lidos." },
      { status: 400, headers: { "Cache-Control": "no-store" } },
    );
  }

  try {
    const supabase = createAdminClient();
    const { data, error } = await supabase
      .from("booking_verifications")
      .select("id, status, expires_at, verified_until, phone_normalized")
      .eq("id", parsedId.data)
      .eq("session_id", sessionId)
      .maybeSingle();

    if (error) {
      console.error("[/api/verify/status] select error:", error);
      return Response.json(
        { ok: false, error: "Error al consultar la verificaci\u00f3n." },
        { status: 500, headers: { "Cache-Control": "no-store" } },
      );
    }

    if (!data) {
      return Response.json(
        { ok: false, error: "Verificaci\u00f3n no encontrada." },
        { status: 404, headers: { "Cache-Control": "no-store" } },
      );
    }

    const nowMs = Date.now();
    let effectiveStatus: "pending" | "verified" | "expired" = data.status;

    if (data.status === "verified") {
      const untilMs = data.verified_until ? new Date(data.verified_until).getTime() : 0;
      if (!untilMs || untilMs <= nowMs) {
        effectiveStatus = "expired";
      }
    } else if (data.status === "pending") {
      const expiresMs = new Date(data.expires_at).getTime();
      if (!expiresMs || expiresMs <= nowMs) {
        effectiveStatus = "expired";
        void supabase
          .from("booking_verifications")
          .update({ status: "expired" })
          .eq("id", data.id)
          .eq("status", "pending");
      }
    }

    const canSimulate =
      effectiveStatus === "pending" &&
      isCallSimulatorEnabled() &&
      isAdminAuthenticated(request);

    let pendingPayload: {
      displayNumber?: string;
      dialNumber?: string;
      telUri?: string;
      isTestNumber?: boolean;
      qrDataUrl?: string;
    } = {};

    if (effectiveStatus === "pending") {
      const numberConfig = getVerificationCallNumber();
      if (numberConfig.ok) {
        pendingPayload = {
          displayNumber: numberConfig.displayNumber,
          dialNumber: numberConfig.dialNumber,
          telUri: `tel:${numberConfig.dialNumber}`,
          isTestNumber: numberConfig.isTestNumber,
        };
        if (includeQr) {
          pendingPayload.qrDataUrl = await generateTelQrDataUrl(
            numberConfig.dialNumber,
          );
        }
      }
    }

    return Response.json(
      {
        ok: true,
        status: effectiveStatus,
        phoneNormalized: data.phone_normalized,
        expiresAt: data.expires_at,
        verifiedUntil: data.verified_until,
        canSimulate,
        ...pendingPayload,
      },
      { headers: { "Cache-Control": "no-store" } },
    );
  } catch (err) {
    console.error("[/api/verify/status] unexpected error:", err);
    return Response.json(
      { ok: false, error: "Error inesperado." },
      { status: 500, headers: { "Cache-Control": "no-store" } },
    );
  }
}