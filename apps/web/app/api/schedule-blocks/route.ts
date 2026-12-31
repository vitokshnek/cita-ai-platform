import {
  createScheduleBlockInputSchema,
  updateScheduleBlockInputSchema,
} from "@cita/shared";
import { z } from "zod";
import { requireAdmin } from "@/lib/admin-auth";
import {
  addDaysIso,
  calendarDateInTimeZone,
  timeInTimeZone,
  zonedDateTime,
} from "@/lib/availability";
import { createAdminClient } from "@/lib/supabase";

export const runtime = "nodejs";

const uuidSchema = z.string().uuid();

function formatScheduleBlock(
  row: {
    id: string;
    starts_at: string;
    ends_at: string;
    reason: string | null;
  },
  timeZone: string,
) {
  const start = new Date(row.starts_at);
  const end = new Date(row.ends_at);
  const startDate = calendarDateInTimeZone(start, timeZone);
  const rawEndDate = calendarDateInTimeZone(end, timeZone);
  const startTime = timeInTimeZone(start, timeZone);
  const endTime = timeInTimeZone(end, timeZone);
  const isAllDay =
    startTime === "00:00" && endTime === "00:00" && rawEndDate > startDate;
  const endDate = isAllDay ? addDaysIso(rawEndDate, -1) : rawEndDate;

  return {
    id: row.id,
    startsAt: row.starts_at,
    endsAt: row.ends_at,
    startDate,
    endDate,
    startTime,
    endTime,
    isAllDay,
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
      { ok: false, error: "Debes indicar un businessId UUID válido." },
      { status: 400 },
    );
  }

  const businessId = parsedId.data;

  let supabase;
  try {
    supabase = createAdminClient();
  } catch (error) {
    console.error("[/api/schedule-blocks] createAdminClient error:", error);
    return Response.json(
      { ok: false, error: "Error de configuración de Supabase." },
      { status: 500 },
    );
  }

  const [
    { data: business, error: businessError },
    { data: blocks, error: blocksError },
  ] = await Promise.all([
    supabase
      .from("businesses")
      .select("timezone")
      .eq("id", businessId)
      .maybeSingle(),
    supabase
      .from("schedule_blocks")
      .select("id, starts_at, ends_at, reason")
      .eq("business_id", businessId)
      .gte("ends_at", new Date().toISOString())
      .order("starts_at", { ascending: true })
      .limit(500),
  ]);

  if (businessError || blocksError) {
    console.error("[/api/schedule-blocks] GET error:", {
      businessError,
      blocksError,
    });
    return Response.json(
      { ok: false, error: "No se pudieron cargar los bloqueos de agenda." },
      { status: 500 },
    );
  }

  const timeZone = business?.timezone || "Europe/Madrid";

  return Response.json({
    ok: true,
    timeZone,
    blocks: (blocks ?? []).map((row) => formatScheduleBlock(row, timeZone)),
  });
}

export async function POST(request: Request) {
  const unauthorized = requireAdmin(request);
  if (unauthorized) return unauthorized;

  const parsed = createScheduleBlockInputSchema.safeParse(
    await request.json().catch(() => null),
  );
  if (!parsed.success) {
    const firstIssue = parsed.error.issues[0]?.message;
    return Response.json(
      {
        ok: false,
        error: firstIssue ?? "Datos inválidos para crear el bloqueo.",
      },
      { status: 400 },
    );
  }

  const { businessId, startDate, endDate, allDay, startTime, endTime, reason } =
    parsed.data;

  let supabase;
  try {
    supabase = createAdminClient();
  } catch (error) {
    console.error("[/api/schedule-blocks] createAdminClient error:", error);
    return Response.json(
      { ok: false, error: "Error de configuración de Supabase." },
      { status: 500 },
    );
  }

  const { data: business, error: businessError } = await supabase
    .from("businesses")
    .select("timezone")
    .eq("id", businessId)
    .maybeSingle();

  if (businessError) {
    console.error("[/api/schedule-blocks] business lookup error:", businessError);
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
  const startsAtDate = allDay
    ? zonedDateTime(startDate, "00:00", timeZone)
    : zonedDateTime(startDate, startTime!, timeZone);
  const endsAtDate = allDay
    ? zonedDateTime(addDaysIso(endDate ?? startDate, 1), "00:00", timeZone)
    : zonedDateTime(startDate, endTime!, timeZone);

  if (endsAtDate.getTime() <= startsAtDate.getTime()) {
    return Response.json(
      { ok: false, error: "El rango horario del bloqueo no es válido." },
      { status: 400 },
    );
  }

  if (endsAtDate.getTime() <= Date.now()) {
    return Response.json(
      { ok: false, error: "El bloqueo debe finalizar en el futuro." },
      { status: 400 },
    );
  }

  const startsAtIso = startsAtDate.toISOString();
  const endsAtIso = endsAtDate.toISOString();
  const cleanReason = reason?.trim() ? reason.trim() : null;

  const { data: conflicts, error: conflictError } = await supabase
    .from("appointments")
    .select("id, customer_name, starts_at")
    .eq("business_id", businessId)
    .eq("status", "confirmed")
    .lt("starts_at", endsAtIso)
    .gt("ends_at", startsAtIso)
    .order("starts_at", { ascending: true });

  if (conflictError) {
    console.error("[/api/schedule-blocks] conflicts check error:", conflictError);
  }

  const normalizedReason = cleanReason ?? "";
  const findExistingBlock = async () => {
    const base = () =>
      supabase
        .from("schedule_blocks")
        .select("id, starts_at, ends_at, reason")
        .eq("business_id", businessId)
        .eq("starts_at", startsAtIso)
        .eq("ends_at", endsAtIso);

    if (normalizedReason === "") {
      const byNull = await base().is("reason", null).limit(1).maybeSingle();
      if (byNull.data || byNull.error) return byNull;
      return base().eq("reason", "").limit(1).maybeSingle();
    }
    return base().eq("reason", normalizedReason).limit(1).maybeSingle();
  };

  const { data: existingBefore, error: existingBeforeError } =
    await findExistingBlock();
  if (existingBeforeError) {
    console.error(
      "[/api/schedule-blocks] duplicate check error:",
      existingBeforeError,
    );
  }
  if (existingBefore) {
    return Response.json(
      {
        ok: true,
        block: formatScheduleBlock(existingBefore, timeZone),
        conflictingAppointmentsCount: conflicts?.length ?? 0,
        deduplicated: true,
      },
      { status: 200 },
    );
  }

  const { data: created, error: insertError } = await supabase
    .from("schedule_blocks")
    .insert({
      business_id: businessId,
      starts_at: startsAtIso,
      ends_at: endsAtIso,
      reason: cleanReason,
    })
    .select("id, starts_at, ends_at, reason")
    .single();

  if (insertError?.code === "23505") {
    const { data: existingAfter } = await findExistingBlock();
    if (existingAfter) {
      return Response.json(
        {
          ok: true,
          block: formatScheduleBlock(existingAfter, timeZone),
          conflictingAppointmentsCount: conflicts?.length ?? 0,
          deduplicated: true,
        },
        { status: 200 },
      );
    }
  }

  if (insertError || !created) {
    console.error("[/api/schedule-blocks] POST error:", insertError);
    return Response.json(
      { ok: false, error: "No se pudo guardar el bloqueo de agenda." },
      { status: 500 },
    );
  }

  return Response.json(
    {
      ok: true,
      block: formatScheduleBlock(created, timeZone),
      conflictingAppointmentsCount: conflicts?.length ?? 0,
    },
    { status: 201 },
  );
}

export async function PATCH(request: Request) {
  const unauthorized = requireAdmin(request);
  if (unauthorized) return unauthorized;

  const parsed = updateScheduleBlockInputSchema.safeParse(
    await request.json().catch(() => null),
  );
  if (!parsed.success) {
    const firstIssue = parsed.error.issues[0]?.message;
    return Response.json(
      {
        ok: false,
        error: firstIssue ?? "Datos inv\u00e1lidos para actualizar el bloqueo.",
      },
      { status: 400 },
    );
  }

  const {
    businessId,
    blockId,
    startDate,
    endDate,
    allDay,
    startTime,
    endTime,
    reason,
  } = parsed.data;

  let supabase;
  try {
    supabase = createAdminClient();
  } catch (error) {
    console.error("[/api/schedule-blocks] createAdminClient error:", error);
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
    console.error("[/api/schedule-blocks] PATCH business lookup error:", businessError);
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
  const startsAtDate = allDay
    ? zonedDateTime(startDate, "00:00", timeZone)
    : zonedDateTime(startDate, startTime!, timeZone);
  const endsAtDate = allDay
    ? zonedDateTime(addDaysIso(endDate ?? startDate, 1), "00:00", timeZone)
    : zonedDateTime(startDate, endTime!, timeZone);

  if (endsAtDate.getTime() <= startsAtDate.getTime()) {
    return Response.json(
      { ok: false, error: "El rango horario del bloqueo no es v\u00e1lido." },
      { status: 400 },
    );
  }

  if (endsAtDate.getTime() <= Date.now()) {
    return Response.json(
      { ok: false, error: "El bloqueo debe finalizar en el futuro." },
      { status: 400 },
    );
  }

  const startsAtIso = startsAtDate.toISOString();
  const endsAtIso = endsAtDate.toISOString();
  const cleanReason = reason?.trim() ? reason.trim() : null;

  const { data: conflicts, error: conflictError } = await supabase
    .from("appointments")
    .select("id")
    .eq("business_id", businessId)
    .eq("status", "confirmed")
    .lt("starts_at", endsAtIso)
    .gt("ends_at", startsAtIso);

  if (conflictError) {
    console.error("[/api/schedule-blocks] PATCH conflicts check error:", conflictError);
  }

  const { data: updated, error: updateError } = await supabase
    .from("schedule_blocks")
    .update({
      starts_at: startsAtIso,
      ends_at: endsAtIso,
      reason: cleanReason,
    })
    .eq("id", blockId)
    .eq("business_id", businessId)
    .select("id, starts_at, ends_at, reason")
    .maybeSingle();

  if (updateError?.code === "23505") {
    return Response.json(
      {
        ok: false,
        error: "Ya existe un bloqueo id\u00e9ntico para esa fecha y motivo.",
      },
      { status: 409 },
    );
  }

  if (updateError) {
    console.error("[/api/schedule-blocks] PATCH error:", updateError);
    return Response.json(
      { ok: false, error: "No se pudo actualizar el bloqueo de agenda." },
      { status: 500 },
    );
  }

  if (!updated) {
    return Response.json(
      { ok: false, error: "El bloqueo no existe." },
      { status: 404 },
    );
  }

  return Response.json({
    ok: true,
    block: formatScheduleBlock(updated, timeZone),
    conflictingAppointmentsCount: conflicts?.length ?? 0,
  });
}

export async function DELETE(request: Request) {
  const unauthorized = requireAdmin(request);
  if (unauthorized) return unauthorized;

  const { searchParams } = new URL(request.url);
  const parsedBusinessId = uuidSchema.safeParse(searchParams.get("businessId"));
  const parsedId = uuidSchema.safeParse(searchParams.get("id"));

  if (!parsedBusinessId.success || !parsedId.success) {
    return Response.json(
      { ok: false, error: "Debes indicar businessId e id UUID válidos." },
      { status: 400 },
    );
  }

  let supabase;
  try {
    supabase = createAdminClient();
  } catch (error) {
    console.error("[/api/schedule-blocks] createAdminClient error:", error);
    return Response.json(
      { ok: false, error: "Error de configuración de Supabase." },
      { status: 500 },
    );
  }

  const { error } = await supabase
    .from("schedule_blocks")
    .delete()
    .eq("id", parsedId.data)
    .eq("business_id", parsedBusinessId.data);

  if (error) {
    console.error("[/api/schedule-blocks] DELETE error:", error);
    return Response.json(
      { ok: false, error: "No se pudo eliminar el bloqueo." },
      { status: 500 },
    );
  }

  return Response.json({ ok: true });
}