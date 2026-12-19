import { workingHoursSchema, type WorkingHours } from "@cita/shared";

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

export function calendarDateInTimeZone(instant: Date, timeZone: string) {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(instant);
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
