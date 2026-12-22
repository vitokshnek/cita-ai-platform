import { createManualAppointmentInputSchema } from "@cita/shared";
import { z } from "zod";
import { requireAdmin } from "@/lib/admin-auth";
import {
  calendarDateInTimeZone,
  loadDayAvailability,
  timeInTimeZone,
} from "@/lib/availability";
import {
  isEmailConfigured,
  normalizeAndValidateEmail,
  sendAppointmentEmail,
} from "@/lib/email";
import { createAdminClient } from "@/lib/supabase";

export const runtime = "nodejs";

const businessIdSchema = z.string().uuid();

const cancelRequestSchema = z
  .object({
    businessId: z.string().uuid(),
    appointmentId: z.string().uuid(),
    status: z.enum(["cancelled"]),
  })
  .strict();

const anonymizeRequestSchema = z
  .object({
    businessId: z.string().uuid(),
    appointmentId: z.string().uuid(),
    action: z.literal("anonymize"),
  })
  .strict();

const patchAppointmentSchema = z.union([
  cancelRequestSchema,
  anonymizeRequestSchema,
]);

function normalizeAndValidateManualPhone(raw: string): string | null {
  const trimmed = raw.trim();
  if (!trimmed || /[a-zA-Z]/.test(trimmed)) {
    return null;
  }
  const hasPlus = trimmed.startsWith("+");
  let digits = trimmed.replace(/\D/g, "");
  const hasDoubleZero = !hasPlus && digits.startsWith("00");
  if (hasDoubleZero) {
    digits = digits.slice(2);
  }
  if (digits.length < 9 || digits.length > 15) {
    return null;
  }
  if (/^(\d)\1+$/.test(digits)) {
    return null;
  }
  if (
    digits === "123456789" ||
    digits === "987654321" ||
    digits === "012345678" ||
    digits === "1234567890"
  ) {
    return null;
  }
  return hasPlus || hasDoubleZero ? `+${digits}` : digits;
}

export async function GET(request: Request) {
  const unauthorized = requireAdmin(request);
  if (unauthorized) return unauthorized;

  const { searchParams } = new URL(request.url);
  const parsedId = businessIdSchema.safeParse(searchParams.get("businessId"));

  if (!parsedId.success) {
    return Response.json(
      { ok: false, error: "Debes indicar un businessId UUID válido." },
      { status: 400 },
    );
  }

  const businessId = parsedId.data;

  let supabase;
  try {
    supabase = createAdminClient();
  } catch (error) {
    console.error("[/api/appointments] createAdminClient error:", error);
    return Response.json(
      { ok: false, error: "Error de configuración de Supabase." },
      { status: 500 },
    );
  }

  const [
    { data: business, error: businessError },
    { data: services, error: servicesError },
    { data: appointments, error: appointmentsError },
  ] = await Promise.all([
    supabase.from("businesses").select("*").eq("id", businessId).maybeSingle(),
    supabase
      .from("services")
      .select("id, name, duration_minutes, price_eur, description, is_active, created_at")
      .eq("business_id", businessId)
      .order("name", { ascending: true }),
    supabase
      .from("appointments")
      .select(
        "id, service_id, customer_name, customer_phone, customer_email, reminder_sent_at, notes, starts_at, ends_at, status",
      )
      .eq("business_id", businessId)
      .order("starts_at", { ascending: true })
      .limit(100),
  ]);

  if (businessError || servicesError || appointmentsError) {
    console.error("[/api/appointments] GET error:", {
      businessError,
      servicesError,
      appointmentsError,
    });
    return Response.json(
      { ok: false, error: "No se pudo cargar la agenda del negocio." },
      { status: 500 },
    );
  }

  const businessRecord = (business ?? null) as Record<string, unknown> | null;
  const timeZone =
    typeof businessRecord?.timezone === "string" && businessRecord.timezone
      ? businessRecord.timezone
      : "Europe/Madrid";
  const businessName =
    typeof businessRecord?.name === "string" && businessRecord.name.trim()
      ? businessRecord.name.trim()
      : "Clínica Dental";

  const servicesMap = new Map<string, { name: string; duration: number }>();
  const formattedServices = (services ?? []).map((service) => {
    servicesMap.set(service.id, {
      name: service.name,
      duration: service.duration_minutes,
    });
    return {
      id: service.id,
      name: service.name,
      durationMinutes: service.duration_minutes,
      priceEur: Number(service.price_eur),
      description: service.description ?? null,
      isActive: service.is_active,
      createdAt: service.created_at,
    };
  });

  const formatted = (appointments ?? []).map((row) => {
    const start = new Date(row.starts_at);
    const end = new Date(row.ends_at);
    const svc = servicesMap.get(row.service_id);
    return {
      id: row.id,
      customerName: row.customer_name,
      customerPhone: row.customer_phone ?? null,
      customerEmail: row.customer_email ?? null,
      reminderSentAt: row.reminder_sent_at ?? null,
      notes: row.notes ?? null,
      status: row.status,
      serviceName: svc?.name ?? "Servicio",
      durationMinutes: svc?.duration ?? null,
      date: calendarDateInTimeZone(start, timeZone),
      startTime: timeInTimeZone(start, timeZone),
      endTime: timeInTimeZone(end, timeZone),
    };
  });

  return Response.json({
    ok: true,
    businessName,
    timeZone,
    services: formattedServices,
    appointments: formatted,
  });
}

export async function POST(request: Request) {
  const unauthorized = requireAdmin(request);
  if (unauthorized) return unauthorized;

  const parsed = createManualAppointmentInputSchema.safeParse(
    await request.json().catch(() => null),
  );
  if (!parsed.success) {
    const firstIssue = parsed.error.issues[0]?.message;
    return Response.json(
      { ok: false, error: firstIssue ?? "Datos inválidos para crear la cita." },
      { status: 400 },
    );
  }

  const {
    businessId,
    serviceId,
    date,
    time,
    customerName,
    customerPhone,
    customerEmail,
    notes,
  } = parsed.data;

  const normalizedPhone = normalizeAndValidateManualPhone(customerPhone);
  if (!normalizedPhone) {
    return Response.json(
      {
        ok: false,
        error:
          "El teléfono de contacto es obligatorio y debe tener entre 9 y 15 dígitos (con prefijo + opcional).",
      },
      { status: 400 },
    );
  }

  let supabase;
  try {
    supabase = createAdminClient();
  } catch (error) {
    console.error("[/api/appointments] createAdminClient error:", error);
    return Response.json(
      { ok: false, error: "Error de configuración de Supabase." },
      { status: 500 },
    );
  }

  const availability = await loadDayAvailability(supabase, {
    businessId,
    serviceId,
    date,
    requireActiveService: true,
  });
  if (!availability.ok) {
    return Response.json(
      { ok: false, error: availability.message },
      { status: availability.code === "not_found" ? 404 : 500 },
    );
  }

  const slot = availability.slots.find((item) => item.label === time);
  if (!slot) {
    return Response.json(
      {
        ok: false,
        error:
          availability.closedReason ??
          "Esa hora ya no está libre. Elige otro hueco disponible.",
      },
      { status: 409 },
    );
  }

  const cleanNotes = notes?.trim() ? notes.trim() : null;
  const rawEmail = customerEmail?.trim() ?? "";
  let normalizedEmail: string | null = null;
  if (rawEmail) {
    normalizedEmail = normalizeAndValidateEmail(rawEmail);
    if (!normalizedEmail) {
      return Response.json(
        {
          ok: false,
          error: "El email indicado no tiene un formato válido.",
        },
        { status: 400 },
      );
    }
  }

  const { data: created, error: insertError } = await supabase
    .from("appointments")
    .insert({
      business_id: businessId,
      service_id: serviceId,
      customer_name: customerName.trim(),
      customer_phone: normalizedPhone,
      customer_email: normalizedEmail,
      notes: cleanNotes,
      starts_at: slot.startsAt,
      ends_at: slot.endsAt,
      status: "confirmed",
    })
    .select(
      "id, service_id, customer_name, customer_phone, customer_email, reminder_sent_at, notes, starts_at, ends_at, status",
    )
    .single();

  if (insertError?.code === "23P01") {
    return Response.json(
      { ok: false, error: "Ese hueco acaba de ocuparse. Actualiza los huecos." },
      { status: 409 },
    );
  }

  if (insertError || !created) {
    console.error("[/api/appointments] POST error:", insertError);
    return Response.json(
      { ok: false, error: "No se pudo guardar la cita manual." },
      { status: 500 },
    );
  }

  const start = new Date(created.starts_at);
  const end = new Date(created.ends_at);
  const localDate = calendarDateInTimeZone(start, availability.timeZone);
  const localStartTime = timeInTimeZone(start, availability.timeZone);

  if (created.customer_email && isEmailConfigured()) {
    const { data: biz } = await supabase
      .from("businesses")
      .select("name")
      .eq("id", businessId)
      .maybeSingle();
    await sendAppointmentEmail({
      kind: "created",
      to: created.customer_email,
      customerName: created.customer_name,
      businessName: biz?.name?.trim() || "Cita",
      serviceName: availability.serviceName,
      date: localDate,
      time: localStartTime,
      timeZone: availability.timeZone,
    });
  }

  return Response.json(
    {
      ok: true,
      appointment: {
        id: created.id,
        customerName: created.customer_name,
        customerPhone: created.customer_phone ?? null,
        customerEmail: created.customer_email ?? null,
        reminderSentAt: created.reminder_sent_at ?? null,
        notes: created.notes ?? null,
        status: created.status,
        serviceName: availability.serviceName,
        durationMinutes: availability.durationMinutes,
        date: localDate,
        startTime: localStartTime,
        endTime: timeInTimeZone(end, availability.timeZone),
      },
    },
    { status: 201 },
  );
}

export async function PATCH(request: Request) {
  const unauthorized = requireAdmin(request);
  if (unauthorized) return unauthorized;

  const parsed = patchAppointmentSchema.safeParse(
    await request.json().catch(() => null),
  );
  if (!parsed.success) {
    return Response.json(
      { ok: false, error: "Datos inválidos para actualizar la cita." },
      { status: 400 },
    );
  }

  let supabase;
  try {
    supabase = createAdminClient();
  } catch (error) {
    console.error("[/api/appointments] createAdminClient error:", error);
    return Response.json(
      { ok: false, error: "Error de configuración de Supabase." },
      { status: 500 },
    );
  }

  if ("action" in parsed.data && parsed.data.action === "anonymize") {
    const { businessId, appointmentId } = parsed.data;

    const { data: existing, error: selectError } = await supabase
      .from("appointments")
      .select("id, status, ends_at")
      .eq("id", appointmentId)
      .eq("business_id", businessId)
      .maybeSingle();

    if (selectError) {
      console.error("[/api/appointments] PATCH anonymize select error:", selectError);
      return Response.json(
        { ok: false, error: "No se pudo consultar la cita." },
        { status: 500 },
      );
    }

    if (!existing) {
      return Response.json(
        { ok: false, error: "La cita no existe." },
        { status: 404 },
      );
    }

    const cancelIfFuture =
      existing.status === "confirmed" &&
      new Date(existing.ends_at).getTime() > Date.now();

    const { data: updated, error: updateError } = await supabase
      .from("appointments")
      .update({
        customer_name: "Cliente anonimizado",
        customer_phone: null,
        customer_email: null,
        reminder_sent_at: null,
        notes: null,
        ...(cancelIfFuture ? { status: "cancelled" as const } : {}),
      })
      .eq("id", appointmentId)
      .eq("business_id", businessId)
      .select(
        "id, status, customer_name, customer_phone, customer_email, reminder_sent_at, notes",
      )
      .single();

    if (updateError || !updated) {
      console.error("[/api/appointments] PATCH anonymize update error:", updateError);
      return Response.json(
        { ok: false, error: "No se pudo anonimizar la cita." },
        { status: 500 },
      );
    }

    return Response.json({
      ok: true,
      appointment: {
        id: updated.id,
        status: updated.status,
        customerName: updated.customer_name,
        customerPhone: updated.customer_phone,
        customerEmail: updated.customer_email,
        reminderSentAt: updated.reminder_sent_at,
        notes: updated.notes,
      },
    });
  }

  const { businessId, appointmentId, status } = parsed.data as z.infer<
    typeof cancelRequestSchema
  >;

  const { data, error } = await supabase
    .from("appointments")
    .update({ status })
    .eq("id", appointmentId)
    .eq("business_id", businessId)
    .eq("status", "confirmed")
    .select("id, status, service_id, customer_name, customer_email, starts_at")
    .maybeSingle();

  if (error) {
    console.error("[/api/appointments] PATCH error:", error);
    return Response.json(
      { ok: false, error: "No se pudo cancelar la cita." },
      { status: 500 },
    );
  }

  if (!data) {
    return Response.json(
      { ok: false, error: "La cita no existe o ya estaba cancelada." },
      { status: 404 },
    );
  }

  if (data.customer_email && isEmailConfigured()) {
    const [{ data: biz }, { data: svc }] = await Promise.all([
      supabase
        .from("businesses")
        .select("name, timezone")
        .eq("id", businessId)
        .maybeSingle(),
      supabase
        .from("services")
        .select("name")
        .eq("id", data.service_id)
        .maybeSingle(),
    ]);
    const tz = biz?.timezone || "Europe/Madrid";
    const start = new Date(data.starts_at);
    await sendAppointmentEmail({
      kind: "cancelled",
      to: data.customer_email,
      customerName: data.customer_name,
      businessName: biz?.name?.trim() || "Cita",
      serviceName: svc?.name ?? "Cita",
      date: calendarDateInTimeZone(start, tz),
      time: timeInTimeZone(start, tz),
      timeZone: tz,
    });
  }

  return Response.json({
    ok: true,
    appointment: { id: data.id, status: data.status },
  });
}