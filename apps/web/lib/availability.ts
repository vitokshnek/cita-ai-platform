import { workingHoursSchema, type Database, type WorkingHours } from "@cita/shared";
import type { SupabaseClient } from "@supabase/supabase-js";

export const SLOT_MINUTES = 30;

export type BusyInterval = {
  startsAt: string;
  endsAt: string;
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
  now?: Date;
}) {
  const parsed = workingHoursSchema.safeParse(input.workingHours);
  if (!parsed.success) {
    return { slots: [] as AvailableSlot[], closedReason: "El horario del negocio no es válido." };
  }

  const weekday = new Intl.DateTimeFormat("en-US", {
    timeZone: input.timeZone,
    weekday: "long",
  })
    .format(zonedDateTime(input.date, "12:00", input.timeZone))
    .toLowerCase() as keyof WorkingHours;

  const day = parsed.data[weekday];
  if (!day || day.closed || !day.open || !day.close) {
    return { slots: [] as AvailableSlot[], closedReason: "El negocio está cerrado ese día." };
  }

  const openMinutes = toMinutes(day.open);
  const closeMinutes = toMinutes(day.close);
  if (openMinutes === null || closeMinutes === null || closeMinutes <= openMinutes) {
    return { slots: [] as AvailableSlot[], closedReason: "El horario de ese día no es válido." };
  }

  const busy = input.busy.flatMap((interval) => {
    const start = new Date(interval.startsAt).getTime();
    const end = new Date(interval.endsAt).getTime();
    return Number.isNaN(start) || Number.isNaN(end) ? [] : [{ start, end }];
  });
  const nowMs = (input.now ?? new Date()).getTime();
  const slots: AvailableSlot[] = [];

  for (
    let minute = openMinutes;
    minute + input.durationMinutes <= closeMinutes;
    minute += SLOT_MINUTES
  ) {
    const start = zonedDateTime(input.date, fromMinutes(minute), input.timeZone);
    const end = new Date(start.getTime() + input.durationMinutes * 60_000);
    if (start.getTime() <= nowMs) continue;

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

  return { slots, closedReason: undefined };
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
  const day = dayBounds(input.date, timeZone);

  const [
    { data: appointments, error: appointmentsError },
    { data: blocks, error: blocksError },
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
  ]);

  if (appointmentsError || blocksError) {
    console.error("[availability] loadDayAvailability busy error:", {
      appointmentsError,
      blocksError,
    });
    return {
      ok: false,
      code: "db_error",
      message: "No se pudo consultar la agenda ni los bloqueos.",
    };
  }

  const appointmentBusy: BusyInterval[] = (appointments ?? [])
    .filter((item) => item.id !== input.excludeAppointmentId)
    .map((item) => ({ startsAt: item.starts_at, endsAt: item.ends_at }));

  const blockBusy: BusyInterval[] = (blocks ?? []).map((item) => ({
    startsAt: item.starts_at,
    endsAt: item.ends_at,
  }));

  const now = input.now ?? new Date();
  const availability = listAvailableSlots({
    date: input.date,
    timeZone,
    workingHours: business.working_hours,
    durationMinutes: service.duration_minutes,
    busy: [...appointmentBusy, ...blockBusy],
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
    durationMinutes: service.duration_minutes,
    serviceName: service.name,
    slots: availability.slots,
    closedReason,
  };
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