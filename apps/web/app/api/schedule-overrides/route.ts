import { upsertScheduleOverrideInputSchema } from "@cita/shared";
import { z } from "zod";
import { requireAdmin } from "@/lib/admin-auth";
import {
  addDaysIso,
  calendarDateInTimeZone,
  dayBounds,
  zonedDateTime,
} from "@/lib/availability";
import { createAdminClient } from "@/lib/supabase";

export const runtime = "nodejs";

const uuidSchema = z.string().uuid();
const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

function isValidIsoDate(value: string | null): value is string {
  if (!value || !ISO_DATE_RE.test(value)) return false;
  const [y, m, d] = value.split("-").map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  return dt.toISOString().slice(0, 10) === value;
}

function isMissingTableError(error: { code?: string | null } | null | undefined): boolean {
  return error?.code === "42P01" || error?.code === "PGRST205";
}

function formatOverride(row: {
  id: string;
  override_date: string;
  is_closed: boolean;
  open_time: string | null;
  close_time: string | null;
  reason: string | null;
}) {
  return {
    id: row.id,
    overrideDate: row.override_date,
    isClosed: row.is_closed,
    openTime: row.open_time ?? null,
    closeTime: row.close_time ?? null,
    reason: row.reason ?? null,
  };
}

export async function GET(request: Request) {
  const unauthorized = requireAdmin(request);
  if (unauthorized) return unauthorized;

  const { searchParams } = new URL(request.url);
  const parsedId = uuidSchema.safeParse(searchParams.get("businessId"));
  if (!parsedId.success) {
    return Response.json(
      { ok: false, error: "Debes indicar un businessId UUID v\u00e1lido." },
      { status: 400 },
    );
  }

  let supabase;
  try {
    supabase = createAdminClient();
  } catch (error) {
    console.error("[/api/schedule-overrides] createAdminClient error:", error);
    return Response.json(
      { ok: false, error: "Error de configuraci\u00f3n de Supabase." },
      { status: 500 },
    );
  }

  const { data: business, error: businessError } = await supabase
    .from("businesses")
    .select("timezone")
    .eq("id", parsedId.data)
    .maybeSingle();

  if (businessError) {
    console.error("[/api/schedule-overrides] business error:", businessError);
    return Response.json(
      { ok: false, error: "No se pudo consultar el negocio." },
      { status: 500 },
    );
  }

  const timeZone = business?.timezone || "Europe/Madrid";
  const fromParam = searchParams.get("from");
  const toParam = searchParams.get("to");
  const fromDate = isValidIsoDate(fromParam)
    ? fromParam
    : calendarDateInTimeZone(new Date(), timeZone);
  const toDate = isValidIsoDate(toParam) ? toParam : addDaysIso(fromDate, 420);

  const { data, error } = await supabase
    .from("schedule_overrides")
    .select("id, override_date, is_closed, open_time, close_time, reason")
    .eq("business_id", parsedId.data)
    .gte("override_date", fromDate)
    .lte("override_date", toDate)
    .order("override_date", { ascending: true })
    .limit(500);

  if (error) {
    if (isMissingTableError(error)) {
      return Response.json(
        {
          ok: false,
          code: "missing_table",
          error:
            "Falta la tabla schedule_overrides en Supabase. Ejecuta supabase/migrations/0003_schedule_overrides.sql.",
        },
        { status: 503 },
      );
    }
    console.error("[/api/schedule-overrides] GET error:", error);
    return Response.json(
      { ok: false, error: "No se pudieron cargar los d\u00edas especiales." },
      { status: 500 },
    );
  }

  return Response.json({
    ok: true,
    timeZone,
    overrides: (data ?? []).map(formatOverride),
  });
}

export async function PUT(request: Request) {
  const unauthorized = requireAdmin(request);
  if (unauthorized) return unauthorized;

  const parsed = upsertScheduleOverrideInputSchema.safeParse(
    await request.json().catch(() => null),
  );
  if (!parsed.success) {
    const firstIssue = parsed.error.issues[0]?.message;
    return Response.json(
      {
        ok: false,
        error: firstIssue ?? "Datos inv\u00e1lidos para el d\u00eda especial.",
      },
      { status: 400 },
    );
  }

  const { businessId, overrideDate, isClosed, openTime, closeTime, reason } =
    parsed.data;

  let supabase;
  try {
    supabase = createAdminClient();
  } catch (error) {
    console.error("[/api/schedule-overrides] createAdminClient error:", error);
    return Response.json(
      { ok: false, error: "Error de configuraci\u00f3n de Supabase." },
      { status: 500 },
    );
  }

  const { data: business, error: businessError } = await supabase
    .from("businesses")
    .select("timezone")
    .eq("id", businessId)
    .maybeSingle();

  if (businessError) {
    console.error("[/api/schedule-overrides] PUT business error:", businessError);
    return Response.json(
      { ok: false, error: "No se pudo consultar el negocio." },
      { status: 500 },
    );
  }

  if (!business) {
    return Response.json(
      { ok: false, error: "No encuentro ese negocio." },
      { status: 404 },
    );
  }

  const timeZone = business.timezone || "Europe/Madrid";
  const todayDate = calendarDateInTimeZone(new Date(), timeZone);
  if (overrideDate < todayDate) {
    return Response.json(
      { ok: false, error: "No se pueden modificar fechas pasadas." },
      { status: 400 },
    );
  }

  const bounds = dayBounds(overrideDate, timeZone);
  const { data: appointments, error: conflictError } = await supabase
    .from("appointments")
    .select("id, starts_at, ends_at")
    .eq("business_id", businessId)
    .eq("status", "confirmed")
    .lt("starts_at", bounds.end)
    .gt("ends_at", bounds.start);

  if (conflictError) {
    console.error("[/api/schedule-overrides] conflicts check error:", conflictError);
  }

  let conflictingAppointmentsCount = 0;
  if (appointments && appointments.length > 0) {
    if (isClosed) {
      conflictingAppointmentsCount = appointments.length;
    } else {
      const openMs = zonedDateTime(overrideDate, openTime!, timeZone).getTime();
      const closeMs = zonedDateTime(overrideDate, closeTime!, timeZone).getTime();
      conflictingAppointmentsCount = appointments.filter((appt) => {
        const startMs = new Date(appt.starts_at).getTime();
        const endMs = new Date(appt.ends_at).getTime();
        return startMs < openMs || endMs > closeMs;
      }).length;
    }
  }

  const cleanReason = reason?.trim() ? reason.trim() : null;
  const { data: saved, error: upsertError } = await supabase
    .from("schedule_overrides")
    .upsert(
      {
        business_id: businessId,
        override_date: overrideDate,
        is_closed: isClosed,
        open_time: isClosed ? null : openTime!,
        close_time: isClosed ? null : closeTime!,
        reason: cleanReason,
        updated_at: new Date().toISOString(),
      },
      { onConflict: "business_id,override_date" },
    )
    .select("id, override_date, is_closed, open_time, close_time, reason")
    .single();

  if (upsertError || !saved) {
    if (isMissingTableError(upsertError)) {
      return Response.json(
        {
          ok: false,
          code: "missing_table",
          error:
            "Falta la tabla schedule_overrides en Supabase. Ejecuta supabase/migrations/0003_schedule_overrides.sql.",
        },
        { status: 503 },
      );
    }
    console.error("[/api/schedule-overrides] PUT error:", upsertError);
    return Response.json(
      { ok: false, error: "No se pudo guardar el d\u00eda especial." },
      { status: 500 },
    );
  }

  return Response.json({
    ok: true,
    override: formatOverride(saved),
    conflictingAppointmentsCount,
  });
}

export async function DELETE(request: Request) {
  const unauthorized = requireAdmin(request);
  if (unauthorized) return unauthorized;

  const { searchParams } = new URL(request.url);
  const parsedBusinessId = uuidSchema.safeParse(searchParams.get("businessId"));
  const idParam = searchParams.get("id");
  const dateParam = searchParams.get("date");

  if (!parsedBusinessId.success) {
    return Response.json(
      { ok: false, error: "Debes indicar un businessId UUID v\u00e1lido." },
      { status: 400 },
    );
  }

  const parsedId = idParam ? uuidSchema.safeParse(idParam) : null;
  if ((!parsedId || !parsedId.success) && !isValidIsoDate(dateParam)) {
    return Response.json(
      { ok: false, error: "Debes indicar un id UUID o una fecha YYYY-MM-DD v\u00e1lida." },
      { status: 400 },
    );
  }

  let supabase;
  try {
    supabase = createAdminClient();
  } catch (error) {
    console.error("[/api/schedule-overrides] createAdminClient error:", error);
    return Response.json(
      { ok: false, error: "Error de configuraci\u00f3n de Supabase." },
      { status: 500 },
    );
  }

  let query = supabase
    .from("schedule_overrides")
    .delete()
    .eq("business_id", parsedBusinessId.data);

  if (parsedId?.success) {
    query = query.eq("id", parsedId.data);
  } else if (isValidIsoDate(dateParam)) {
    query = query.eq("override_date", dateParam);
  }

  const { error } = await query;
  if (error) {
    if (isMissingTableError(error)) {
      return Response.json(
        {
          ok: false,
          code: "missing_table",
          error:
            "Falta la tabla schedule_overrides en Supabase. Ejecuta supabase/migrations/0003_schedule_overrides.sql.",
        },
        { status: 503 },
      );
    }
    console.error("[/api/schedule-overrides] DELETE error:", error);
    return Response.json(
      { ok: false, error: "No se pudo eliminar el d\u00eda especial." },
      { status: 500 },
    );
  }

  return Response.json({ ok: true });
}