
import { z } from "zod";
import { requireAdmin } from "@/lib/admin-auth";
import { calendarDateInTimeZone } from "@/lib/availability";
import { createAdminClient } from "@/lib/supabase";

export const runtime = "nodejs";

const businessIdSchema = z.string().uuid();

const cancelRequestSchema = z.object({
  businessId: z.string().uuid(),
  appointmentId: z.string().uuid(),
  status: z.enum(["cancelled"]),
});

function timeInTimeZone(date: Date, timeZone: string): string {
  const parts = new Intl.DateTimeFormat("en-GB", {
    timeZone,
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  }).formatToParts(date);
  const hour = parts.find((part) => part.type === "hour")?.value ?? "00";
  const minute = parts.find((part) => part.type === "minute")?.value ?? "00";
  return `${hour === "24" ? "00" : hour}:${minute}`;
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
      .select("id, name, duration_minutes")
      .eq("business_id", businessId),
    supabase
      .from("appointments")
      .select(
        "id, service_id, customer_name, customer_phone, notes, starts_at, ends_at, status",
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
  for (const service of services ?? []) {
    servicesMap.set(service.id, {
      name: service.name,
      duration: service.duration_minutes,
    });
  }

  const formatted = (appointments ?? []).map((row) => {
    const start = new Date(row.starts_at);
    const end = new Date(row.ends_at);
    const svc = servicesMap.get(row.service_id);
    return {
      id: row.id,
      customerName: row.customer_name,
      customerPhone: row.customer_phone ?? null,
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
    appointments: formatted,
  });
}

export async function PATCH(request: Request) {
  const unauthorized = requireAdmin(request);
  if (unauthorized) return unauthorized;

  const parsed = cancelRequestSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) {
    return Response.json(
      { ok: false, error: "Datos inválidos para actualizar la cita." },
      { status: 400 },
    );
  }

  const { businessId, appointmentId, status } = parsed.data;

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

  const { data, error } = await supabase
    .from("appointments")
    .update({ status })
    .eq("id", appointmentId)
    .eq("business_id", businessId)
    .eq("status", "confirmed")
    .select("id, status")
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

  return Response.json({ ok: true, appointment: data });
}