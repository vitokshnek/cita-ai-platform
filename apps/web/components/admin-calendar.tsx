"use client";

import { WEEKDAYS, type Weekday } from "@cita/shared";
import { useCallback, useEffect, useMemo, useState } from "react";
import type { WorkingHoursMap } from "@/components/admin-catalog";

type ScheduleBlockItem = {
  id: string;
  startDate: string;
  endDate: string;
  startTime: string;
  endTime: string;
  isAllDay: boolean;
  reason: string | null;
};

type ScheduleOverrideItem = {
  id: string;
  overrideDate: string;
  isClosed: boolean;
  openTime: string | null;
  closeTime: string | null;
  reason: string | null;
};

type DraftBlock = {
  key: string;
  id?: string;
  startDate: string;
  endDate: string;
  startTime: string;
  endTime: string;
  isAllDay: boolean;
  reason: string;
  isNew: boolean;
  dirty: boolean;
};

type DraftOverride = {
  id?: string;
  overrideDate: string;
  isClosed: boolean;
  openTime: string;
  closeTime: string;
  reason: string;
  isNew: boolean;
  dirty: boolean;
};

type HolidayPreviewItem = {
  date: string;
  localName: string;
  name: string;
  global: boolean;
  counties: string[] | null;
  regionsLabel?: string;
};

type AdminCalendarModalProps = {
  businessId: string;
  timeZone: string;
  workingHours: WorkingHoursMap;
  open: boolean;
  onClose: () => void;
  onSaved: () => void;
  onUnauthorized: () => void;
  variant?: "modal" | "page";
};

const MONTH_NAMES_ES = [
  "Enero",
  "Febrero",
  "Marzo",
  "Abril",
  "Mayo",
  "Junio",
  "Julio",
  "Agosto",
  "Septiembre",
  "Octubre",
  "Noviembre",
  "Diciembre",
];

const WEEKDAY_HEADERS = ["L", "M", "X", "J", "V", "S", "D"];

function todayInTimeZone(timeZone: string): string {
  try {
    return new Intl.DateTimeFormat("en-CA", {
      timeZone,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    }).format(new Date());
  } catch {
    return new Date().toISOString().slice(0, 10);
  }
}

function addDaysIsoLocal(iso: string, days: number): string {
  const [y, m, d] = iso.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d + days)).toISOString().slice(0, 10);
}

function ymFromIso(iso: string): string {
  return iso.slice(0, 7);
}

function shiftYm(ym: string, deltaMonths: number): string {
  const [y, m] = ym.split("-").map(Number);
  const dt = new Date(Date.UTC(y, m - 1 + deltaMonths, 1));
  return `${dt.getUTCFullYear()}-${String(dt.getUTCMonth() + 1).padStart(2, "0")}`;
}

function daysInYm(ym: string): number {
  const [y, m] = ym.split("-").map(Number);
  return new Date(Date.UTC(y, m, 0)).getUTCDate();
}

function mondayIndexOfFirstDay(ym: string): number {
  const [y, m] = ym.split("-").map(Number);
  const dow = new Date(Date.UTC(y, m - 1, 1)).getUTCDay();
  return (dow + 6) % 7;
}

function isoDateOf(ym: string, day: number): string {
  return `${ym}-${String(day).padStart(2, "0")}`;
}

function formatMonthTitle(ym: string): string {
  const [y, m] = ym.split("-").map(Number);
  return `${MONTH_NAMES_ES[m - 1]} ${y}`;
}

function getWeekdayKey(iso: string): string {
  const [y, m, d] = iso.split("-").map(Number);
  const dow = new Date(Date.UTC(y, m - 1, d)).getUTCDay();
  const names = [
    "sunday",
    "monday",
    "tuesday",
    "wednesday",
    "thursday",
    "friday",
    "saturday",
  ];
  return names[dow];
}

function getHabitualEntry(
  workingHours: WorkingHoursMap,
  iso: string,
): { closed: true } | { closed: false; open: string; close: string } {
  const full = getWeekdayKey(iso);
  const short = full.slice(0, 3);
  const matchKey = WEEKDAYS.find((k) => {
    const low = String(k).toLowerCase();
    return low === full || low === short;
  }) as Weekday | undefined;
  const entry = matchKey ? workingHours[matchKey] : undefined;
  if (entry && !entry.closed && entry.open && entry.close) {
    return { closed: false, open: entry.open, close: entry.close };
  }
  return { closed: true };
}

function isHolidayReason(reason: string | null | undefined): boolean {
  return Boolean(reason && /^festivo/i.test(reason.trim()));
}

function makeTempKey(): string {
  return `tmp_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
}

export function AdminCalendarModal({
  businessId,
  timeZone,
  workingHours,
  open,
  onClose,
  onSaved,
  onUnauthorized,
  variant = "modal",
}: AdminCalendarModalProps) {
  const isPage = variant === "page";
  const todayIso = useMemo(() => todayInTimeZone(timeZone), [timeZone]);
  const [baseYm, setBaseYm] = useState(() => ymFromIso(todayIso));
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [missingOverridesTable, setMissingOverridesTable] = useState(false);

  const [serverBlocks, setServerBlocks] = useState<ScheduleBlockItem[]>([]);
  const [serverOverrides, setServerOverrides] = useState<
    ScheduleOverrideItem[]
  >([]);
  const [appointmentCounts, setAppointmentCounts] = useState<
    Record<string, number>
  >({});

  const [draftBlocks, setDraftBlocks] = useState<DraftBlock[]>([]);
  const [deletedBlockIds, setDeletedBlockIds] = useState<string[]>([]);
  const [draftOverrides, setDraftOverrides] = useState<
    Record<string, DraftOverride>
  >({});
  const [deletedOverrides, setDeletedOverrides] = useState<
    Record<string, { id?: string; overrideDate: string }>
  >({});

  const [interactionMode, setInteractionMode] = useState<"day" | "range">(
    "day",
  );
  const [rangeStartPick, setRangeStartPick] = useState<string | null>(null);
  const [selectedDate, setSelectedDate] = useState<string>(todayIso);
  const [confirmClose, setConfirmClose] = useState(false);

  const [dayAction, setDayAction] = useState<
    "habitual" | "override" | "block_full" | "block_partial"
  >("block_full");
  const [editingBlockKey, setEditingBlockKey] = useState<string | null>(null);
  const [formStartDate, setFormStartDate] = useState(todayIso);
  const [formEndDate, setFormEndDate] = useState(todayIso);
  const [formStartTime, setFormStartTime] = useState("13:00");
  const [formEndTime, setFormEndTime] = useState("15:00");
  const [formOpenTime, setFormOpenTime] = useState("09:00");
  const [formCloseTime, setFormCloseTime] = useState("14:00");
  const [formReason, setFormReason] = useState("");

  const currentYear = Number(todayIso.slice(0, 4));
  const [holidayYear, setHolidayYear] = useState<number>(currentYear + 1);
  const [holidayLoading, setHolidayLoading] = useState(false);
  const [holidayError, setHolidayError] = useState<string | null>(null);
  const [holidaySource, setHolidaySource] = useState<string | null>(null);
  const [holidayNotice, setHolidayNotice] = useState<string | null>(null);
  const [holidayItems, setHolidayItems] = useState<HolidayPreviewItem[]>([]);
  const [holidayRegion, setHolidayRegion] = useState("all");
  const [selectedHolidayDates, setSelectedHolidayDates] = useState<
    Record<string, boolean>
  >({});

  const months = useMemo(
    () => Array.from({ length: 12 }, (_, idx) => shiftYm(baseYm, idx)),
    [baseYm],
  );

  const fetchRangeFrom = todayIso;
  const fetchRangeTo = useMemo(() => {
    const endYm = shiftYm(baseYm, 11);
    const lastDay = isoDateOf(endYm, daysInYm(endYm));
    const minEnd = addDaysIsoLocal(todayIso, 420);
    return lastDay > minEnd ? lastDay : minEnd;
  }, [baseYm, todayIso]);

  const hydrateDrafts = useCallback(
    (blocks: ScheduleBlockItem[], overrides: ScheduleOverrideItem[]) => {
      setDraftBlocks(
        blocks.map((b) => ({
          key: `srv_${b.id}`,
          id: b.id,
          startDate: b.startDate,
          endDate: b.endDate,
          startTime: b.startTime,
          endTime: b.endTime,
          isAllDay: b.isAllDay,
          reason: b.reason ?? "",
          isNew: false,
          dirty: false,
        })),
      );
      setDeletedBlockIds([]);
      const ovMap: Record<string, DraftOverride> = {};
      for (const ov of overrides) {
        ovMap[ov.overrideDate] = {
          id: ov.id,
          overrideDate: ov.overrideDate,
          isClosed: ov.isClosed,
          openTime: ov.openTime ?? "09:00",
          closeTime: ov.closeTime ?? "14:00",
          reason: ov.reason ?? "",
          isNew: false,
          dirty: false,
        };
      }
      setDraftOverrides(ovMap);
      setDeletedOverrides({});
    },
    [],
  );

  const loadCalendarData = useCallback(
    async (resetDraft: boolean) => {
      setLoading(true);
      setError(null);
      try {
        const [blocksRes, ovRes, apptRes] = await Promise.all([
          fetch(
            `/api/schedule-blocks?businessId=${encodeURIComponent(businessId)}`,
            { cache: "no-store" },
          ),
          fetch(
            `/api/schedule-overrides?businessId=${encodeURIComponent(businessId)}&from=${encodeURIComponent(fetchRangeFrom)}&to=${encodeURIComponent(fetchRangeTo)}`,
            { cache: "no-store" },
          ),
          fetch(
            `/api/appointments?businessId=${encodeURIComponent(businessId)}`,
            { cache: "no-store" },
          ),
        ]);

        if (
          blocksRes.status === 401 ||
          ovRes.status === 401 ||
          apptRes.status === 401
        ) {
          onUnauthorized();
          return;
        }

        const blocksData = (await blocksRes.json().catch(() => null)) as {
          ok?: boolean;
          blocks?: ScheduleBlockItem[];
          error?: string;
        } | null;

        if (!blocksRes.ok || !blocksData?.ok) {
          throw new Error(
            blocksData?.error || "No se pudieron cargar los bloqueos.",
          );
        }

        const ovData = (await ovRes.json().catch(() => null)) as {
          ok?: boolean;
          code?: string;
          overrides?: ScheduleOverrideItem[];
          error?: string;
        } | null;

        let loadedOverrides: ScheduleOverrideItem[] = [];
        if (ovRes.status === 503 && ovData?.code === "missing_table") {
          setMissingOverridesTable(true);
        } else if (ovRes.ok && ovData?.ok) {
          setMissingOverridesTable(false);
          loadedOverrides = ovData.overrides ?? [];
        } else {
          throw new Error(
            ovData?.error || "No se pudieron cargar los d\u00edas especiales.",
          );
        }

        const apptData = (await apptRes.json().catch(() => null)) as {
          ok?: boolean;
          appointments?: Array<{ date: string; status: string }>;
        } | null;
        if (apptRes.ok && apptData?.ok && Array.isArray(apptData.appointments)) {
          const counts: Record<string, number> = {};
          for (const appt of apptData.appointments) {
            if (appt.status === "confirmed" && appt.date) {
              counts[appt.date] = (counts[appt.date] ?? 0) + 1;
            }
          }
          setAppointmentCounts(counts);
        }

        const loadedBlocks = blocksData.blocks ?? [];
        setServerBlocks(loadedBlocks);
        setServerOverrides(loadedOverrides);
        if (resetDraft) {
          hydrateDrafts(loadedBlocks, loadedOverrides);
        }
      } catch (err) {
        setError(
          err instanceof Error
            ? err.message
            : "Error al cargar el calendario.",
        );
      } finally {
        setLoading(false);
      }
    },
    [businessId, fetchRangeFrom, fetchRangeTo, hydrateDrafts, onUnauthorized],
  );

  useEffect(() => {
    if (!open) return;
    setNotice(null);
    setConfirmClose(false);
    void loadCalendarData(true);
  }, [open, loadCalendarData]);

  const dirtyCount = useMemo(() => {
    const newOrModBlocks = draftBlocks.filter((b) => b.isNew || b.dirty).length;
    const newOrModOv = Object.values(draftOverrides).filter(
      (o) => o.isNew || o.dirty,
    ).length;
    return (
      newOrModBlocks +
      deletedBlockIds.length +
      newOrModOv +
      Object.keys(deletedOverrides).length
    );
  }, [draftBlocks, deletedBlockIds, draftOverrides, deletedOverrides]);

  const handleAttemptClose = useCallback(() => {
    if (saving) return;
    if (dirtyCount > 0) {
      setConfirmClose(true);
      return;
    }
    onClose();
  }, [dirtyCount, onClose, saving]);

  useEffect(() => {
    if (!open) return;
    function onKeyDown(e: KeyboardEvent) {
      if (e.key === "Escape") handleAttemptClose();
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [open, handleAttemptClose]);

  const syncFormToDate = useCallback(
    (iso: string) => {
      setSelectedDate(iso);
      setEditingBlockKey(null);
      setFormStartDate(iso);
      setFormEndDate(iso);
      const ov = draftOverrides[iso];
      if (ov && !ov.isClosed) {
        setDayAction("override");
        setFormOpenTime(ov.openTime);
        setFormCloseTime(ov.closeTime);
        setFormReason(ov.reason);
      } else {
        const hab = getHabitualEntry(workingHours, iso);
        setFormOpenTime(hab.closed ? "09:00" : hab.open);
        setFormCloseTime(hab.closed ? "14:00" : hab.close);
        setFormReason("");
        setDayAction(hab.closed ? "override" : "block_full");
      }
    },
    [draftOverrides, workingHours],
  );

  function handleDayClick(iso: string) {
    if (iso < todayIso) return;
    setError(null);
    setNotice(null);

    if (interactionMode === "range") {
      if (!rangeStartPick) {
        setRangeStartPick(iso);
        setSelectedDate(iso);
        setFormStartDate(iso);
        setFormEndDate(iso);
        return;
      }
      const start = rangeStartPick <= iso ? rangeStartPick : iso;
      const end = rangeStartPick <= iso ? iso : rangeStartPick;
      setRangeStartPick(null);
      setSelectedDate(start);
      setEditingBlockKey(null);
      setDayAction("block_full");
      setFormStartDate(start);
      setFormEndDate(end);
      setFormReason("Vacaciones");
      return;
    }

    syncFormToDate(iso);
  }

  function hasFullDayBlockCovering(iso: string): boolean {
    return draftBlocks.some(
      (b) => b.isAllDay && b.startDate <= iso && b.endDate >= iso,
    );
  }

  function blocksForDate(iso: string): DraftBlock[] {
    return draftBlocks.filter((b) => b.startDate <= iso && b.endDate >= iso);
  }

  function handleApplyDayForm() {
    setError(null);
    setNotice(null);

    if (dayAction === "habitual") {
      const existing = draftOverrides[selectedDate];
      if (!existing) {
        setNotice(
          `${selectedDate} ya sigue el horario habitual (no hay horario especial que quitar).`,
        );
        return;
      }
      setDraftOverrides((prev) => {
        const next = { ...prev };
        delete next[selectedDate];
        return next;
      });
      if (!existing.isNew) {
        setDeletedOverrides((prev) => ({
          ...prev,
          [selectedDate]: { id: existing.id, overrideDate: selectedDate },
        }));
      }
      setNotice(
        `Borrador actualizado: ${selectedDate} vuelve al horario habitual. Pulsa Guardar cambios.`,
      );
      return;
    }

    if (dayAction === "override") {
      if (missingOverridesTable) {
        setError(
          "Primero ejecuta supabase/migrations/0003_schedule_overrides.sql en Supabase.",
        );
        return;
      }
      if (!formOpenTime || !formCloseTime || formCloseTime <= formOpenTime) {
        setError("La hora de cierre debe ser posterior a la de apertura.");
        return;
      }
      const prevOv = draftOverrides[selectedDate];
      const serverMatch = serverOverrides.find(
        (s) => s.overrideDate === selectedDate,
      );
      setDraftOverrides((prev) => ({
        ...prev,
        [selectedDate]: {
          id: prevOv?.id ?? serverMatch?.id,
          overrideDate: selectedDate,
          isClosed: false,
          openTime: formOpenTime,
          closeTime: formCloseTime,
          reason: formReason.trim().slice(0, 200),
          isNew: !serverMatch,
          dirty: true,
        },
      }));
      setDeletedOverrides((prev) => {
        if (!prev[selectedDate]) return prev;
        const next = { ...prev };
        delete next[selectedDate];
        return next;
      });
      setNotice(
        `Borrador: horario especial ${formOpenTime}\u2013${formCloseTime} el ${selectedDate}.`,
      );
      return;
    }

    const isAllDay = dayAction === "block_full";
    const sDate = formStartDate;
    const eDate = isAllDay ? (formEndDate >= sDate ? formEndDate : sDate) : sDate;
    if (eDate < todayIso) {
      setError("El bloqueo debe finalizar hoy o en el futuro.");
      return;
    }
    if (!isAllDay && (!formStartTime || !formEndTime || formEndTime <= formStartTime)) {
      setError("La hora de fin debe ser posterior a la de inicio.");
      return;
    }

    if (editingBlockKey) {
      setDraftBlocks((prev) =>
        prev.map((b) =>
          b.key === editingBlockKey
            ? {
                ...b,
                startDate: sDate,
                endDate: eDate,
                isAllDay,
                startTime: isAllDay ? "00:00" : formStartTime,
                endTime: isAllDay ? "00:00" : formEndTime,
                reason: formReason.trim().slice(0, 200),
                dirty: true,
              }
            : b,
        ),
      );
      setEditingBlockKey(null);
      setNotice("Borrador: bloqueo modificado. Pulsa Guardar cambios.");
    } else {
      setDraftBlocks((prev) => [
        ...prev,
        {
          key: makeTempKey(),
          startDate: sDate,
          endDate: eDate,
          isAllDay,
          startTime: isAllDay ? "00:00" : formStartTime,
          endTime: isAllDay ? "00:00" : formEndTime,
          reason: formReason.trim().slice(0, 200),
          isNew: true,
          dirty: true,
        },
      ]);
      setNotice(
        isAllDay
          ? `Borrador: bloqueo del ${sDate} al ${eDate}. Pulsa Guardar cambios.`
          : `Borrador: pausa parcial ${formStartTime}\u2013${formEndTime} el ${sDate}.`,
      );
    }
  }

  function handleRemoveBlock(block: DraftBlock) {
    setDraftBlocks((prev) => prev.filter((b) => b.key !== block.key));
    if (!block.isNew && block.id) {
      setDeletedBlockIds((prev) =>
        prev.includes(block.id!) ? prev : [...prev, block.id!],
      );
    }
    if (editingBlockKey === block.key) {
      setEditingBlockKey(null);
    }
  }

  function handleEditBlock(block: DraftBlock) {
    setEditingBlockKey(block.key);
    setDayAction(block.isAllDay ? "block_full" : "block_partial");
    setFormStartDate(block.startDate);
    setFormEndDate(block.endDate);
    setFormStartTime(block.isAllDay ? "13:00" : block.startTime);
    setFormEndTime(block.isAllDay ? "15:00" : block.endTime);
    setFormReason(block.reason);
  }

  async function handleLoadHolidays() {
    setHolidayLoading(true);
    setHolidayError(null);
    setHolidayNotice(null);
    setHolidaySource(null);
    try {
      const res = await fetch(`/api/holidays?year=${holidayYear}`, {
        cache: "no-store",
      });
      if (res.status === 401) {
        onUnauthorized();
        return;
      }
      const data = (await res.json().catch(() => null)) as {
        ok?: boolean;
        source?: string;
        notice?: string;
        holidays?: HolidayPreviewItem[];
        error?: string;
      } | null;
      if (!res.ok || !data?.ok) {
        throw new Error(data?.error || "No se pudieron obtener los festivos.");
      }
      const items = data.holidays ?? [];
      setHolidayItems(items);
      setHolidaySource(data.source ?? null);
      setHolidayNotice(data.notice ?? null);
      setHolidayRegion("all");
      const defaults: Record<string, boolean> = {};
      for (const h of items) {
        const hab = getHabitualEntry(workingHours, h.date);
        const isFuture = h.date >= todayIso;
        const alreadyBlocked = hasFullDayBlockCovering(h.date);
        defaults[h.date] = isFuture && !alreadyBlocked && !hab.closed && h.global;
      }
      setSelectedHolidayDates(defaults);
    } catch (err) {
      setHolidayError(
        err instanceof Error ? err.message : "Error cargando festivos.",
      );
    } finally {
      setHolidayLoading(false);
    }
  }

  const availableRegionCodes = useMemo(() => {
    const codes = new Set<string>();
    for (const h of holidayItems) {
      for (const c of h.counties ?? []) codes.add(c);
    }
    return Array.from(codes).sort();
  }, [holidayItems]);

  const filteredHolidays = useMemo(() => {
    return holidayItems.filter((h) => {
      if (holidayRegion === "all") return true;
      if (holidayRegion === "global") return h.global;
      return h.global || Boolean(h.counties?.includes(holidayRegion));
    });
  }, [holidayItems, holidayRegion]);

  function handleAddSelectedHolidaysToDraft() {
    let added = 0;
    let skipped = 0;
    const toAdd: DraftBlock[] = [];
    const addedDates = new Set<string>();
    for (const h of filteredHolidays) {
      if (!selectedHolidayDates[h.date]) continue;
      if (
        h.date < todayIso ||
        hasFullDayBlockCovering(h.date) ||
        addedDates.has(h.date)
      ) {
        skipped += 1;
        continue;
      }
      addedDates.add(h.date);
      toAdd.push({
        key: makeTempKey(),
        startDate: h.date,
        endDate: h.date,
        isAllDay: true,
        startTime: "00:00",
        endTime: "00:00",
        reason: `Festivo: ${h.localName}`.slice(0, 200),
        isNew: true,
        dirty: true,
      });
      added += 1;
    }
    if (toAdd.length > 0) {
      setDraftBlocks((prev) => [...prev, ...toAdd]);
    }
    setNotice(
      `Festivos a\u00f1adidos al borrador: ${added}${skipped > 0 ? ` (omitidos por existir o ser pasados: ${skipped})` : ""}. Pulsa Guardar cambios.`,
    );
  }

  async function handleSaveChanges() {
    if (saving || dirtyCount === 0) return;
    setSaving(true);
    setError(null);
    setNotice(null);

    let createdCount = 0;
    let updatedCount = 0;
    let deletedCount = 0;
    let totalConflicts = 0;
    const errors: string[] = [];

    const succeededDelOv: string[] = [];
    for (const [dateKey, target] of Object.entries(deletedOverrides)) {
      const qs = target.id
        ? `businessId=${encodeURIComponent(businessId)}&id=${encodeURIComponent(target.id)}`
        : `businessId=${encodeURIComponent(businessId)}&date=${encodeURIComponent(target.overrideDate)}`;
      try {
        const res = await fetch(`/api/schedule-overrides?${qs}`, {
          method: "DELETE",
        });
        if (res.status === 401) {
          onUnauthorized();
          setSaving(false);
          return;
        }
        const data = (await res.json().catch(() => null)) as {
          ok?: boolean;
          error?: string;
        } | null;
        if (!res.ok || !data?.ok) {
          errors.push(
            `Eliminar d\u00eda especial ${dateKey}: ${data?.error || res.status}`,
          );
        } else {
          succeededDelOv.push(dateKey);
          deletedCount += 1;
        }
      } catch {
        errors.push(`Eliminar d\u00eda especial ${dateKey}: error de red`);
      }
    }

    const succeededDelBlocks: string[] = [];
    for (const id of deletedBlockIds) {
      try {
        const res = await fetch(
          `/api/schedule-blocks?businessId=${encodeURIComponent(businessId)}&id=${encodeURIComponent(id)}`,
          { method: "DELETE" },
        );
        if (res.status === 401) {
          onUnauthorized();
          setSaving(false);
          return;
        }
        const data = (await res.json().catch(() => null)) as {
          ok?: boolean;
          error?: string;
        } | null;
        if (!res.ok || !data?.ok) {
          errors.push(`Eliminar bloqueo: ${data?.error || res.status}`);
        } else {
          succeededDelBlocks.push(id);
          deletedCount += 1;
        }
      } catch {
        errors.push("Eliminar bloqueo: error de red");
      }
    }

    const succeededOvUpserts: string[] = [];
    for (const ov of Object.values(draftOverrides)) {
      if (!ov.isNew && !ov.dirty) continue;
      try {
        const res = await fetch("/api/schedule-overrides", {
          method: "PUT",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            businessId,
            overrideDate: ov.overrideDate,
            isClosed: ov.isClosed,
            openTime: ov.isClosed ? undefined : ov.openTime,
            closeTime: ov.isClosed ? undefined : ov.closeTime,
            reason: ov.reason || undefined,
          }),
        });
        if (res.status === 401) {
          onUnauthorized();
          setSaving(false);
          return;
        }
        const data = (await res.json().catch(() => null)) as {
          ok?: boolean;
          conflictingAppointmentsCount?: number;
          error?: string;
        } | null;
        if (!res.ok || !data?.ok) {
          errors.push(
            `D\u00eda especial ${ov.overrideDate}: ${data?.error || res.status}`,
          );
        } else {
          succeededOvUpserts.push(ov.overrideDate);
          totalConflicts += data.conflictingAppointmentsCount ?? 0;
          if (ov.isNew) createdCount += 1;
          else updatedCount += 1;
        }
      } catch {
        errors.push(`D\u00eda especial ${ov.overrideDate}: error de red`);
      }
    }

    const succeededBlockKeys: string[] = [];
    for (const b of draftBlocks) {
      if (!b.isNew && !b.dirty) continue;
      try {
        const res = await fetch("/api/schedule-blocks", {
          method: b.isNew ? "POST" : "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(
            b.isNew
              ? {
                  businessId,
                  startDate: b.startDate,
                  endDate: b.isAllDay ? b.endDate : undefined,
                  allDay: b.isAllDay,
                  startTime: b.isAllDay ? undefined : b.startTime,
                  endTime: b.isAllDay ? undefined : b.endTime,
                  reason: b.reason || undefined,
                }
              : {
                  businessId,
                  blockId: b.id,
                  startDate: b.startDate,
                  endDate: b.isAllDay ? b.endDate : undefined,
                  allDay: b.isAllDay,
                  startTime: b.isAllDay ? undefined : b.startTime,
                  endTime: b.isAllDay ? undefined : b.endTime,
                  reason: b.reason || undefined,
                },
          ),
        });
        if (res.status === 401) {
          onUnauthorized();
          setSaving(false);
          return;
        }
        const data = (await res.json().catch(() => null)) as {
          ok?: boolean;
          conflictingAppointmentsCount?: number;
          error?: string;
        } | null;
        if (!res.ok || !data?.ok) {
          errors.push(`Bloqueo ${b.startDate}: ${data?.error || res.status}`);
        } else {
          succeededBlockKeys.push(b.key);
          totalConflicts += data.conflictingAppointmentsCount ?? 0;
          if (b.isNew) createdCount += 1;
          else updatedCount += 1;
        }
      } catch {
        errors.push(`Bloqueo ${b.startDate}: error de red`);
      }
    }

    const totalSaved = createdCount + updatedCount + deletedCount;

    if (errors.length === 0) {
      await loadCalendarData(true);
      setNotice(
        `Cambios guardados: ${createdCount} creados, ${updatedCount} actualizados, ${deletedCount} eliminados.${totalConflicts > 0 ? ` Atenci\u00f3n: ${totalConflicts} cita(s) confirmada(s) coinciden con fechas cerradas o reducidas.` : ""}`,
      );
      if (totalSaved > 0) onSaved();
    } else {
      if (succeededDelOv.length > 0) {
        setDeletedOverrides((prev) => {
          const next = { ...prev };
          for (const k of succeededDelOv) delete next[k];
          return next;
        });
      }
      if (succeededDelBlocks.length > 0) {
        setDeletedBlockIds((prev) =>
          prev.filter((id) => !succeededDelBlocks.includes(id)),
        );
      }
      if (succeededOvUpserts.length > 0) {
        setDraftOverrides((prev) => {
          const next = { ...prev };
          for (const d of succeededOvUpserts) {
            if (next[d]) next[d] = { ...next[d], isNew: false, dirty: false };
          }
          return next;
        });
      }
      if (succeededBlockKeys.length > 0) {
        setDraftBlocks((prev) =>
          prev.map((b) =>
            succeededBlockKeys.includes(b.key)
              ? { ...b, isNew: false, dirty: false }
              : b,
          ),
        );
      }
      setError(`Algunos cambios fallaron: ${errors.join(" | ")}`);
      if (totalSaved > 0) {
        setNotice(
          `Se guardaron ${totalSaved} cambio(s); los fallidos siguen en borrador para reintentar.`,
        );
        onSaved();
      }
    }
    setSaving(false);
  }

  if (!open) return null;

  const selectedDayBlocks = blocksForDate(selectedDate);
  const selectedDayOverride = draftOverrides[selectedDate] ?? null;
  const selectedDayHabitual = getHabitualEntry(workingHours, selectedDate);
  const selectedDayAppts = appointmentCounts[selectedDate] ?? 0;
  const selectedDayConflict =
    selectedDayBlocks.some((b) => b.isAllDay) &&
    Boolean(selectedDayOverride && !selectedDayOverride.isClosed);

  const inputStyle = {
    width: "100%",
    boxSizing: "border-box" as const,
    fontSize: "12px",
    padding: "6px 8px",
    borderRadius: "7px",
    border: "1px solid #cbd5e1",
    backgroundColor: "#ffffff",
    color: "#0f172a",
    fontFamily: "inherit",
  };

  return (
    <div
      onClick={isPage ? undefined : handleAttemptClose}
      style={
        isPage
          ? { width: "100%" }
          : {
              position: "fixed",
              inset: 0,
              zIndex: 60,
              backgroundColor: "rgba(15, 23, 42, 0.58)",
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
              padding: "16px",
            }
      }
    >
      <div
        onClick={isPage ? undefined : (e) => e.stopPropagation()}
        style={
          isPage
            ? {
                width: "100%",
                minHeight: "calc(100vh - 180px)",
                backgroundColor: "#ffffff",
                borderRadius: "14px",
                border: "1px solid #e2e8f0",
                boxShadow: "0 1px 3px rgba(15, 23, 42, 0.06)",
                display: "flex",
                flexDirection: "column",
                overflow: "hidden",
              }
            : {
                width: "min(1320px, 100%)",
                maxHeight: "92vh",
                backgroundColor: "#ffffff",
                borderRadius: "16px",
                border: "1px solid #cbd5e1",
                boxShadow: "0 24px 60px rgba(15, 23, 42, 0.28)",
                display: "flex",
                flexDirection: "column",
                overflow: "hidden",
              }
        }
      >
        <header
          style={{
            padding: "12px 16px",
            borderBottom: "1px solid #e2e8f0",
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
            flexWrap: "wrap",
            gap: "10px",
            backgroundColor: "#f8fafc",
          }}
        >
          <div>
            {isPage && (
              <button
                type="button"
                onClick={handleAttemptClose}
                style={{
                  fontSize: "12px",
                  fontWeight: 600,
                  padding: "4px 10px",
                  marginBottom: "6px",
                  borderRadius: "7px",
                  border: "1px solid #cbd5e1",
                  backgroundColor: "#ffffff",
                  color: "#0f172a",
                  cursor: "pointer",
                }}
              >
                &larr; Volver a Horario semanal
              </button>
            )}
            <div style={{ fontSize: "16px", fontWeight: 700, color: "#0f172a" }}>
              Calendario anual ({timeZone})
            </div>
            <div style={{ fontSize: "11px", color: "#64748b" }}>
              {formatMonthTitle(months[0])} &ndash;{" "}
              {formatMonthTitle(months[months.length - 1])} &middot; Pulsa un
              d&iacute;a futuro para abrir, ajustar horas o bloquear vacaciones
            </div>
          </div>

          <div
            style={{
              display: "flex",
              alignItems: "center",
              gap: "6px",
              flexWrap: "wrap",
            }}
          >
            <button
              type="button"
              onClick={() => {
                setInteractionMode("day");
                setRangeStartPick(null);
              }}
              style={{
                fontSize: "12px",
                fontWeight: 600,
                padding: "5px 10px",
                borderRadius: "7px",
                border: "1px solid #cbd5e1",
                backgroundColor:
                  interactionMode === "day" ? "#0f172a" : "#ffffff",
                color: interactionMode === "day" ? "#ffffff" : "#334155",
                cursor: "pointer",
              }}
            >
              Editar d&iacute;a
            </button>
            <button
              type="button"
              onClick={() => {
                setInteractionMode("range");
                setRangeStartPick(null);
              }}
              style={{
                fontSize: "12px",
                fontWeight: 600,
                padding: "5px 10px",
                borderRadius: "7px",
                border: "1px solid #cbd5e1",
                backgroundColor:
                  interactionMode === "range" ? "#dc2626" : "#ffffff",
                color: interactionMode === "range" ? "#ffffff" : "#334155",
                cursor: "pointer",
              }}
            >
              Rango vacaciones
            </button>
            <button
              type="button"
              onClick={() => setBaseYm((ym) => shiftYm(ym, -6))}
              style={{
                fontSize: "12px",
                padding: "5px 9px",
                borderRadius: "7px",
                border: "1px solid #cbd5e1",
                backgroundColor: "#ffffff",
                cursor: "pointer",
              }}
            >
              &larr; 6m
            </button>
            <button
              type="button"
              onClick={() => setBaseYm(ymFromIso(todayIso))}
              style={{
                fontSize: "12px",
                padding: "5px 9px",
                borderRadius: "7px",
                border: "1px solid #cbd5e1",
                backgroundColor: "#ffffff",
                cursor: "pointer",
              }}
            >
              Hoy
            </button>
            <button
              type="button"
              onClick={() => setBaseYm((ym) => shiftYm(ym, 6))}
              style={{
                fontSize: "12px",
                padding: "5px 9px",
                borderRadius: "7px",
                border: "1px solid #cbd5e1",
                backgroundColor: "#ffffff",
                cursor: "pointer",
              }}
            >
              6m &rarr;
            </button>
            <button
              type="button"
              onClick={handleAttemptClose}
              style={{
                fontSize: "12px",
                fontWeight: 600,
                padding: "5px 10px",
                borderRadius: "7px",
                border: "1px solid #cbd5e1",
                backgroundColor: "#ffffff",
                cursor: "pointer",
              }}
            >
              Cerrar
            </button>
          </div>
        </header>

        {confirmClose && (
          <div
            style={{
              padding: "9px 16px",
              backgroundColor: "#fffbeb",
              borderBottom: "1px solid #fcd34d",
              display: "flex",
              alignItems: "center",
              justifyContent: "space-between",
              flexWrap: "wrap",
              gap: "8px",
              fontSize: "12px",
              color: "#92400e",
            }}
          >
            <span>
              Tienes {dirtyCount} cambio(s) sin guardar en el borrador.
            </span>
            <div style={{ display: "flex", gap: "8px" }}>
              <button
                type="button"
                onClick={() => setConfirmClose(false)}
                style={{
                  fontSize: "12px",
                  padding: "4px 10px",
                  borderRadius: "7px",
                  border: "1px solid #cbd5e1",
                  backgroundColor: "#ffffff",
                  cursor: "pointer",
                }}
              >
                Seguir editando
              </button>
              <button
                type="button"
                onClick={() => {
                  setConfirmClose(false);
                  onClose();
                }}
                style={{
                  fontSize: "12px",
                  fontWeight: 600,
                  padding: "4px 10px",
                  borderRadius: "7px",
                  border: "none",
                  backgroundColor: "#dc2626",
                  color: "#ffffff",
                  cursor: "pointer",
                }}
              >
                Descartar y cerrar
              </button>
            </div>
          </div>
        )}

        {missingOverridesTable && (
          <div
            style={{
              padding: "8px 16px",
              backgroundColor: "#fef2f2",
              borderBottom: "1px solid #fecaca",
              fontSize: "12px",
              color: "#b91c1c",
            }}
          >
            Falta la tabla <strong>schedule_overrides</strong> en Supabase. Los
            bloqueos y festivos funcionan ya; ejecuta{" "}
            <code>supabase/migrations/0003_schedule_overrides.sql</code> para
            habilitar aperturas especiales.
          </div>
        )}

        {error && (
          <div
            style={{
              padding: "8px 16px",
              backgroundColor: "#fef2f2",
              borderBottom: "1px solid #fecaca",
              fontSize: "12px",
              color: "#b91c1c",
            }}
          >
            {error}
          </div>
        )}
        {notice && (
          <div
            style={{
              padding: "8px 16px",
              backgroundColor: "#f0fdf4",
              borderBottom: "1px solid #bbf7d0",
              fontSize: "12px",
              color: "#166534",
            }}
          >
            {notice}
          </div>
        )}

        <div
          style={{
            flex: 1,
            overflowY: "auto",
            padding: "14px 16px",
            display: "flex",
            flexWrap: "wrap",
            gap: "16px",
            alignItems: "flex-start",
          }}
        >
          {/* Left: 12-month grid */}
          <div
            style={{
              flex: "1 1 560px",
              minWidth: 0,
              display: "flex",
              flexDirection: "column",
              gap: "12px",
            }}
          >
            <div
              style={{
                display: "flex",
                flexWrap: "wrap",
                gap: "10px",
                fontSize: "11px",
                color: "#334155",
              }}
            >
              {[
                { bg: "#f0fdf4", border: "#86efac", label: "Laborable" },
                { bg: "#fee2e2", border: "#f87171", label: "No laborable" },
                { bg: "#ffedd5", border: "#fb923c", label: "Festivo" },
              ].map((item) => (
                <span
                  key={item.label}
                  style={{ display: "flex", alignItems: "center", gap: "5px" }}
                >
                  <span
                    style={{
                      width: "12px",
                      height: "12px",
                      borderRadius: "3px",
                      backgroundColor: item.bg,
                      border: `1px solid ${item.border}`,
                      display: "inline-block",
                    }}
                  />
                  {item.label}
                </span>
              ))}
              <span style={{ display: "flex", alignItems: "center", gap: "5px" }}>
                <span
                  style={{
                    width: "8px",
                    height: "8px",
                    borderRadius: "999px",
                    backgroundColor: "#0f172a",
                    display: "inline-block",
                  }}
                />
                Citas en agenda
              </span>
              <span style={{ display: "flex", alignItems: "center", gap: "5px" }}>
                <span
                  style={{
                    width: "12px",
                    height: "12px",
                    borderRadius: "3px",
                    border: "2px dashed #7c3aed",
                    display: "inline-block",
                  }}
                />
                Borrador
              </span>
            </div>

            {interactionMode === "range" && (
              <div
                style={{
                  fontSize: "12px",
                  padding: "7px 10px",
                  borderRadius: "8px",
                  backgroundColor: "#fef2f2",
                  border: "1px solid #fca5a5",
                  color: "#991b1b",
                }}
              >
                {rangeStartPick
                  ? `Inicio seleccionado: ${rangeStartPick}. Ahora pulsa la fecha de fin del periodo de vacaciones.`
                  : "Pulsa la fecha de inicio del bloqueo o vacaciones en el calendario."}
              </div>
            )}

            {loading && serverBlocks.length === 0 ? (
              <div style={{ fontSize: "13px", color: "#64748b" }}>
                Cargando calendario...
              </div>
            ) : (
              <div
                style={{
                  display: "grid",
                  gridTemplateColumns: "repeat(auto-fill, minmax(220px, 1fr))",
                  gap: "12px",
                }}
              >
                {months.map((ym) => {
                  const totalDays = daysInYm(ym);
                  const leadingBlanks = mondayIndexOfFirstDay(ym);
                  return (
                    <div
                      key={ym}
                      style={{
                        border: "1px solid #e2e8f0",
                        borderRadius: "10px",
                        padding: "8px",
                        backgroundColor: "#f8fafc",
                      }}
                    >
                      <div
                        style={{
                          fontSize: "12px",
                          fontWeight: 700,
                          color: "#0f172a",
                          marginBottom: "6px",
                          textAlign: "center",
                        }}
                      >
                        {formatMonthTitle(ym)}
                      </div>
                      <div
                        style={{
                          display: "grid",
                          gridTemplateColumns: "repeat(7, 1fr)",
                          gap: "2px",
                          marginBottom: "3px",
                        }}
                      >
                        {WEEKDAY_HEADERS.map((h) => (
                          <div
                            key={h}
                            style={{
                              fontSize: "10px",
                              color: "#64748b",
                              textAlign: "center",
                              fontWeight: 600,
                            }}
                          >
                            {h}
                          </div>
                        ))}
                      </div>
                      <div
                        style={{
                          display: "grid",
                          gridTemplateColumns: "repeat(7, 1fr)",
                          gap: "2px",
                        }}
                      >
                        {Array.from({ length: leadingBlanks }).map((_, i) => (
                          <div key={`blank_${i}`} />
                        ))}
                        {Array.from({ length: totalDays }).map((_, idx) => {
                          const day = idx + 1;
                          const iso = isoDateOf(ym, day);
                          const isPast = iso < todayIso;
                          const isSelected = iso === selectedDate;
                          const isRangeStart = iso === rangeStartPick;
                          const dayBlocks = blocksForDate(iso);
                          const fullBlocks = dayBlocks.filter((b) => b.isAllDay);
                          const partialBlocks = dayBlocks.filter(
                            (b) => !b.isAllDay,
                          );
                          const ov = draftOverrides[iso];
                          const hab = getHabitualEntry(workingHours, iso);
                          const hasConflict =
                            fullBlocks.length > 0 && ov && !ov.isClosed;
                          const isDraftDirty =
                            dayBlocks.some((b) => b.isNew || b.dirty) ||
                            Boolean(ov && (ov.isNew || ov.dirty)) ||
                            Boolean(deletedOverrides[iso]);
                          const apptCount = appointmentCounts[iso] ?? 0;

                          let bg = "#f0fdf4";
                          let border = "#86efac";
                          let color = "#0f172a";
                          let tooltip = hab.closed
                            ? `${iso}: No laborable (descanso semanal)`
                            : `${iso}: ${hab.open}\u2013${hab.close}`;

                          if (isPast) {
                            bg = "#f8fafc";
                            border = "#e2e8f0";
                            color = "#94a3b8";
                          } else if (hasConflict) {
                            bg = "#fee2e2";
                            border = "#f87171";
                            color = "#991b1b";
                            tooltip = `${iso}: CONFLICTO (bloqueo completo + apertura especial)`;
                          } else if (fullBlocks.length > 0) {
                            const hasHoliday = fullBlocks.some((b) =>
                              isHolidayReason(b.reason),
                            );
                            bg = hasHoliday ? "#ffedd5" : "#fee2e2";
                            border = hasHoliday ? "#fb923c" : "#f87171";
                            color = hasHoliday ? "#9a3412" : "#991b1b";
                            tooltip = `${iso}: ${fullBlocks.map((b) => b.reason || "Cerrado").join(", ")}`;
                          } else if (ov) {
                            if (ov.isClosed) {
                              bg = "#fee2e2";
                              border = "#f87171";
                              color = "#991b1b";
                              tooltip = `${iso}: Cerrado (${ov.reason || "excepci\u00f3n"})`;
                            } else if (partialBlocks.length > 0) {
                              bg = "#f0fdf4";
                              border = "#86efac";
                              color = "#0f172a";
                              tooltip = `${iso}: Especial ${ov.openTime}\u2013${ov.closeTime} + pausa (${partialBlocks.map((b) => `${b.startTime}\u2013${b.endTime}`).join(", ")})`;
                            } else {
                              bg = "#f0fdf4";
                              border = "#86efac";
                              color = "#0f172a";
                              tooltip = `${iso}: Especial ${ov.openTime}\u2013${ov.closeTime}${ov.reason ? ` (${ov.reason})` : ""}`;
                            }
                          } else if (hab.closed) {
                            bg = "#fee2e2";
                            border = "#f87171";
                            color = "#991b1b";
                          } else if (partialBlocks.length > 0) {
                            bg = "#f0fdf4";
                            border = "#86efac";
                            color = "#0f172a";
                            tooltip = `${iso}: ${hab.open}\u2013${hab.close} | Pausa ${partialBlocks.map((b) => `${b.startTime}\u2013${b.endTime}`).join(", ")}`;
                          }

                          if (apptCount > 0) {
                            tooltip += ` | ${apptCount} cita(s)`;
                          }

                          return (
                            <button
                              key={iso}
                              type="button"
                              disabled={isPast}
                              title={tooltip}
                              onClick={() => handleDayClick(iso)}
                              style={{
                                position: "relative",
                                height: "26px",
                                padding: 0,
                                borderRadius: "5px",
                                border: isRangeStart
                                  ? "2px solid #dc2626"
                                  : isSelected
                                    ? "2px solid #2563eb"
                                    : isDraftDirty
                                      ? "2px dashed #7c3aed"
                                      : `1px solid ${border}`,
                                backgroundColor: bg,
                                color,
                                fontSize: "11px",
                                fontWeight:
                                  iso === todayIso || isSelected ? 700 : 500,
                                cursor: isPast ? "not-allowed" : "pointer",
                              }}
                            >
                              {day}
                              {apptCount > 0 && !isPast && (
                                <span
                                  style={{
                                    position: "absolute",
                                    top: "1px",
                                    right: "1px",
                                    width: "5px",
                                    height: "5px",
                                    borderRadius: "999px",
                                    backgroundColor: "#0f172a",
                                  }}
                                />
                              )}
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          {/* Right: Day inspector + Spain holiday loader */}
          <div
            style={{
              flex: "0 1 350px",
              minWidth: "280px",
              display: "flex",
              flexDirection: "column",
              gap: "12px",
            }}
          >
            <div
              style={{
                border: "1px solid #e2e8f0",
                borderRadius: "12px",
                padding: "12px",
                backgroundColor: "#f8fafc",
                display: "flex",
                flexDirection: "column",
                gap: "8px",
              }}
            >
              <div
                style={{
                  fontSize: "13px",
                  fontWeight: 700,
                  color: "#0f172a",
                }}
              >
                D&iacute;a seleccionado: {selectedDate}
              </div>
              <div style={{ fontSize: "11px", color: "#475569" }}>
                Habitual:{" "}
                {selectedDayHabitual.closed
                  ? "Cerrado"
                  : `${selectedDayHabitual.open}\u2013${selectedDayHabitual.close}`}
                {selectedDayAppts > 0 && (
                  <strong style={{ color: "#b45309", marginLeft: "6px" }}>
                    ({selectedDayAppts} cita(s) confirmada(s))
                  </strong>
                )}
              </div>

              {selectedDayConflict && (
                <div
                  style={{
                    fontSize: "11px",
                    padding: "6px 8px",
                    borderRadius: "7px",
                    backgroundColor: "#fef08a",
                    border: "1px solid #dc2626",
                    color: "#991b1b",
                  }}
                >
                  Conflicto: hay un bloqueo de d&iacute;a completo y una
                  apertura especial en la misma fecha. Elimina el bloqueo abajo
                  para que los huecos queden visibles.
                </div>
              )}

              <select
                value={dayAction}
                onChange={(e) => {
                  setEditingBlockKey(null);
                  setDayAction(
                    e.target.value as
                      | "habitual"
                      | "override"
                      | "block_full"
                      | "block_partial",
                  );
                }}
                style={inputStyle}
              >
                <option value="block_full">
                  Bloquear d&iacute;a / vacaciones (rango)
                </option>
                <option value="block_partial">Pausa parcial en el d&iacute;a</option>
                <option value="override">
                  Abrir o cambiar horario de este d&iacute;a
                </option>
                <option value="habitual" disabled={!selectedDayOverride}>
                  {selectedDayOverride
                    ? "Quitar horario especial (usar habitual)"
                    : "Quitar horario especial (sin horario especial)"}
                </option>
              </select>

              {dayAction === "block_full" && (
                <>
                  <div
                    style={{
                      display: "grid",
                      gridTemplateColumns: "1fr 1fr",
                      gap: "6px",
                    }}
                  >
                    <div>
                      <label style={{ fontSize: "10px", color: "#475569" }}>
                        Desde
                      </label>
                      <input
                        type="date"
                        min={todayIso}
                        value={formStartDate}
                        onChange={(e) => {
                          setFormStartDate(e.target.value);
                          if (formEndDate < e.target.value) {
                            setFormEndDate(e.target.value);
                          }
                        }}
                        style={inputStyle}
                      />
                    </div>
                    <div>
                      <label style={{ fontSize: "10px", color: "#475569" }}>
                        Hasta
                      </label>
                      <input
                        type="date"
                        min={formStartDate}
                        value={formEndDate}
                        onChange={(e) => setFormEndDate(e.target.value)}
                        style={inputStyle}
                      />
                    </div>
                  </div>
                  <input
                    type="text"
                    placeholder={"Motivo (ej: Vacaciones de verano)"}
                    value={formReason}
                    onChange={(e) => setFormReason(e.target.value)}
                    style={inputStyle}
                  />
                </>
              )}

              {dayAction === "block_partial" && (
                <>
                  <div
                    style={{
                      display: "grid",
                      gridTemplateColumns: "1fr 1fr",
                      gap: "6px",
                    }}
                  >
                    <div>
                      <label style={{ fontSize: "10px", color: "#475569" }}>
                        Inicio pausa
                      </label>
                      <input
                        type="time"
                        value={formStartTime}
                        onChange={(e) => setFormStartTime(e.target.value)}
                        style={inputStyle}
                      />
                    </div>
                    <div>
                      <label style={{ fontSize: "10px", color: "#475569" }}>
                        Fin pausa
                      </label>
                      <input
                        type="time"
                        value={formEndTime}
                        onChange={(e) => setFormEndTime(e.target.value)}
                        style={inputStyle}
                      />
                    </div>
                  </div>
                  <input
                    type="text"
                    placeholder={"Motivo (ej: Reuni\u00f3n interna)"}
                    value={formReason}
                    onChange={(e) => setFormReason(e.target.value)}
                    style={inputStyle}
                  />
                </>
              )}

              {dayAction === "override" && (
                <>
                  <div
                    style={{
                      display: "grid",
                      gridTemplateColumns: "1fr 1fr",
                      gap: "6px",
                    }}
                  >
                    <div>
                      <label style={{ fontSize: "10px", color: "#475569" }}>
                        Apertura
                      </label>
                      <input
                        type="time"
                        value={formOpenTime}
                        onChange={(e) => setFormOpenTime(e.target.value)}
                        style={inputStyle}
                      />
                    </div>
                    <div>
                      <label style={{ fontSize: "10px", color: "#475569" }}>
                        Cierre
                      </label>
                      <input
                        type="time"
                        value={formCloseTime}
                        onChange={(e) => setFormCloseTime(e.target.value)}
                        style={inputStyle}
                      />
                    </div>
                  </div>
                  <input
                    type="text"
                    placeholder={"Motivo (ej: S\u00e1bado extraordinario)"}
                    value={formReason}
                    onChange={(e) => setFormReason(e.target.value)}
                    style={inputStyle}
                  />
                </>
              )}

              <button
                type="button"
                disabled={dayAction === "habitual" && !selectedDayOverride}
                onClick={handleApplyDayForm}
                style={{
                  fontSize: "12px",
                  fontWeight: 600,
                  padding: "7px 10px",
                  borderRadius: "8px",
                  border: "none",
                  backgroundColor:
                    dayAction === "habitual" && !selectedDayOverride
                      ? "#cbd5e1"
                      : "#0f172a",
                  color:
                    dayAction === "habitual" && !selectedDayOverride
                      ? "#475569"
                      : "#ffffff",
                  cursor:
                    dayAction === "habitual" && !selectedDayOverride
                      ? "not-allowed"
                      : "pointer",
                }}
              >
                {editingBlockKey
                  ? "Actualizar bloqueo en borrador"
                  : dayAction === "habitual" && !selectedDayOverride
                    ? "Ya usa el horario habitual"
                    : "Aplicar al borrador"}
              </button>

              {selectedDayBlocks.length > 0 && (
                <div
                  style={{
                    display: "flex",
                    flexDirection: "column",
                    gap: "5px",
                    marginTop: "4px",
                  }}
                >
                  <div
                    style={{
                      fontSize: "11px",
                      fontWeight: 600,
                      color: "#334155",
                    }}
                  >
                    Bloqueos en {selectedDate}:
                  </div>
                  {selectedDayBlocks.map((b) => (
                    <div
                      key={b.key}
                      style={{
                        backgroundColor: "#ffffff",
                        border: "1px solid #e2e8f0",
                        borderRadius: "7px",
                        padding: "6px 8px",
                        fontSize: "11px",
                        display: "flex",
                        justifyContent: "space-between",
                        alignItems: "center",
                        gap: "6px",
                      }}
                    >
                      <div>
                        <div style={{ fontWeight: 600, color: "#0f172a" }}>
                          {b.reason || "Bloqueo"}
                        </div>
                        <div style={{ color: "#64748b" }}>
                          {b.isAllDay
                            ? b.startDate === b.endDate
                              ? "Todo el d\u00eda"
                              : `${b.startDate} \u2192 ${b.endDate}`
                            : `${b.startTime}\u2013${b.endTime}`}
                        </div>
                      </div>
                      <div style={{ display: "flex", gap: "4px" }}>
                        <button
                          type="button"
                          onClick={() => handleEditBlock(b)}
                          style={{
                            fontSize: "10px",
                            padding: "3px 6px",
                            borderRadius: "5px",
                            border: "1px solid #bfdbfe",
                            backgroundColor: "#eff6ff",
                            color: "#1d4ed8",
                            cursor: "pointer",
                          }}
                        >
                          Editar
                        </button>
                        <button
                          type="button"
                          onClick={() => handleRemoveBlock(b)}
                          style={{
                            fontSize: "10px",
                            padding: "3px 6px",
                            borderRadius: "5px",
                            border: "1px solid #fecaca",
                            backgroundColor: "#fef2f2",
                            color: "#b91c1c",
                            cursor: "pointer",
                          }}
                        >
                          Quitar
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>

            {/* Spain Holidays Preset */}
            <div
              style={{
                border: "1px solid #fed7aa",
                borderRadius: "12px",
                padding: "12px",
                backgroundColor: "#fff7ed",
                display: "flex",
                flexDirection: "column",
                gap: "8px",
              }}
            >
              <div
                style={{
                  fontSize: "13px",
                  fontWeight: 700,
                  color: "#9a3412",
                }}
              >
                Festivos de Espa&ntilde;a (preset)
              </div>
              <div style={{ display: "flex", gap: "6px" }}>
                <select
                  value={holidayYear}
                  onChange={(e) => setHolidayYear(Number(e.target.value))}
                  style={{ ...inputStyle, width: "100px" }}
                >
                  {[currentYear, currentYear + 1, currentYear + 2, currentYear + 3].map(
                    (yr) => (
                      <option key={yr} value={yr}>
                        {yr}
                      </option>
                    ),
                  )}
                </select>
                <button
                  type="button"
                  disabled={holidayLoading}
                  onClick={() => void handleLoadHolidays()}
                  style={{
                    flex: 1,
                    fontSize: "12px",
                    fontWeight: 600,
                    padding: "6px 10px",
                    borderRadius: "7px",
                    border: "none",
                    backgroundColor: "#ea580c",
                    color: "#ffffff",
                    cursor: holidayLoading ? "wait" : "pointer",
                  }}
                >
                  {holidayLoading ? "Cargando..." : "Previsualizar festivos"}
                </button>
              </div>

              {holidayError && (
                <div style={{ fontSize: "11px", color: "#b91c1c" }}>
                  {holidayError}
                </div>
              )}
              {holidayNotice && (
                <div style={{ fontSize: "11px", color: "#7c2d12", lineHeight: 1.35 }}>
                  {holidaySource === "boe_2027_fallback"
                    ? "[Fallback local BOE 2027] "
                    : "[Nager.Date] "}
                  {holidayNotice}{" "}
                  <a
                    href="https://administracion.gob.es"
                    target="_blank"
                    rel="noreferrer"
                    style={{ color: "#c2410c", textDecoration: "underline" }}
                  >
                    administracion.gob.es
                  </a>
                </div>
              )}

              {holidayItems.length > 0 && (
                <>
                  <select
                    value={holidayRegion}
                    onChange={(e) => setHolidayRegion(e.target.value)}
                    style={inputStyle}
                  >
                    <option value="all">Todos (nacionales y auton&oacute;micos)</option>
                    <option value="global">Solo nacionales</option>
                    {availableRegionCodes.map((code) => (
                      <option key={code} value={code}>
                        Regi&oacute;n {code}
                      </option>
                    ))}
                  </select>

                  <div
                    style={{
                      maxHeight: "190px",
                      overflowY: "auto",
                      display: "flex",
                      flexDirection: "column",
                      gap: "4px",
                      paddingRight: "2px",
                    }}
                  >
                    {filteredHolidays.map((h) => {
                      const isPast = h.date < todayIso;
                      const exists = hasFullDayBlockCovering(h.date);
                      const hab = getHabitualEntry(workingHours, h.date);
                      return (
                        <label
                          key={h.date}
                          style={{
                            display: "flex",
                            alignItems: "flex-start",
                            gap: "6px",
                            fontSize: "11px",
                            backgroundColor: "#ffffff",
                            border: "1px solid #fed7aa",
                            borderRadius: "6px",
                            padding: "5px 7px",
                            opacity: isPast || exists ? 0.6 : 1,
                          }}
                        >
                          <input
                            type="checkbox"
                            disabled={isPast || exists}
                            checked={Boolean(selectedHolidayDates[h.date])}
                            onChange={(e) =>
                              setSelectedHolidayDates((prev) => ({
                                ...prev,
                                [h.date]: e.target.checked,
                              }))
                            }
                          />
                          <div>
                            <div style={{ fontWeight: 600, color: "#0f172a" }}>
                              {h.date} &middot; {h.localName}
                            </div>
                            <div style={{ fontSize: "10px", color: "#64748b" }}>
                              {h.global ? "Nacional" : "Auton\u00f3mico"}
                              {h.regionsLabel ? ` (${h.regionsLabel})` : ""}
                              {hab.closed ? " \u00b7 Ya cerrado habitual" : ""}
                              {exists ? " \u00b7 Ya bloqueado" : ""}
                              {isPast ? " \u00b7 Pasado" : ""}
                            </div>
                          </div>
                        </label>
                      );
                    })}
                  </div>

                  <button
                    type="button"
                    onClick={handleAddSelectedHolidaysToDraft}
                    style={{
                      fontSize: "12px",
                      fontWeight: 600,
                      padding: "6px 10px",
                      borderRadius: "7px",
                      border: "none",
                      backgroundColor: "#9a3412",
                      color: "#ffffff",
                      cursor: "pointer",
                    }}
                  >
                    A&ntilde;adir seleccionados al borrador
                  </button>
                </>
              )}
            </div>
          </div>
        </div>

        <footer
          style={{
            padding: "10px 16px",
            borderTop: "1px solid #e2e8f0",
            backgroundColor: "#f8fafc",
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
            flexWrap: "wrap",
            gap: "10px",
          }}
        >
          <div style={{ fontSize: "12px", color: "#334155" }}>
            {dirtyCount > 0 ? (
              <strong style={{ color: "#6d28d9" }}>
                {dirtyCount} cambio(s) sin guardar en el borrador
              </strong>
            ) : (
              "Calendario sincronizado con la base de datos"
            )}
          </div>
          <div style={{ display: "flex", gap: "8px", flexWrap: "wrap" }}>
            <button
              type="button"
              disabled={saving || dirtyCount === 0}
              onClick={() => {
                hydrateDrafts(serverBlocks, serverOverrides);
                setNotice("Cambios del borrador descartados.");
                setError(null);
              }}
              style={{
                fontSize: "12px",
                padding: "6px 12px",
                borderRadius: "8px",
                border: "1px solid #cbd5e1",
                backgroundColor: "#ffffff",
                color: dirtyCount === 0 ? "#94a3b8" : "#334155",
                cursor: saving || dirtyCount === 0 ? "not-allowed" : "pointer",
              }}
            >
              Descartar
            </button>
            <button
              type="button"
              disabled={saving || dirtyCount === 0}
              onClick={() => void handleSaveChanges()}
              style={{
                fontSize: "12px",
                fontWeight: 600,
                padding: "6px 14px",
                borderRadius: "8px",
                border: "none",
                backgroundColor:
                  saving || dirtyCount === 0 ? "#93c5fd" : "#2563eb",
                color: "#ffffff",
                cursor: saving
                  ? "wait"
                  : dirtyCount === 0
                    ? "not-allowed"
                    : "pointer",
              }}
            >
              {saving ? "Guardando..." : "Guardar cambios"}
            </button>
          </div>
        </footer>
      </div>
    </div>
  );
}