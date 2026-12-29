import { z } from "zod";
import { calendarDateInTimeZone, timeInTimeZone } from "@/lib/availability";
import {
  isEmailConfigured,
  normalizeAndValidateEmail,
  sendAppointmentEmail,
} from "@/lib/email";
import {
  hasActivePhoneVerification,
  isPhoneVerificationRequired,
  normalizeSessionId,
} from "@/lib/phone-verification";
import { consumeRateLimit, getClientIpHash } from "@/lib/rate-limit";
import { createAdminClient } from "@/lib/supabase";

export const runtime = "nodejs";

const ATTACH_EMAIL_LIMIT_PER_MINUTE = 10;

const attachEmailBodySchema = z.object({
  businessId: z.string().uuid(),
  sessionId: z.string().min(1),
  appointmentId: z.string().uuid(),
  email: z.string().trim().min(1).max(254),
});

export async function POST(request: Request) {
  let supabase: ReturnType<typeof createAdminClient>;
  try {
    supabase = createAdminClient();
  } catch (error) {
    console.error("[/api/appointments/attach-email] createAdminClient error:", error);
    return Response.json(
      { ok: false, error: "Error de configuraci\u00f3n del servidor." },
      { status: 500, headers: { "Cache-Control": "no-store" } },
    );
  }

  const ipHash = getClientIpHash(request);
  const minuteLimit = await consumeRateLimit(supabase, {
    key: `attach_email:min:${ipHash}`,
    limit: ATTACH_EMAIL_LIMIT_PER_MINUTE,
    windowSeconds: 60,
  });
  if (!minuteLimit.allowed) {
    return Response.json(
      {
        ok: false,
        code: "rate_limit",
        error: `Demasiados intentos seguidos. Espera ${minuteLimit.retryAfterSeconds} s.`,
      },
      {
        status: 429,
        headers: {
          "Cache-Control": "no-store",
          "Retry-After": String(minuteLimit.retryAfterSeconds),
        },
      },
    );
  }

  const parsed = attachEmailBodySchema.safeParse(
    await request.json().catch(() => null),
  );
  if (!parsed.success) {
    return Response.json(
      { ok: false, code: "invalid_input", error: "Introduce un email v\u00e1lido." },
      { status: 400, headers: { "Cache-Control": "no-store" } },
    );
  }

  const { businessId, sessionId: rawSessionId, appointmentId, email } = parsed.data;
  const normalizedEmail = normalizeAndValidateEmail(email);
  if (!normalizedEmail) {
    return Response.json(
      {
        ok: false,
        code: "invalid_email",
        error: "El email no tiene un formato v\u00e1lido (por ejemplo, nombre@dominio.com).",
      },
      { status: 400, headers: { "Cache-Control": "no-store" } },
    );
  }

  const sessionId = normalizeSessionId(rawSessionId);

  try {
    const { data: appointment, error: fetchError } = await supabase
      .from("appointments")
      .select(
        "id, service_id, customer_name, customer_phone, customer_email, starts_at, ends_at, status",
      )
      .eq("id", appointmentId)
      .eq("business_id", businessId)
      .maybeSingle();

    if (fetchError) {
      console.error("[/api/appointments/attach-email] select error:", fetchError);
      return Response.json(
        { ok: false, error: "No se pudo consultar la cita." },
        { status: 500, headers: { "Cache-Control": "no-store" } },
      );
    }

    if (!appointment || appointment.status !== "confirmed") {
      return Response.json(
        { ok: false, code: "not_found", error: "No encuentro esa cita confirmada." },
        { status: 404, headers: { "Cache-Control": "no-store" } },
      );
    }

    if (isPhoneVerificationRequired()) {
      if (!sessionId || !appointment.customer_phone) {
        return Response.json(
          {
            ok: false,
            code: "verification_required",
            error: "No se pudo validar tu sesi\u00f3n. Podr\u00e1s dar tu email en la cl\u00ednica.",
          },
          { status: 403, headers: { "Cache-Control": "no-store" } },
        );
      }

      const verification = await hasActivePhoneVerification(supabase, {
        businessId,
        sessionId,
        phone: appointment.customer_phone,
      });

      if (!verification.verified) {
        return Response.json(
          {
            ok: false,
            code: "verification_required",
            error:
              "La verificaci\u00f3n del tel\u00e9fono ha caducado. Podr\u00e1s indicar tu email al acudir a la cl\u00ednica.",
          },
          { status: 403, headers: { "Cache-Control": "no-store" } },
        );
      }
    }

    const { error: updateError } = await supabase
      .from("appointments")
      .update({
        customer_email: normalizedEmail,
        reminder_sent_at: null,
      })
      .eq("id", appointmentId)
      .eq("business_id", businessId)
      .eq("status", "confirmed");

    if (updateError) {
      console.error("[/api/appointments/attach-email] update error:", updateError);
      return Response.json(
        { ok: false, error: "No se pudo guardar el email en la cita." },
        { status: 500, headers: { "Cache-Control": "no-store" } },
      );
    }

    let emailSent = false;
    if (
      isEmailConfigured() &&
      new Date(appointment.ends_at).getTime() > Date.now()
    ) {
      try {
        const [{ data: business }, { data: service }] = await Promise.all([
          supabase
            .from("businesses")
            .select("name, timezone")
            .eq("id", businessId)
            .maybeSingle(),
          supabase
            .from("services")
            .select("name")
            .eq("id", appointment.service_id)
            .eq("business_id", businessId)
            .maybeSingle(),
        ]);

        const timeZone = business?.timezone || "Europe/Madrid";
        const start = new Date(appointment.starts_at);
        await sendAppointmentEmail({
          kind: "created",
          to: normalizedEmail,
          customerName: appointment.customer_name,
          businessName: business?.name?.trim() || "Cita",
          serviceName: service?.name?.trim() || "Cita",
          date: calendarDateInTimeZone(start, timeZone),
          time: timeInTimeZone(start, timeZone),
          timeZone,
        });
        emailSent = true;
      } catch (mailError) {
        console.error("[/api/appointments/attach-email] sendAppointmentEmail error:", mailError);
      }
    }

    return Response.json(
      { ok: true, email: normalizedEmail, emailSent },
      { headers: { "Cache-Control": "no-store" } },
    );
  } catch (error) {
    console.error("[/api/appointments/attach-email] unexpected error:", error);
    return Response.json(
      { ok: false, error: "Error inesperado al guardar el email." },
      { status: 500, headers: { "Cache-Control": "no-store" } },
    );
  }
}