import { createAppointmentInputSchema, isoDateSchema } from "@cita/shared";
import { z } from "zod";
import { loadDayAvailability } from "@/lib/availability";
import {
  isEmailConfigured,
  normalizeAndValidateEmail,
  sendAppointmentEmail,
} from "@/lib/email";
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

const MAX_ACTIVE_APPOINTMENTS_PER_PHONE = 3;
const CONFIRM_DUP_LIMIT_PER_MINUTE = 10;

const confirmDuplicateBodySchema = z.object({
  businessId: z.string().uuid(),
  sessionId: z.string().min(1),
  serviceId: z.string().uuid(),
  date: isoDateSchema,
  time: z.string().regex(/^\d{1,2}:\d{2}$/),
  customerName: z.string().trim().min(1),
  customerPhone: z.string().trim().min(1),
  customerEmail: z.string().optional().nullable(),
  notes: z.string().optional().nullable(),
  allowDuplicate: z.literal(true),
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
    console.error("[/api/appointments/confirm-duplicate] createAdminClient error:", error);
    return Response.json(
      { ok: false, error: "Error de configuraci\u00f3n del servidor." },
      { status: 500, headers: { "Cache-Control": "no-store" } },
    );
  }

  const ipHash = getClientIpHash(request);
  const minuteLimit = await consumeRateLimit(supabase, {
    key: `confirm_dup:min:${ipHash}`,
    limit: CONFIRM_DUP_LIMIT_PER_MINUTE,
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

  const parsed = confirmDuplicateBodySchema.safeParse(
    await request.json().catch(() => null),
  );
  if (!parsed.success) {
    return Response.json(
      {
        ok: false,
        code: "invalid_input",
        error: "Datos inv\u00e1lidos para confirmar la cita adicional.",
      },
      { status: 400, headers: { "Cache-Control": "no-store" } },
    );
  }

  const {
    businessId,
    sessionId: rawSessionId,
    serviceId,
    date,
    time,
    customerName,
    customerPhone,
    customerEmail,
    notes,
  } = parsed.data;

  const sessionId = normalizeSessionId(rawSessionId);
  const normalizedTime = normalizeLocalTime(time);
  if (!normalizedTime) {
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
    const availability = await loadDayAvailability(supabase, {
      businessId,
      serviceId,
      date,
      requireActiveService: true,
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
          error: "Esa fecha ya ha pasado. Elige una fecha futura en el chat.",
        },
        { status: 409, headers: { "Cache-Control": "no-store" } },
      );
    }

    const slot = availability.slots.find((item) => item.label === normalizedTime);
    if (!slot) {
      return Response.json(
        {
          ok: false,
          code: "overlap",
          error:
            availability.closedReason ??
            "Ese hueco ya no est\u00e1 disponible. Consulta otros horarios en el chat.",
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
          error: "Esa hora ya ha pasado. Elige una hora futura en el chat.",
        },
        { status: 409, headers: { "Cache-Control": "no-store" } },
      );
    }

    const rawEmail = cleanOptional(customerEmail);
    let normalizedEmail: string | null = null;
    if (rawEmail) {
      normalizedEmail = normalizeAndValidateEmail(rawEmail);
      if (!normalizedEmail) {
        return Response.json(
          {
            ok: false,
            code: "invalid_email",
            error: "El email indicado no tiene un formato v\u00e1lido.",
          },
          { status: 400, headers: { "Cache-Control": "no-store" } },
        );
      }
    }

    const { data: futureRows, error: futureError } = await supabase
      .from("appointments")
      .select("id, customer_phone")
      .eq("business_id", businessId)
      .eq("status", "confirmed")
      .gte("ends_at", new Date().toISOString())
      .limit(1000);

    if (futureError) {
      console.error("[/api/appointments/confirm-duplicate] limit query error:", futureError);
      return Response.json(
        {
          ok: false,
          code: "db_error",
          error: "No he podido comprobar tus citas activas. Int\u00e9ntalo de nuevo.",
        },
        { status: 500, headers: { "Cache-Control": "no-store" } },
      );
    }

    const activeCount = (futureRows ?? []).filter(
      (row) =>
        typeof row.customer_phone === "string" &&
        phoneKeysMatch(row.customer_phone, normalizedPhone),
    ).length;

    if (activeCount >= MAX_ACTIVE_APPOINTMENTS_PER_PHONE) {
      return Response.json(
        {
          ok: false,
          code: "phone_limit",
          error: `Ya existen ${MAX_ACTIVE_APPOINTMENTS_PER_PHONE} citas activas confirmadas para este tel\u00e9fono. Reprograma o cancela una existente primero.`,
        },
        { status: 409, headers: { "Cache-Control": "no-store" } },
      );
    }

    const cleanNotes = cleanOptional(notes);
    const validated = createAppointmentInputSchema.safeParse({
      businessId,
      serviceId,
      startsAt: slot.startsAt,
      customerName: customerName.trim(),
      customerPhone: normalizedPhone,
      ...(normalizedEmail ? { customerEmail: normalizedEmail } : {}),
      ...(cleanNotes ? { notes: cleanNotes } : {}),
    });

    if (!validated.success) {
      return Response.json(
        {
          ok: false,
          code: "invalid_input",
          error: "Los datos de la reserva no son v\u00e1lidos.",
        },
        { status: 400, headers: { "Cache-Control": "no-store" } },
      );
    }

    const { data, error } = await supabase
      .from("appointments")
      .insert({
        business_id: validated.data.businessId,
        service_id: validated.data.serviceId,
        customer_name: validated.data.customerName,
        customer_phone: validated.data.customerPhone ?? normalizedPhone,
        customer_email: normalizedEmail,
        notes: validated.data.notes ?? null,
        starts_at: slot.startsAt,
        ends_at: slot.endsAt,
        status: "confirmed",
      })
      .select("id, starts_at, ends_at, status, customer_name, customer_phone, customer_email")
      .single();

    if (error?.code === "23P01") {
      return Response.json(
        {
          ok: false,
          code: "overlap",
          error: "Ese hueco acaba de reservarse. Consulta nuevos horarios en el chat.",
        },
        { status: 409, headers: { "Cache-Control": "no-store" } },
      );
    }

    if (error?.code === "23503") {
      return Response.json(
        { ok: false, code: "not_found", error: "No encuentro ese servicio en el negocio." },
        { status: 404, headers: { "Cache-Control": "no-store" } },
      );
    }

    if (error || !data) {
      console.error("[/api/appointments/confirm-duplicate] insert error:", error);
      return Response.json(
        { ok: false, code: "db_error", error: "No he podido crear la cita adicional." },
        { status: 500, headers: { "Cache-Control": "no-store" } },
      );
    }

    const [{ data: business }, { data: service }] = await Promise.all([
      supabase.from("businesses").select("name").eq("id", businessId).maybeSingle(),
      supabase
        .from("services")
        .select("name")
        .eq("id", validated.data.serviceId)
        .eq("business_id", businessId)
        .maybeSingle(),
    ]);

    const businessName = business?.name?.trim() || "Cita";
    const serviceName = service?.name?.trim() || "Cita";

    await sendAdminPushNotification(supabase, {
      businessId,
      title: "Nueva cita confirmada",
      body: [data.customer_name, serviceName, date + " " + slot.label].join(" \u00b7 "),
      data: {
        type: "appointment_created",
        appointmentId: data.id,
        screen: "/admin",
      },
    });

    if (data.customer_email && isEmailConfigured()) {
      await sendAppointmentEmail({
        kind: "created",
        to: data.customer_email,
        customerName: data.customer_name,
        businessName,
        serviceName,
        date,
        time: slot.label,
        timeZone: availability.timeZone,
      });
    }

    return Response.json(
      {
        ok: true,
        appointment: {
          id: data.id,
          serviceId: validated.data.serviceId,
          serviceName,
          date,
          time: slot.label,
          timeZone: availability.timeZone,
          status: data.status,
          customerName: data.customer_name,
          customerPhone: data.customer_phone,
          ...(data.customer_email ? { customerEmail: data.customer_email } : {}),
        },
      },
      { headers: { "Cache-Control": "no-store" } },
    );
  } catch (error) {
    console.error("[/api/appointments/confirm-duplicate] unexpected error:", error);
    return Response.json(
      { ok: false, code: "db_error", error: "Error inesperado al crear la cita." },
      { status: 500, headers: { "Cache-Control": "no-store" } },
    );
  }
}