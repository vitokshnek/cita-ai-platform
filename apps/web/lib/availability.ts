import { workingHoursSchema, type Database, type WorkingHours } from "@cita/shared";
import type { SupabaseClient } from "@supabase/supabase-js";

export const SLOT_MINUTES = 30;

export type BusyInterval = {
  startsAt: string;
  endsAt: string;
};

export type DayScheduleOverride = {
  isClosed: boolean;
  openTime: string | null;
  closeTime: string | null;
  reason: string | null;
};

export type AvailableSlot = {
  startsAt: string;
  endsAt: string;
  label: string;
};

export type DayAvailabilityResult =
  | {
      ok: true;
      timeZone: string;
      weekday: string;
      isPastDate: boolean;
      durationMinutes: number;
      serviceName: string;
      slots: AvailableSlot[];
      closedReason?: string;
    }
  | {
      ok: false;
      code: "not_found" | "db_error";
      message: string;
    };

export type NextAvailableDayResult = { date: string; weekday: string; slots: AvailableSlot[]; };

export function weekdayLabelInTimeZone(date: string, timeZone: string): string {
  try { return new Intl.DateTimeFormat("es-ES", { timeZone, weekday: "long" }).format(zonedDateTime(date, "12:00", timeZone)); } catch { return ""; }
}

export function calendarDateInTimeZone(instant: Date, timeZone: string) {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(instant);
}

export function timeInTimeZone(date: Date, timeZone: string): string {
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

export function addDaysIso(date: string, days: number): string {
  const [year, month, day] = date.split("-").map(Number);
  const shifted = new Date(Date.UTC(year, month - 1, day + days));
  return shifted.toISOString().slice(0, 10);
}

export function dayBounds(date: string, timeZone: string) {
  const nextDate = addDaysIso(date, 1);
  return {
    start: zonedDateTime(date, "00:00", timeZone).toISOString(),
    end: zonedDateTime(nextDate, "00:00", timeZone).toISOString(),
  };
}

export function zonedDateTime(date: string, time: string, timeZone: string) {
  const [year, month, day] = date.split("-").map(Number);
  const [hour, minute] = time.split(":").map(Number);
  const localAsUtc = Date.UTC(year, month - 1, day, hour, minute, 0);
  let utc = localAsUtc;

  for (let attempt = 0; attempt < 3; attempt += 1) {
    const next = localAsUtc - timeZoneOffsetMs(new Date(utc), timeZone);
    if (next === utc) break;
    utc = next;
  }

  return new Date(utc);
}

export function listAvailableSlots(input: {
  date: string;
  timeZone: string;
  workingHours: unknown;
  durationMinutes: number;
  busy: BusyInterval[];
  dayOverride?: DayScheduleOverride | null;
  now?: Date;
}) {
  const now = input.now ?? new Date();
  const todayDate = calendarDateInTimeZone(now, input.timeZone);
  if (input.date < todayDate) return { slots: [] as AvailableSlot[], closedReason: "Esa fecha ya ha pasado.", isPastDate: true };
  let openMinutes: number | null = null;
  let closeMinutes: number | null = null;

  if (input.dayOverride) {
    if (input.dayOverride.isClosed) {
      const reason = input.dayOverride.reason?.trim();
      return {
        slots: [] as AvailableSlot[],
        closedReason: reason
          ? `Cerrado (${reason}).`
          : "El negocio est\u00e1 cerrado ese d\u00eda.",
      };
    }
    if (!input.dayOverride.openTime || !input.dayOverride.closeTime) {
      return {
        slots: [] as AvailableSlot[],
        closedReason: "El horario especial de ese d\u00eda no es v\u00e1lido.",
      };
    }
    openMinutes = toMinutes(input.dayOverride.openTime);
    closeMinutes = toMinutes(input.dayOverride.closeTime);
    if (openMinutes === null || closeMinutes === null || closeMinutes <= openMinutes) {
      return {
        slots: [] as AvailableSlot[],
        closedReason: "El horario especial de ese d\u00eda no es v\u00e1lido.",
      };
    }
  } else {
    const parsed = workingHoursSchema.safeParse(input.workingHours);
    if (!parsed.success) {
      return { slots: [] as AvailableSlot[], closedReason: "El horario del negocio no es v\u00e1lido." };
    }

    const weekday = new Intl.DateTimeFormat("en-US", {
      timeZone: input.timeZone,
      weekday: "long",
    })
      .format(zonedDateTime(input.date, "12:00", input.timeZone))
      .toLowerCase() as keyof WorkingHours;

    const day = parsed.data[weekday];
    if (!day || day.closed || !day.open || !day.close) {
      return { slots: [] as AvailableSlot[], closedReason: "El negocio est\u00e1 cerrado ese d\u00eda." };
    }

    openMinutes = toMinutes(day.open);
    closeMinutes = toMinutes(day.close);
    if (openMinutes === null || closeMinutes === null || closeMinutes <= openMinutes) {
      return { slots: [] as AvailableSlot[], closedReason: "El horario de ese d\u00eda no es v\u00e1lido." };
    }
  }
  const busy = input.busy.flatMap((interval) => {
    const start = new Date(interval.startsAt).getTime();
    const end = new Date(interval.endsAt).getTime();
    return Number.isNaN(start) || Number.isNaN(end) ? [] : [{ start, end }];
  });
  const nowMs = now.getTime();
  const slots: AvailableSlot[] = [];
  let hasFuture = false;

  for (
    let minute = openMinutes;
    minute + input.durationMinutes <= closeMinutes;
    minute += SLOT_MINUTES
  ) {
    const start = zonedDateTime(input.date, fromMinutes(minute), input.timeZone);
    const end = new Date(start.getTime() + input.durationMinutes * 60_000);
    if (start.getTime() <= nowMs) continue;
    hasFuture = true;

    const blocked = busy.some((interval) =>
      start.getTime() < interval.end && interval.start < end.getTime(),
    );
    if (blocked) continue;

    slots.push({
      startsAt: start.toISOString(),
      endsAt: end.toISOString(),
      label: formatLabel(start, input.timeZone),
    });
  }

  const closedReason = slots.length === 0 && !hasFuture && input.date === todayDate ? "El horario de hoy ya ha finalizado." : undefined;
  return { slots, closedReason, isPastDate: false };
}

export async function loadDayAvailability(
  supabase: SupabaseClient<Database>,
  input: {
    businessId: string;
    serviceId: string;
    date: string;
    excludeAppointmentId?: string;
    requireActiveService?: boolean;
    now?: Date;
  },
): Promise<DayAvailabilityResult> {
  const [{ data: business, error: businessError }, { data: service, error: serviceError }] =
    await Promise.all([
      supabase
        .from("businesses")
        .select("timezone, working_hours")
        .eq("id", input.businessId)
        .maybeSingle(),
      supabase
        .from("services")
        .select("name, duration_minutes, is_active")
        .eq("id", input.serviceId)
        .eq("business_id", input.businessId)
        .maybeSingle(),
    ]);

  if (businessError || serviceError) {
    console.error("[availability] loadDayAvailability context error:", {
      businessError,
      serviceError,
    });
    return {
      ok: false,
      code: "db_error",
      message: "No se pudo consultar la configuración del negocio.",
    };
  }

  if (!business) {
    return { ok: false, code: "not_found", message: "No encuentro ese negocio." };
  }
  if (!service) {
    return {
      ok: false,
      code: "not_found",
      message: "No encuentro ese servicio en el negocio.",
    };
  }
  if (input.requireActiveService && !service.is_active) {
    return {
      ok: false,
      code: "not_found",
      message: "Este servicio está desactivado y no admite nuevas reservas.",
    };
  }

  const timeZone = business.timezone || "Europe/Madrid";
  const now = input.now ?? new Date();
  const todayDate = calendarDateInTimeZone(now, timeZone);
  const weekday = weekdayLabelInTimeZone(input.date, timeZone);
  if (input.date < todayDate) {
    return { ok: true, timeZone, weekday, isPastDate: true, durationMinutes: service.duration_minutes, serviceName: service.name, slots: [], closedReason: "Esa fecha ya ha pasado." };
  }
  const day = dayBounds(input.date, timeZone);

  const [
    { data: appointments, error: appointmentsError },
    { data: blocks, error: blocksError },
    { data: overrideRow, error: overrideError },
  ] = await Promise.all([
    supabase
      .from("appointments")
      .select("id, starts_at, ends_at")
      .eq("business_id", input.businessId)
      .eq("status", "confirmed")
      .lt("starts_at", day.end)
      .gt("ends_at", day.start),
    supabase
      .from("schedule_blocks")
      .select("starts_at, ends_at, reason")
      .eq("business_id", input.businessId)
      .lt("starts_at", day.end)
      .gt("ends_at", day.start),
    supabase
      .from("schedule_overrides")
      .select("is_closed, open_time, close_time, reason")
      .eq("business_id", input.businessId)
      .eq("override_date", input.date)
      .maybeSingle(),
  ]);

  if (overrideError && isMissingRelationError(overrideError)) {
    console.error("[availability] schedule_overrides table missing:", overrideError);
  }

  if (
    appointmentsError ||
    blocksError ||
    (overrideError && !isMissingRelationError(overrideError))
  ) {
    console.error("[availability] loadDayAvailability busy error:", {
      appointmentsError,
      blocksError,
      overrideError,
    });
    return {
      ok: false,
      code: "db_error",
      message: "No se pudo consultar la agenda ni los bloqueos.",
    };
  }

  const dayOverride: DayScheduleOverride | null =
    !overrideError && overrideRow
      ? {
          isClosed: overrideRow.is_closed,
          openTime: overrideRow.open_time,
          closeTime: overrideRow.close_time,
          reason: overrideRow.reason,
        }
      : null;
  const appointmentBusy: BusyInterval[] = (appointments ?? [])
    .filter((item) => item.id !== input.excludeAppointmentId)
    .map((item) => ({ startsAt: item.starts_at, endsAt: item.ends_at }));

  const blockBusy: BusyInterval[] = (blocks ?? []).map((item) => ({
    startsAt: item.starts_at,
    endsAt: item.ends_at,
  }));

  const availability = listAvailableSlots({
    date: input.date,
    timeZone,
    workingHours: business.working_hours,
    durationMinutes: service.duration_minutes,
    busy: [...appointmentBusy, ...blockBusy],
    dayOverride,
    now,
  });

  let closedReason = availability.closedReason;

  if (availability.slots.length === 0 && !closedReason && blockBusy.length > 0) {
    const blocksOnly = listAvailableSlots({
      date: input.date,
      timeZone,
      workingHours: business.working_hours,
      durationMinutes: service.duration_minutes,
      busy: blockBusy,
      dayOverride,
      now,
    });

    if (blocksOnly.slots.length === 0) {
      const reasons = Array.from(
        new Set(
          (blocks ?? [])
            .map((b) => b.reason?.trim())
            .filter((r): r is string => Boolean(r)),
        ),
      );
      closedReason =
        reasons.length > 0
          ? `Agenda bloqueada (${reasons.join(", ")}).`
          : "La agenda está bloqueada para esa fecha.";
    }
  }

  return {
    ok: true,
    timeZone,
    weekday,
    isPastDate: false,
    durationMinutes: service.duration_minutes,
    serviceName: service.name,
    slots: availability.slots,
    closedReason,
  };
}

export async function findNextAvailableDay(
  supabase: SupabaseClient<Database>,
  input: { businessId: string; serviceId: string; fromDate: string; maxDaysAhead?: number; excludeAppointmentId?: string; requireActiveService?: boolean; now?: Date },
): Promise<NextAvailableDayResult | null> {
  const [{ data: business, error: businessError }, { data: service, error: serviceError }] = await Promise.all([
    supabase.from("businesses").select("timezone, working_hours").eq("id", input.businessId).maybeSingle(),
    supabase.from("services").select("name, duration_minutes, is_active").eq("id", input.serviceId).eq("business_id", input.businessId).maybeSingle(),
  ]);
  if (businessError || serviceError || !business || !service) return null;
  if (input.requireActiveService && !service.is_active) return null;
  const timeZone = business.timezone || "Europe/Madrid";
  const now = input.now ?? new Date();
  const todayDate = calendarDateInTimeZone(now, timeZone);
  const startDate = input.fromDate < todayDate ? todayDate : input.fromDate;
  const maxDaysAhead = Math.max(1, Math.min(input.maxDaysAhead ?? 21, 60));
  const endDateExclusive = addDaysIso(startDate, maxDaysAhead);
  const rangeStart = zonedDateTime(startDate, "00:00", timeZone).toISOString();
  const rangeEnd = zonedDateTime(endDateExclusive, "00:00", timeZone).toISOString();
  const [
    { data: appointments, error: appointmentsError },
    { data: blocks, error: blocksError },
    { data: overrideRows, error: overridesError },
  ] = await Promise.all([
    supabase.from("appointments").select("id, starts_at, ends_at").eq("business_id", input.businessId).eq("status", "confirmed").lt("starts_at", rangeEnd).gt("ends_at", rangeStart),
    supabase.from("schedule_blocks").select("starts_at, ends_at").eq("business_id", input.businessId).lt("starts_at", rangeEnd).gt("ends_at", rangeStart),
    supabase
      .from("schedule_overrides")
      .select("override_date, is_closed, open_time, close_time, reason")
      .eq("business_id", input.businessId)
      .gte("override_date", startDate)
      .lt("override_date", endDateExclusive),
  ]);
  if (overridesError && isMissingRelationError(overridesError)) {
    console.error("[availability] schedule_overrides table missing:", overridesError);
  }
  if (appointmentsError || blocksError || (overridesError && !isMissingRelationError(overridesError))) return null;
  const overridesByDate = new Map<string, DayScheduleOverride>();
  if (!overridesError) {
    for (const row of overrideRows ?? []) {
      overridesByDate.set(row.override_date, {
        isClosed: row.is_closed,
        openTime: row.open_time,
        closeTime: row.close_time,
        reason: row.reason,
      });
    }
  }  const busy: BusyInterval[] = [
    ...(appointments ?? []).filter((item) => item.id !== input.excludeAppointmentId).map((item) => ({ startsAt: item.starts_at, endsAt: item.ends_at })),
    ...(blocks ?? []).map((item) => ({ startsAt: item.starts_at, endsAt: item.ends_at })),
  ];
  for (let offset = 0; offset < maxDaysAhead; offset += 1) {
    const candidateDate = addDaysIso(startDate, offset);
    const availability = listAvailableSlots({ date: candidateDate, timeZone, workingHours: business.working_hours, durationMinutes: service.duration_minutes, busy, dayOverride: overridesByDate.get(candidateDate) ?? null, now });
    if (availability.slots.length > 0) {
      return { date: candidateDate, weekday: weekdayLabelInTimeZone(candidateDate, timeZone), slots: availability.slots };
    }
  }
  return null;
}

function isMissingRelationError(error: { code?: string | null } | null | undefined): boolean {
  return error?.code === "42P01" || error?.code === "PGRST205";
}

function timeZoneOffsetMs(instant: Date, timeZone: string) {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone,
    hourCycle: "h23",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  }).formatToParts(instant);
  const value = Object.fromEntries(
    parts.filter((part) => part.type !== "literal").map((part) => [part.type, part.value]),
  );
  const asUtc = Date.UTC(
    Number(value.year),
    Number(value.month) - 1,
    Number(value.day),
    Number(value.hour) % 24,
    Number(value.minute),
    Number(value.second),
  );
  return asUtc - instant.getTime();
}

function formatLabel(instant: Date, timeZone: string) {
  return new Intl.DateTimeFormat("en-GB", {
    timeZone,
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).format(instant);
}

function toMinutes(value: string) {
  const match = /^([01]\d|2[0-3]):([0-5]\d)$/.exec(value);
  if (!match) return null;
  return Number(match[1]) * 60 + Number(match[2]);
}

function fromMinutes(value: number) {
  const hours = Math.floor(value / 60);
  const minutes = value % 60;
  return `${String(hours).padStart(2, "0")}:${String(minutes).padStart(2, "0")}`;
}