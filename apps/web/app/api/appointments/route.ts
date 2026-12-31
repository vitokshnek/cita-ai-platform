import { createManualAppointmentInputSchema } from "@cita/shared";
import { z } from "zod";
import { requireAdmin } from "@/lib/admin-auth";
import {
  calendarDateInTimeZone,
  loadDayAvailability,
  timeInTimeZone,
  zonedDateTime,
} from "@/lib/availability";
import {
  isEmailConfigured,
  normalizeAndValidateEmail,
  sendAppointmentEmail,
} from "@/lib/email";
import { createAdminClient } from "@/lib/supabase";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const businessIdSchema = z.string().uuid();
const ISO_DATE_REGEX = /^\d{4}-\d{2}-\d{2}$/;
const TIME_REGEX = /^([01]\d|2[0-3]):[0-5]\d$/;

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

const updateRequestSchema = z
  .object({
    businessId: z.string().uuid(),
    appointmentId: z.string().uuid(),
    action: z.literal("update"),
    serviceId: z.string().uuid(),
    date: z.string().regex(ISO_DATE_REGEX),
    time: z.string().regex(TIME_REGEX),
    status: z.enum(["confirmed", "cancelled"]),
    customerName: z.string().trim().min(2).max(120),
    customerPhone: z.string().trim().max(30).nullable().optional(),
    customerEmail: z.string().trim().max(254).nullable().optional(),
    notes: z.string().trim().max(500).nullable().optional(),
    notifyCustomer: z.boolean().optional(),
  })
  .strict();

const patchAppointmentSchema = z.union([
  cancelRequestSchema,
  anonymizeRequestSchema,
  updateRequestSchema,
]);

function isValidIsoDate(value: string): boolean {
  if (!ISO_DATE_REGEX.test(value)) return false;
  const [year, month, day] = value.split("-").map(Number);
  const parsed = new Date(Date.UTC(year, month - 1, day));
  return (
    parsed.getUTCFullYear() === year &&
    parsed.getUTCMonth() === month - 1 &&
    parsed.getUTCDate() === day
  );
}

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
      { ok: false, error: "Debes indicar un businessId UUID v\u00e1lido." },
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
      { ok: false, error: "Error de configuraci\u00f3n de Supabase." },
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
      : "Cl\u00ednica Dental";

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
      serviceId: row.service_id,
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

  return Response.json(
    {
      ok: true,
      businessName,
      timeZone,
      services: formattedServices,
      appointments: formatted,
    },
    { headers: { "Cache-Control": "no-store" } },
  );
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
      { ok: false, error: firstIssue ?? "Datos inv\u00e1lidos para crear la cita." },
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
          "El tel\u00e9fono de contacto es obligatorio y debe tener entre 9 y 15 d\u00edgitos (con prefijo + opcional).",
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
      { ok: false, error: "Error de configuraci\u00f3n de Supabase." },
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
          "Esa hora ya no est\u00e1 libre. Elige otro hueco disponible.",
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
          error: "El email indicado no tiene un formato v\u00e1lido.",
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
        serviceId: created.service_id,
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
      { ok: false, error: "Datos inv\u00e1lidos para actualizar la cita." },
      { status: 400 },
    );
  }

  let supabase;
  try {
    supabase = createAdminClient();
  } catch (error) {
    console.error("[/api/appointments] createAdminClient error:", error);
    return Response.json(
      { ok: false, error: "Error de configuraci\u00f3n de Supabase." },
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

  if ("action" in parsed.data && parsed.data.action === "update") {
    const {
      businessId,
      appointmentId,
      serviceId,
      date,
      time,
      status,
      customerName,
      customerPhone,
      customerEmail,
      notes,
      notifyCustomer,
    } = parsed.data;

    if (!isValidIsoDate(date)) {
      return Response.json(
        { ok: false, error: "La fecha indicada no es v\u00e1lida." },
        { status: 400 },
      );
    }

    const rawPhone = customerPhone?.trim() ?? "";
    let normalizedPhone: string | null = null;
    if (rawPhone) {
      normalizedPhone = normalizeAndValidateManualPhone(rawPhone);
      if (!normalizedPhone) {
        return Response.json(
          {
            ok: false,
            error:
              "El tel\u00e9fono debe tener entre 9 y 15 d\u00edgitos (prefijo + opcional) o dejarse vac\u00edo.",
          },
          { status: 400 },
        );
      }
    }

    const rawEmail = customerEmail?.trim() ?? "";
    let normalizedEmail: string | null = null;
    if (rawEmail) {
      normalizedEmail = normalizeAndValidateEmail(rawEmail);
      if (!normalizedEmail) {
        return Response.json(
          { ok: false, error: "El email indicado no tiene un formato v\u00e1lido." },
          { status: 400 },
        );
      }
    }

    const cleanNotes = notes?.trim() ? notes.trim() : null;

    const [
      { data: existing, error: existingError },
      { data: business, error: businessError },
      { data: service, error: serviceError },
    ] = await Promise.all([
      supabase
        .from("appointments")
        .select(
          "id, service_id, customer_name, customer_phone, customer_email, reminder_sent_at, notes, starts_at, ends_at, status",
        )
        .eq("id", appointmentId)
        .eq("business_id", businessId)
        .maybeSingle(),
      supabase
        .from("businesses")
        .select("name, timezone")
        .eq("id", businessId)
        .maybeSingle(),
      supabase
        .from("services")
        .select("id, name, duration_minutes")
        .eq("id", serviceId)
        .eq("business_id", businessId)
        .maybeSingle(),
    ]);

    if (existingError || businessError || serviceError) {
      console.error("[/api/appointments] PATCH update select error:", {
        existingError,
        businessError,
        serviceError,
      });
      return Response.json(
        { ok: false, error: "No se pudo consultar la cita o el servicio." },
        { status: 500 },
      );
    }

    if (!existing) {
      return Response.json(
        { ok: false, error: "La cita no existe." },
        { status: 404 },
      );
    }

    if (!service) {
      return Response.json(
        { ok: false, error: "El servicio seleccionado no pertenece a este negocio." },
        { status: 404 },
      );
    }

    const timeZone = business?.timezone || "Europe/Madrid";
    const businessName = business?.name?.trim() || "Cita";
    const prevStart = new Date(existing.starts_at);
    const prevDate = calendarDateInTimeZone(prevStart, timeZone);
    const prevTime = timeInTimeZone(prevStart, timeZone);

    const newStart = zonedDateTime(date, time, timeZone);
    if (Number.isNaN(newStart.getTime())) {
      return Response.json(
        { ok: false, error: "No se pudo interpretar la fecha u hora indicada." },
        { status: 400 },
      );
    }
    const newEnd = new Date(newStart.getTime() + service.duration_minutes * 60_000);

    const slotChanged =
      prevDate !== date || prevTime !== time || existing.service_id !== serviceId;
    const reactivated = existing.status !== "confirmed" && status === "confirmed";
    const emailChanged = (existing.customer_email ?? null) !== normalizedEmail;
    const shouldResetReminder = slotChanged || reactivated || emailChanged;

    const { data: updated, error: updateError } = await supabase
      .from("appointments")
      .update({
        service_id: serviceId,
        customer_name: customerName.trim(),
        customer_phone: normalizedPhone,
        customer_email: normalizedEmail,
        notes: cleanNotes,
        starts_at: newStart.toISOString(),
        ends_at: newEnd.toISOString(),
        status,
        ...(shouldResetReminder ? { reminder_sent_at: null } : {}),
      })
      .eq("id", appointmentId)
      .eq("business_id", businessId)
      .select(
        "id, service_id, customer_name, customer_phone, customer_email, reminder_sent_at, notes, starts_at, ends_at, status",
      )
      .single();

    if (updateError?.code === "23P01") {
      return Response.json(
        {
          ok: false,
          error:
            "Ese horario se solapa con otra cita confirmada. Elige otra hora o cancela la cita en conflicto.",
        },
        { status: 409 },
      );
    }

    if (updateError || !updated) {
      console.error("[/api/appointments] PATCH update error:", updateError);
      return Response.json(
        { ok: false, error: "No se pudo actualizar la cita." },
        { status: 500 },
      );
    }

    const updatedStart = new Date(updated.starts_at);
    const updatedEnd = new Date(updated.ends_at);
    const localDate = calendarDateInTimeZone(updatedStart, timeZone);
    const localStartTime = timeInTimeZone(updatedStart, timeZone);

    let emailSent = false;
    if (notifyCustomer && updated.customer_email && isEmailConfigured()) {
      try {
        if (updated.status === "cancelled") {
          await sendAppointmentEmail({
            kind: "cancelled",
            to: updated.customer_email,
            customerName: updated.customer_name,
            businessName,
            serviceName: service.name,
            date: localDate,
            time: localStartTime,
            timeZone,
          });
        } else if (slotChanged) {
          await sendAppointmentEmail({
            kind: "rescheduled",
            to: updated.customer_email,
            customerName: updated.customer_name,
            businessName,
            serviceName: service.name,
            date: localDate,
            time: localStartTime,
            timeZone,
            previousDate: prevDate,
            previousTime: prevTime,
          });
        } else {
          await sendAppointmentEmail({
            kind: "created",
            to: updated.customer_email,
            customerName: updated.customer_name,
            businessName,
            serviceName: service.name,
            date: localDate,
            time: localStartTime,
            timeZone,
          });
        }
        emailSent = true;
      } catch (mailError) {
        console.error("[/api/appointments] PATCH update email error:", mailError);
      }
    }

    return Response.json({
      ok: true,
      emailSent,
      appointment: {
        id: updated.id,
        serviceId: updated.service_id,
        customerName: updated.customer_name,
        customerPhone: updated.customer_phone ?? null,
        customerEmail: updated.customer_email ?? null,
        reminderSentAt: updated.reminder_sent_at ?? null,
        notes: updated.notes ?? null,
        status: updated.status,
        serviceName: service.name,
        durationMinutes: service.duration_minutes,
        date: localDate,
        startTime: localStartTime,
        endTime: timeInTimeZone(updatedEnd, timeZone),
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

export async function DELETE(request: Request) {
  const unauthorized = requireAdmin(request);
  if (unauthorized) return unauthorized;

  const { searchParams } = new URL(request.url);
  const parsedBusinessId = businessIdSchema.safeParse(
    searchParams.get("businessId"),
  );
  const parsedAppointmentId = businessIdSchema.safeParse(
    searchParams.get("appointmentId") ?? searchParams.get("id"),
  );

  if (!parsedBusinessId.success || !parsedAppointmentId.success) {
    return Response.json(
      { ok: false, error: "Debes indicar businessId y appointmentId v\u00e1lidos." },
      { status: 400 },
    );
  }

  let supabase;
  try {
    supabase = createAdminClient();
  } catch (error) {
    console.error("[/api/appointments] createAdminClient error:", error);
    return Response.json(
      { ok: false, error: "Error de configuraci\u00f3n de Supabase." },
      { status: 500 },
    );
  }

  const { data, error } = await supabase
    .from("appointments")
    .delete()
    .eq("id", parsedAppointmentId.data)
    .eq("business_id", parsedBusinessId.data)
    .select("id")
    .maybeSingle();

  if (error) {
    console.error("[/api/appointments] DELETE error:", error);
    return Response.json(
      { ok: false, error: "No se pudo eliminar la cita." },
      { status: 500 },
    );
  }

  if (!data) {
    return Response.json(
      { ok: false, error: "La cita no existe o ya fue eliminada." },
      { status: 404 },
    );
  }

  return Response.json({ ok: true, deletedId: data.id });
}