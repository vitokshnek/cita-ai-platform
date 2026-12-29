import { isoDateSchema } from "@cita/shared";
import { z } from "zod";
import {
  dayBounds,
  loadDayAvailability,
  timeInTimeZone,
} from "@/lib/availability";
import { isEmailConfigured, sendAppointmentEmail } from "@/lib/email";
import {
  hasActivePhoneVerification,
  isPhoneVerificationRequired,
  normalizeAndValidatePhone,
  normalizeSessionId,
  phoneKeysMatch,
} from "@/lib/phone-verification";
import { sendAdminPushNotification } from "@/lib/push";
import { consumeRateLimit, getClientIpHash } from "@/lib/rate-limit";
import { createAdminClient } from "@/lib/supabase";

export const runtime = "nodejs";

const RESCHEDULE_DUP_LIMIT_PER_MINUTE = 10;

const rescheduleDuplicateBodySchema = z.object({
  businessId: z.string().uuid(),
  sessionId: z.string().min(1),
  customerPhone: z.string().trim().min(1),
  currentDate: isoDateSchema,
  currentTime: z.string().regex(/^\d{1,2}:\d{2}$/),
  newDate: isoDateSchema,
  newTime: z.string().regex(/^\d{1,2}:\d{2}$/),
  newServiceId: z.string().uuid().optional().nullable(),
});

function normalizeLocalTime(value: string): string | null {
  const match = value.trim().match(/^(\d{1,2}):(\d{2})$/);
  if (!match) return null;
  const hours = Number(match[1]);
  const minutes = Number(match[2]);
  if (hours < 0 || hours > 23 || minutes < 0 || minutes > 59) return null;
  return `${String(hours).padStart(2, "0")}:${String(minutes).padStart(2, "0")}`;
}

function cleanOptional(value: string | null | undefined): string | undefined {
  if (typeof value !== "string") return undefined;
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : undefined;
}

export async function POST(request: Request) {
  let supabase: ReturnType<typeof createAdminClient>;
  try {
    supabase = createAdminClient();
  } catch (error) {
    console.error("[/api/appointments/reschedule-duplicate] createAdminClient error:", error);
    return Response.json(
      { ok: false, error: "Error de configuraci\u00f3n del servidor." },
      { status: 500, headers: { "Cache-Control": "no-store" } },
    );
  }

  const ipHash = getClientIpHash(request);
  const minuteLimit = await consumeRateLimit(supabase, {
    key: `resched_dup:min:${ipHash}`,
    limit: RESCHEDULE_DUP_LIMIT_PER_MINUTE,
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

  const parsed = rescheduleDuplicateBodySchema.safeParse(
    await request.json().catch(() => null),
  );
  if (!parsed.success) {
    return Response.json(
      {
        ok: false,
        code: "invalid_input",
        error: "Datos inv\u00e1lidos para reprogramar la cita.",
      },
      { status: 400, headers: { "Cache-Control": "no-store" } },
    );
  }

  const {
    businessId,
    sessionId: rawSessionId,
    customerPhone,
    currentDate,
    currentTime,
    newDate,
    newTime,
    newServiceId,
  } = parsed.data;

  const sessionId = normalizeSessionId(rawSessionId);
  const normalizedCurrentTime = normalizeLocalTime(currentTime);
  const normalizedNewTime = normalizeLocalTime(newTime);
  if (!normalizedCurrentTime || !normalizedNewTime) {
    return Response.json(
      { ok: false, code: "invalid_time", error: "Formato de hora inv\u00e1lido." },
      { status: 400, headers: { "Cache-Control": "no-store" } },
    );
  }

  const normalizedPhone = normalizeAndValidatePhone(customerPhone);
  if (!normalizedPhone) {
    return Response.json(
      {
        ok: false,
        code: "invalid_phone",
        error: "El tel\u00e9fono indicado no es v\u00e1lido.",
      },
      { status: 400, headers: { "Cache-Control": "no-store" } },
    );
  }

  if (isPhoneVerificationRequired()) {
    if (!sessionId) {
      return Response.json(
        {
          ok: false,
          code: "missing_session",
          error: "Sesi\u00f3n de chat inv\u00e1lida. Recarga la p\u00e1gina.",
        },
        { status: 400, headers: { "Cache-Control": "no-store" } },
      );
    }

    const verification = await hasActivePhoneVerification(supabase, {
      businessId,
      sessionId,
      phone: normalizedPhone,
    });
    if (!verification.verified) {
      return Response.json(
        {
          ok: false,
          code: "verification_required",
          error:
            "La verificaci\u00f3n del tel\u00e9fono ha caducado. Escribe en el chat para verificarlo de nuevo.",
        },
        { status: 403, headers: { "Cache-Control": "no-store" } },
      );
    }
  }

  try {
    const { data: business, error: businessError } = await supabase
      .from("businesses")
      .select("name, timezone")
      .eq("id", businessId)
      .maybeSingle();

    if (businessError) {
      console.error("[/api/appointments/reschedule-duplicate] business query error:", businessError);
      return Response.json(
        { ok: false, code: "db_error", error: "No he podido cargar los datos del negocio." },
        { status: 500, headers: { "Cache-Control": "no-store" } },
      );
    }

    const timeZone = business?.timezone || "Europe/Madrid";
    const businessName = business?.name?.trim() || "Cita";
    const currentDay = dayBounds(currentDate, timeZone);

    const { data: currentRows, error: fetchError } = await supabase
      .from("appointments")
      .select("id, service_id, customer_name, customer_phone, starts_at, ends_at, status")
      .eq("business_id", businessId)
      .eq("status", "confirmed")
      .lt("starts_at", currentDay.end)
      .gt("ends_at", currentDay.start)
      .order("starts_at", { ascending: true });

    if (fetchError) {
      console.error("[/api/appointments/reschedule-duplicate] select error:", fetchError);
      return Response.json(
        { ok: false, code: "db_error", error: "No he podido localizar la cita actual." },
        { status: 500, headers: { "Cache-Control": "no-store" } },
      );
    }

    const candidateRows = (currentRows ?? []).filter(
      (row) =>
        typeof row.customer_phone === "string" &&
        phoneKeysMatch(row.customer_phone, normalizedPhone),
    );
    const match = candidateRows.find(
      (row) => timeInTimeZone(new Date(row.starts_at), timeZone) === normalizedCurrentTime,
    );

    if (!match) {
      return Response.json(
        {
          ok: false,
          code: "not_found",
          error: "No he encontrado esa cita confirmada. Puede que ya se haya modificado o cancelado.",
        },
        { status: 404, headers: { "Cache-Control": "no-store" } },
      );
    }

    const requestedNewServiceId = cleanOptional(newServiceId);
    const targetServiceId = requestedNewServiceId ?? match.service_id;
    const serviceChanged = targetServiceId !== match.service_id;

    if (
      currentDate === newDate &&
      normalizedCurrentTime === normalizedNewTime &&
      !serviceChanged
    ) {
      return Response.json(
        {
          ok: false,
          code: "same_slot",
          error: "La nueva fecha y hora coinciden con la cita actual.",
        },
        { status: 409, headers: { "Cache-Control": "no-store" } },
      );
    }

    const availability = await loadDayAvailability(supabase, {
      businessId,
      serviceId: targetServiceId,
      date: newDate,
      excludeAppointmentId: match.id,
      ...(serviceChanged ? { requireActiveService: true } : {}),
    });
    if (!availability.ok) {
      return Response.json(
        { ok: false, code: "unavailable", error: availability.message },
        { status: 409, headers: { "Cache-Control": "no-store" } },
      );
    }

    if (availability.isPastDate) {
      return Response.json(
        {
          ok: false,
          code: "past_date",
          error: "La nueva fecha ya ha pasado. Elige una fecha futura en el chat.",
        },
        { status: 409, headers: { "Cache-Control": "no-store" } },
      );
    }

    const slot = availability.slots.find((item) => item.label === normalizedNewTime);
    if (!slot) {
      return Response.json(
        {
          ok: false,
          code: "overlap",
          error:
            availability.closedReason ??
            "Ese nuevo hueco ya no est\u00e1 disponible. La cita original sigue intacta.",
        },
        { status: 409, headers: { "Cache-Control": "no-store" } },
      );
    }

    const start = new Date(slot.startsAt);
    if (Number.isNaN(start.getTime()) || start.getTime() <= Date.now()) {
      return Response.json(
        {
          ok: false,
          code: "past_date",
          error: "La nueva hora ya ha pasado. Elige una hora futura en el chat.",
        },
        { status: 409, headers: { "Cache-Control": "no-store" } },
      );
    }

    const { data: updated, error: updateError } = await supabase
      .from("appointments")
      .update({
        starts_at: slot.startsAt,
        ends_at: slot.endsAt,
        reminder_sent_at: null,
        ...(serviceChanged ? { service_id: targetServiceId } : {}),
      })
      .eq("id", match.id)
      .eq("business_id", businessId)
      .eq("status", "confirmed")
      .select("id, service_id, customer_name, customer_email, starts_at, ends_at, status")
      .single();

    if (updateError?.code === "23P01") {
      return Response.json(
        {
          ok: false,
          code: "overlap",
          error: "Ese nuevo hueco acaba de ocuparse. La cita original sigue intacta.",
        },
        { status: 409, headers: { "Cache-Control": "no-store" } },
      );
    }

    if (updateError || !updated) {
      console.error("[/api/appointments/reschedule-duplicate] update error:", updateError);
      return Response.json(
        { ok: false, code: "db_error", error: "No he podido reprogramar la cita." },
        { status: 500, headers: { "Cache-Control": "no-store" } },
      );
    }

    const { data: service } = await supabase
      .from("services")
      .select("name")
      .eq("id", updated.service_id)
      .eq("business_id", businessId)
      .maybeSingle();

    const serviceName = service?.name?.trim() || "Cita";

    await sendAdminPushNotification(supabase, {
      businessId,
      title: "Cita reprogramada",
      body: [
        updated.customer_name,
        serviceName,
        currentDate +
          " " +
          normalizedCurrentTime +
          " \u2192 " +
          newDate +
          " " +
          slot.label,
      ].join(" \u00b7 "),
      data: {
        type: "appointment_rescheduled",
        appointmentId: updated.id,
        screen: "/admin",
      },
    });

    if (updated.customer_email && isEmailConfigured()) {
      await sendAppointmentEmail({
        kind: "rescheduled",
        to: updated.customer_email,
        customerName: updated.customer_name,
        businessName,
        serviceName,
        date: newDate,
        time: slot.label,
        timeZone: availability.timeZone,
        previousDate: currentDate,
        previousTime: normalizedCurrentTime,
      });
    }

    return Response.json(
      {
        ok: true,
        rescheduledAppointment: {
          id: updated.id,
          serviceName,
          previousDate: currentDate,
          previousTime: normalizedCurrentTime,
          date: newDate,
          time: slot.label,
          timeZone: availability.timeZone,
          customerName: updated.customer_name,
          status: updated.status,
        },
      },
      { headers: { "Cache-Control": "no-store" } },
    );
  } catch (error) {
    console.error("[/api/appointments/reschedule-duplicate] unexpected error:", error);
    return Response.json(
      { ok: false, code: "db_error", error: "Error inesperado al reprogramar la cita." },
      { status: 500, headers: { "Cache-Control": "no-store" } },
    );
  }
}