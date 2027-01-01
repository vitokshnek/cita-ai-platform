"use client";

import { WEEKDAYS, type Weekday } from "@cita/shared";
import { useCallback, useEffect, useState, type FormEvent } from "react";
import { AdminCalendarModal } from "@/components/admin-calendar";

export type CatalogServiceItem = {
  id: string;
  name: string;
  durationMinutes: number;
  priceEur: number;
  description: string | null;
  isActive: boolean;
  createdAt: string;
};

export type WorkingDayEntry =
  | { closed: true }
  | { closed: false; open: string; close: string };

export type WorkingHoursMap = Record<Weekday, WorkingDayEntry>;

const UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const DAY_LABELS_MAP: Record<string, string> = {
  monday: "Lunes",
  tuesday: "Martes",
  wednesday: "Mi\u00e9rcoles",
  thursday: "Jueves",
  friday: "Viernes",
  saturday: "S\u00e1bado",
  sunday: "Domingo",
  mon: "Lunes",
  tue: "Martes",
  wed: "Mi\u00e9rcoles",
  thu: "Jueves",
  fri: "Viernes",
  sat: "S\u00e1bado",
  sun: "Domingo",
};

const DAY_SHORT_MAP: Record<string, string> = {
  monday: "Lun",
  tuesday: "Mar",
  wednesday: "Mi\u00e9",
  thursday: "Jue",
  friday: "Vie",
  saturday: "S\u00e1b",
  sunday: "Dom",
  mon: "Lun",
  tue: "Mar",
  wed: "Mi\u00e9",
  thu: "Jue",
  fri: "Vie",
  sat: "S\u00e1b",
  sun: "Dom",
};

function getDayLabel(day: Weekday): string {
  return DAY_LABELS_MAP[String(day).toLowerCase()] ?? String(day);
}

function getDayShort(day: Weekday): string {
  return DAY_SHORT_MAP[String(day).toLowerCase()] ?? String(day);
}

function createClosedWeek(): WorkingHoursMap {
  const result = {} as WorkingHoursMap;
  for (const day of WEEKDAYS) {
    result[day] = { closed: true };
  }
  return result;
}

function formatPrice(value: number): string {
  return `${Number(value).toFixed(2).replace(".", ",")} \u20ac`;
}

function summarizeWorkingHours(hours: WorkingHoursMap | null): string {
  if (!hours) return "Sin horario configurado";
  const groups: Array<{ start: Weekday; end: Weekday; spec: string }> = [];

  for (const day of WEEKDAYS) {
    const entry = hours[day];
    const spec =
      entry && !entry.closed ? `${entry.open}\u2013${entry.close}` : "Cerrado";
    const last = groups[groups.length - 1];
    if (last && last.spec === spec) {
      last.end = day;
    } else {
      groups.push({ start: day, end: day, spec });
    }
  }

  return groups
    .map((g) => {
      const label =
        g.start === g.end
          ? getDayShort(g.start)
          : `${getDayShort(g.start)}\u2013${getDayShort(g.end)}`;
      return `${label}: ${g.spec}`;
    })
    .join(" \u00b7 ");
}

type SyncedKnowledgeProps = {
  businessId: string;
  refreshKey: number;
  onOpenConfig: () => void;
  onUnauthorized: () => void;
};

export function AdminSyncedKnowledge({
  businessId,
  refreshKey,
  onOpenConfig,
  onUnauthorized,
}: SyncedKnowledgeProps) {
  const [services, setServices] = useState<CatalogServiceItem[]>([]);
  const [workingHours, setWorkingHours] = useState<WorkingHoursMap | null>(
    null,
  );
  const [timeZone, setTimeZone] = useState("Europe/Madrid");
  const [upcomingItems, setUpcomingItems] = useState<string[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [collapsed, setCollapsed] = useState(false);

  const loadSynced = useCallback(async () => {
    const trimmed = businessId.trim();
    if (!UUID_REGEX.test(trimmed)) return;

    setLoading(true);
    setError(null);
    try {
      const [svcRes, cfgRes, blkRes, ovRes] = await Promise.all([
        fetch(`/api/services?businessId=${encodeURIComponent(trimmed)}`, {
          cache: "no-store",
        }),
        fetch(
          `/api/business-settings?businessId=${encodeURIComponent(trimmed)}`,
          { cache: "no-store" },
        ),
        fetch(
          `/api/schedule-blocks?businessId=${encodeURIComponent(trimmed)}`,
          { cache: "no-store" },
        ),
        fetch(
          `/api/schedule-overrides?businessId=${encodeURIComponent(trimmed)}`,
          { cache: "no-store" },
        ),
      ]);

      if (
        svcRes.status === 401 ||
        cfgRes.status === 401 ||
        blkRes.status === 401 ||
        ovRes.status === 401
      ) {
        onUnauthorized();
        return;
      }

      const svcData = (await svcRes.json().catch(() => null)) as {
        ok?: boolean;
        services?: CatalogServiceItem[];
        error?: string;
      } | null;
      const cfgData = (await cfgRes.json().catch(() => null)) as {
        ok?: boolean;
        timeZone?: string;
        workingHours?: WorkingHoursMap;
        error?: string;
      } | null;

      if (!svcRes.ok || !svcData?.ok) {
        throw new Error(svcData?.error || "No se pudieron cargar los servicios.");
      }
      if (!cfgRes.ok || !cfgData?.ok) {
        throw new Error(
          cfgData?.error || "No se pudo cargar el horario del negocio.",
        );
      }

      const summary: string[] = [];
      if (blkRes.ok) {
        const blkData = (await blkRes.json().catch(() => null)) as {
          blocks?: Array<{
            startDate: string;
            endDate: string;
            isAllDay: boolean;
            startTime: string;
            endTime: string;
            reason: string | null;
          }>;
        } | null;
        for (const b of blkData?.blocks ?? []) {
          const range = b.isAllDay
            ? b.startDate === b.endDate
              ? b.startDate
              : `${b.startDate}\u2013${b.endDate}`
            : `${b.startDate} ${b.startTime}\u2013${b.endTime}`;
          summary.push(`${range}: ${b.reason || "Cerrado"}`);
        }
      }
      if (ovRes.ok) {
        const ovData = (await ovRes.json().catch(() => null)) as {
          overrides?: Array<{
            overrideDate: string;
            isClosed: boolean;
            openTime: string | null;
            closeTime: string | null;
            reason: string | null;
          }>;
        } | null;
        for (const ov of ovData?.overrides ?? []) {
          summary.push(
            ov.isClosed
              ? `${ov.overrideDate}: Cerrado${ov.reason ? ` (${ov.reason})` : ""}`
              : `${ov.overrideDate}: Especial ${ov.openTime}\u2013${ov.closeTime}${ov.reason ? ` (${ov.reason})` : ""}`,
          );
        }
      }
      summary.sort();
      setUpcomingItems(summary);

      setServices(Array.isArray(svcData.services) ? svcData.services : []);
      setWorkingHours(cfgData.workingHours ?? createClosedWeek());
      if (cfgData.timeZone) setTimeZone(cfgData.timeZone);
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : "No se pudieron cargar los datos sincronizados.",
      );
    } finally {
      setLoading(false);
    }
  }, [businessId, onUnauthorized]);

  useEffect(() => {
    void loadSynced();
  }, [loadSynced, refreshKey]);

  const activeCount = services.filter((s) => s.isActive).length;

  return (
    <div
      style={{
        border: "1px solid #bfdbfe",
        borderRadius: "10px",
        backgroundColor: "#eff6ff",
        padding: "10px 12px",
        display: "flex",
        flexDirection: "column",
        gap: "8px",
      }}
    >
      <div
        style={{
          display: "flex",
          alignItems: "center",
          justifyContent: "space-between",
          flexWrap: "wrap",
          gap: "8px",
        }}
      >
        <div>
          <div style={{ fontSize: "12px", fontWeight: 700, color: "#1e3a8a" }}>
            Datos sincronizados con el asistente ({activeCount}/{services.length}{" "}
            servicios activos)
          </div>
          <div style={{ fontSize: "11px", color: "#3b82f6" }}>
            El chat lee precios, duraci&oacute;n y horario en tiempo real desde
            Configuraci&oacute;n.
          </div>
        </div>
        <div style={{ display: "flex", gap: "6px", flexWrap: "wrap" }}>
          <button
            type="button"
            onClick={onOpenConfig}
            style={{
              fontSize: "11px",
              fontWeight: 600,
              padding: "4px 9px",
              borderRadius: "7px",
              border: "1px solid #93c5fd",
              backgroundColor: "#ffffff",
              color: "#1d4ed8",
              cursor: "pointer",
            }}
          >
            Editar en Configuraci&oacute;n
          </button>
          <button
            type="button"
            onClick={() => setCollapsed((prev) => !prev)}
            style={{
              fontSize: "11px",
              padding: "4px 8px",
              borderRadius: "7px",
              border: "1px solid #cbd5e1",
              backgroundColor: "#ffffff",
              color: "#334155",
              cursor: "pointer",
            }}
          >
            {collapsed ? "Mostrar" : "Ocultar"}
          </button>
        </div>
      </div>

      {error && (
        <div
          style={{
            fontSize: "12px",
            color: "#b91c1c",
            backgroundColor: "#fef2f2",
            border: "1px solid #fecaca",
            borderRadius: "8px",
            padding: "6px 8px",
          }}
        >
          {error}
        </div>
      )}

      {!collapsed && (
        <>
          <div
            style={{
              backgroundColor: "#ffffff",
              border: "1px solid #dbeafe",
              borderRadius: "8px",
              padding: "8px 10px",
              fontSize: "12px",
              color: "#1e293b",
              lineHeight: 1.45,
            }}
          >
            <strong style={{ color: "#0f172a" }}>Horario ({timeZone}):</strong>{" "}
            {loading && !workingHours
              ? "Cargando..."
              : summarizeWorkingHours(workingHours)}
            {upcomingItems.length > 0 && (
              <div
                style={{
                  marginTop: "6px",
                  paddingTop: "6px",
                  borderTop: "1px solid #e2e8f0",
                  fontSize: "11px",
                  color: "#475569",
                }}
              >
                <strong style={{ color: "#0f172a" }}>
                  Calendario especial ({upcomingItems.length}):
                </strong>{" "}
                {upcomingItems.slice(0, 4).join(" \u00b7 ")}
                {upcomingItems.length > 4
                  ? ` \u00b7 +${upcomingItems.length - 4} m\u00e1s`
                  : ""}
              </div>
            )}
          </div>

          <div style={{ display: "flex", flexDirection: "column", gap: "6px" }}>
            {loading && services.length === 0 && (
              <div style={{ fontSize: "12px", color: "#64748b" }}>
                Cargando servicios...
              </div>
            )}
            {!loading && services.length === 0 && (
              <div style={{ fontSize: "12px", color: "#64748b" }}>
                No hay servicios configurados en la base de datos.
              </div>
            )}
            {services.map((svc) => (
              <div
                key={svc.id}
                style={{
                  backgroundColor: "#ffffff",
                  border: "1px solid #dbeafe",
                  borderRadius: "8px",
                  padding: "8px 10px",
                  opacity: svc.isActive ? 1 : 0.65,
                }}
              >
                <div
                  style={{
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "space-between",
                    gap: "8px",
                    flexWrap: "wrap",
                  }}
                >
                  <div
                    style={{
                      fontSize: "12px",
                      fontWeight: 700,
                      color: "#0f172a",
                      display: "flex",
                      alignItems: "center",
                      gap: "6px",
                      flexWrap: "wrap",
                    }}
                  >
                    <span>{svc.name}</span>
                    {!svc.isActive && (
                      <span
                        style={{
                          fontSize: "10px",
                          fontWeight: 600,
                          padding: "1px 6px",
                          borderRadius: "999px",
                          backgroundColor: "#f1f5f9",
                          color: "#64748b",
                          border: "1px solid #cbd5e1",
                        }}
                      >
                        Inactivo
                      </span>
                    )}
                  </div>
                  <div
                    style={{
                      fontSize: "12px",
                      fontWeight: 700,
                      color: "#1d4ed8",
                      whiteSpace: "nowrap",
                    }}
                  >
                    {svc.durationMinutes} min &middot; {formatPrice(svc.priceEur)}
                  </div>
                </div>
                {svc.description && (
                  <div
                    style={{
                      marginTop: "3px",
                      fontSize: "11px",
                      color: "#475569",
                      lineHeight: 1.4,
                    }}
                  >
                    {svc.description}
                  </div>
                )}
              </div>
            ))}
          </div>
        </>
      )}
    </div>
  );
}

type CatalogConfigProps = {
  businessId: string;
  refreshKey: number;
  onCatalogChanged: () => void;
  onUnauthorized: () => void;
  mode?: "all" | "services" | "schedule" | "calendar";
  onOpenCalendarPage?: () => void;
  onCloseCalendarPage?: () => void;
};

type ServiceDraft = {
  name: string;
  durationMinutes: string;
  priceEur: string;
  description: string;
  isActive: boolean;
};

const EMPTY_DRAFT: ServiceDraft = {
  name: "",
  durationMinutes: "30",
  priceEur: "50",
  description: "",
  isActive: true,
};

export function AdminCatalogConfig({
  businessId,
  refreshKey,
  onCatalogChanged,
  onUnauthorized,
  mode = "all",
  onOpenCalendarPage,
  onCloseCalendarPage,
}: CatalogConfigProps) {
  const [services, setServices] = useState<CatalogServiceItem[]>([]);
  const [workingHours, setWorkingHours] =
    useState<WorkingHoursMap>(createClosedWeek);
  const [timeZone, setTimeZone] = useState("Europe/Madrid");
  const [loading, setLoading] = useState(false);

  const [serviceError, setServiceError] = useState<string | null>(null);
  const [serviceNotice, setServiceNotice] = useState<string | null>(null);
  const [hoursError, setHoursError] = useState<string | null>(null);
  const [hoursNotice, setHoursNotice] = useState<string | null>(null);

  const [showNewForm, setShowNewForm] = useState(false);
  const [newDraft, setNewDraft] = useState<ServiceDraft>(EMPTY_DRAFT);
  const [creatingService, setCreatingService] = useState(false);

  const [editingServiceId, setEditingServiceId] = useState<string | null>(null);
  const [editDraft, setEditDraft] = useState<ServiceDraft>(EMPTY_DRAFT);
  const [busyServiceId, setBusyServiceId] = useState<string | null>(null);
  const [savingHours, setSavingHours] = useState(false);
  const [showCalendar, setShowCalendar] = useState(false);
  const [calendarCount, setCalendarCount] = useState<number>(0);

  const loadAll = useCallback(async () => {
    const trimmed = businessId.trim();
    if (!UUID_REGEX.test(trimmed)) return;

    setLoading(true);
    setServiceError(null);
    setHoursError(null);
    try {
      const [svcRes, cfgRes, blkRes, ovRes] = await Promise.all([
        fetch(`/api/services?businessId=${encodeURIComponent(trimmed)}`, {
          cache: "no-store",
        }),
        fetch(
          `/api/business-settings?businessId=${encodeURIComponent(trimmed)}`,
          { cache: "no-store" },
        ),
        fetch(
          `/api/schedule-blocks?businessId=${encodeURIComponent(trimmed)}`,
          { cache: "no-store" },
        ),
        fetch(
          `/api/schedule-overrides?businessId=${encodeURIComponent(trimmed)}`,
          { cache: "no-store" },
        ),
      ]);

      if (svcRes.status === 401 || cfgRes.status === 401) {
        onUnauthorized();
        return;
      }

      const svcData = (await svcRes.json().catch(() => null)) as {
        ok?: boolean;
        services?: CatalogServiceItem[];
        error?: string;
      } | null;
      const cfgData = (await cfgRes.json().catch(() => null)) as {
        ok?: boolean;
        timeZone?: string;
        workingHours?: WorkingHoursMap;
        error?: string;
      } | null;

      if (!svcRes.ok || !svcData?.ok) {
        throw new Error(svcData?.error || "No se pudieron cargar los servicios.");
      }
      if (!cfgRes.ok || !cfgData?.ok) {
        throw new Error(cfgData?.error || "No se pudo cargar el horario.");
      }

      let totalEvents = 0;
      if (blkRes.ok) {
        const blkJson = (await blkRes.json().catch(() => null)) as {
          blocks?: unknown[];
        } | null;
        totalEvents += Array.isArray(blkJson?.blocks)
          ? blkJson.blocks.length
          : 0;
      }
      if (ovRes.ok) {
        const ovJson = (await ovRes.json().catch(() => null)) as {
          overrides?: unknown[];
        } | null;
        totalEvents += Array.isArray(ovJson?.overrides)
          ? ovJson.overrides.length
          : 0;
      }
      setCalendarCount(totalEvents);
      setServices(Array.isArray(svcData.services) ? svcData.services : []);
      setWorkingHours(cfgData.workingHours ?? createClosedWeek());
      if (cfgData.timeZone) setTimeZone(cfgData.timeZone);
    } catch (err) {
      const msg =
        err instanceof Error
          ? err.message
          : "No se pudo cargar la configuraci\u00f3n.";
      setServiceError(msg);
    } finally {
      setLoading(false);
    }
  }, [businessId, onUnauthorized]);

  useEffect(() => {
    void loadAll();
  }, [loadAll, refreshKey]);

  function parseDraftNumbers(draft: ServiceDraft): {
    name: string;
    durationMinutes: number;
    priceEur: number;
    description: string;
  } | null {
    const name = draft.name.trim();
    const duration = Number.parseInt(draft.durationMinutes, 10);
    const price = Number.parseFloat(draft.priceEur.replace(",", "."));
    if (!name) {
      setServiceError("Indica el nombre del servicio.");
      return null;
    }
    if (!Number.isFinite(duration) || duration < 5 || duration > 480) {
      setServiceError("La duraci\u00f3n debe estar entre 5 y 480 minutos.");
      return null;
    }
    if (!Number.isFinite(price) || price < 0) {
      setServiceError("El precio debe ser un n\u00famero igual o superior a 0.");
      return null;
    }
    return {
      name,
      durationMinutes: duration,
      priceEur: Math.round(price * 100) / 100,
      description: draft.description.trim(),
    };
  }

  async function handleCreateService(e: FormEvent) {
    e.preventDefault();
    const trimmedBusinessId = businessId.trim();
    if (!UUID_REGEX.test(trimmedBusinessId) || creatingService) return;

    setServiceError(null);
    setServiceNotice(null);
    const parsed = parseDraftNumbers(newDraft);
    if (!parsed) return;

    setCreatingService(true);
    try {
      const res = await fetch("/api/services", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          businessId: trimmedBusinessId,
          name: parsed.name,
          durationMinutes: parsed.durationMinutes,
          priceEur: parsed.priceEur,
          description: parsed.description || undefined,
          isActive: newDraft.isActive,
        }),
      });

      if (res.status === 401) {
        onUnauthorized();
        return;
      }

      const data = (await res.json().catch(() => null)) as {
        ok?: boolean;
        service?: CatalogServiceItem;
        error?: string;
      } | null;

      if (!res.ok || !data?.ok) {
        throw new Error(data?.error || "No se pudo crear el servicio.");
      }

      setNewDraft(EMPTY_DRAFT);
      setShowNewForm(false);
      setServiceNotice("Servicio creado y sincronizado con el asistente.");
      onCatalogChanged();
    } catch (err) {
      setServiceError(
        err instanceof Error ? err.message : "No se pudo crear el servicio.",
      );
    } finally {
      setCreatingService(false);
    }
  }

  function startEditService(svc: CatalogServiceItem) {
    if (busyServiceId) return;
    setServiceError(null);
    setServiceNotice(null);
    setEditingServiceId(svc.id);
    setEditDraft({
      name: svc.name,
      durationMinutes: String(svc.durationMinutes),
      priceEur: String(svc.priceEur),
      description: svc.description ?? "",
      isActive: svc.isActive,
    });
  }

  async function handleSaveService(serviceId: string) {
    const trimmedBusinessId = businessId.trim();
    if (!UUID_REGEX.test(trimmedBusinessId) || busyServiceId) return;

    setServiceError(null);
    setServiceNotice(null);
    const parsed = parseDraftNumbers(editDraft);
    if (!parsed) return;

    setBusyServiceId(serviceId);
    try {
      const res = await fetch("/api/services", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          businessId: trimmedBusinessId,
          serviceId,
          name: parsed.name,
          durationMinutes: parsed.durationMinutes,
          priceEur: parsed.priceEur,
          description: parsed.description,
          isActive: editDraft.isActive,
        }),
      });

      if (res.status === 401) {
        onUnauthorized();
        return;
      }

      const data = (await res.json().catch(() => null)) as {
        ok?: boolean;
        error?: string;
      } | null;

      if (!res.ok || !data?.ok) {
        throw new Error(data?.error || "No se pudo actualizar el servicio.");
      }

      setEditingServiceId(null);
      setServiceNotice("Servicio actualizado.");
      onCatalogChanged();
    } catch (err) {
      setServiceError(
        err instanceof Error
          ? err.message
          : "No se pudo actualizar el servicio.",
      );
    } finally {
      setBusyServiceId(null);
    }
  }

  async function handleToggleActive(svc: CatalogServiceItem) {
    const trimmedBusinessId = businessId.trim();
    if (!UUID_REGEX.test(trimmedBusinessId) || busyServiceId) return;

    setServiceError(null);
    setServiceNotice(null);
    setBusyServiceId(svc.id);
    try {
      const res = await fetch("/api/services", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          businessId: trimmedBusinessId,
          serviceId: svc.id,
          isActive: !svc.isActive,
        }),
      });

      if (res.status === 401) {
        onUnauthorized();
        return;
      }

      const data = (await res.json().catch(() => null)) as {
        ok?: boolean;
        error?: string;
      } | null;

      if (!res.ok || !data?.ok) {
        throw new Error(data?.error || "No se pudo cambiar el estado.");
      }

      setServiceNotice(
        svc.isActive
          ? "Servicio desactivado (oculto para nuevas citas)."
          : "Servicio activado nuevamente.",
      );
      onCatalogChanged();
    } catch (err) {
      setServiceError(
        err instanceof Error ? err.message : "No se pudo cambiar el estado.",
      );
    } finally {
      setBusyServiceId(null);
    }
  }

  async function handleDeleteService(svc: CatalogServiceItem) {
    const trimmedBusinessId = businessId.trim();
    if (!UUID_REGEX.test(trimmedBusinessId) || busyServiceId) return;

    setServiceError(null);
    setServiceNotice(null);
    setBusyServiceId(svc.id);
    try {
      const res = await fetch(
        `/api/services?businessId=${encodeURIComponent(trimmedBusinessId)}&id=${encodeURIComponent(svc.id)}`,
        { method: "DELETE" },
      );

      if (res.status === 401) {
        onUnauthorized();
        return;
      }

      const data = (await res.json().catch(() => null)) as {
        ok?: boolean;
        error?: string;
      } | null;

      if (!res.ok || !data?.ok) {
        throw new Error(data?.error || "No se pudo eliminar el servicio.");
      }

      if (editingServiceId === svc.id) setEditingServiceId(null);
      setServiceNotice("Servicio eliminado.");
      onCatalogChanged();
    } catch (err) {
      setServiceError(
        err instanceof Error ? err.message : "No se pudo eliminar el servicio.",
      );
    } finally {
      setBusyServiceId(null);
    }
  }

  function handleDayToggle(day: Weekday, openNow: boolean) {
    setHoursError(null);
    setHoursNotice(null);
    setWorkingHours((prev) => ({
      ...prev,
      [day]: openNow
        ? { closed: false, open: "09:00", close: "19:00" }
        : { closed: true },
    }));
  }

  function handleDayTimeChange(
    day: Weekday,
    field: "open" | "close",
    value: string,
  ) {
    setHoursError(null);
    setHoursNotice(null);
    setWorkingHours((prev) => {
      const current = prev[day];
      if (!current || current.closed) return prev;
      return {
        ...prev,
        [day]: {
          closed: false,
          open: field === "open" ? value : current.open,
          close: field === "close" ? value : current.close,
        },
      };
    });
  }

  async function handleSaveWorkingHours(e: FormEvent) {
    e.preventDefault();
    const trimmedBusinessId = businessId.trim();
    if (!UUID_REGEX.test(trimmedBusinessId) || savingHours) return;

    setHoursError(null);
    setHoursNotice(null);

    for (const day of WEEKDAYS) {
      const entry = workingHours[day];
      if (entry && !entry.closed) {
        if (!entry.open || !entry.close || entry.close <= entry.open) {
          setHoursError(
            `Revisa el horario de ${getDayLabel(day)}: la hora de cierre debe ser posterior a la de apertura.`,
          );
          return;
        }
      }
    }

    setSavingHours(true);
    try {
      const res = await fetch("/api/business-settings", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          businessId: trimmedBusinessId,
          workingHours,
        }),
      });

      if (res.status === 401) {
        onUnauthorized();
        return;
      }

      const data = (await res.json().catch(() => null)) as {
        ok?: boolean;
        workingHours?: WorkingHoursMap;
        error?: string;
      } | null;

      if (!res.ok || !data?.ok) {
        throw new Error(data?.error || "No se pudo guardar el horario.");
      }

      if (data.workingHours) setWorkingHours(data.workingHours);
      setHoursNotice("Horario guardado y sincronizado con la agenda y el chat.");
      onCatalogChanged();
    } catch (err) {
      setHoursError(
        err instanceof Error ? err.message : "No se pudo guardar el horario.",
      );
    } finally {
      setSavingHours(false);
    }
  }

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
      style={
        mode === "all"
          ? {
              marginTop: "14px",
              paddingTop: "14px",
              borderTop: "1px solid #e2e8f0",
              display: "grid",
              gridTemplateColumns: "repeat(auto-fit, minmax(320px, 1fr))",
              gap: "16px",
            }
          : mode === "calendar"
            ? { display: "block" }
            : { display: "grid", gridTemplateColumns: "1fr", gap: "16px" }
      }
    >
      {(mode === "all" || mode === "services") && (
      <div
        style={{
          border: "1px solid #e2e8f0",
          borderRadius: "12px",
          padding: "14px",
          backgroundColor: "#f8fafc",
          display: "flex",
          flexDirection: "column",
          gap: "10px",
        }}
      >
        <div
          style={{
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
            flexWrap: "wrap",
            gap: "8px",
          }}
        >
          <div>
            <div style={{ fontSize: "14px", fontWeight: 700, color: "#0f172a" }}>
              Servicios y tarifas ({services.length})
            </div>
            <div style={{ fontSize: "11px", color: "#64748b" }}>
              Fuente &uacute;nica para el chat IA, la agenda y Sobre nosotros
            </div>
          </div>
          <button
            type="button"
            onClick={() => {
              setServiceError(null);
              setServiceNotice(null);
              setShowNewForm((prev) => !prev);
            }}
            style={{
              fontSize: "12px",
              fontWeight: 600,
              padding: "6px 10px",
              borderRadius: "8px",
              border: "none",
              backgroundColor: "#0f172a",
              color: "#ffffff",
              cursor: "pointer",
            }}
          >
            {showNewForm ? "Cerrar formulario" : "+ Nuevo servicio"}
          </button>
        </div>

        {serviceError && (
          <div
            style={{
              fontSize: "12px",
              color: "#b91c1c",
              backgroundColor: "#fef2f2",
              border: "1px solid #fecaca",
              borderRadius: "8px",
              padding: "8px 10px",
            }}
          >
            {serviceError}
          </div>
        )}
        {serviceNotice && (
          <div
            style={{
              fontSize: "12px",
              color: "#166534",
              backgroundColor: "#f0fdf4",
              border: "1px solid #bbf7d0",
              borderRadius: "8px",
              padding: "8px 10px",
            }}
          >
            {serviceNotice}
          </div>
        )}

        {showNewForm && (
          <form
            onSubmit={handleCreateService}
            style={{
              backgroundColor: "#ffffff",
              border: "1px solid #93c5fd",
              borderRadius: "10px",
              padding: "10px",
              display: "flex",
              flexDirection: "column",
              gap: "8px",
            }}
          >
            <input
              type="text"
              placeholder="Nombre del servicio (ej: Limpieza bucal)"
              value={newDraft.name}
              onChange={(e) =>
                setNewDraft((d) => ({ ...d, name: e.target.value }))
              }
              disabled={creatingService}
              style={inputStyle}
            />
            <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "8px" }}>
              <div>
                <label style={{ display: "block", fontSize: "11px", color: "#475569", marginBottom: "3px" }}>
                  Duraci&oacute;n (min)
                </label>
                <input
                  type="number"
                  min={5}
                  max={480}
                  step={5}
                  value={newDraft.durationMinutes}
                  onChange={(e) =>
                    setNewDraft((d) => ({ ...d, durationMinutes: e.target.value }))
                  }
                  disabled={creatingService}
                  style={inputStyle}
                />
              </div>
              <div>
                <label style={{ display: "block", fontSize: "11px", color: "#475569", marginBottom: "3px" }}>
                  Precio (&euro;)
                </label>
                <input
                  type="number"
                  min={0}
                  step="0.5"
                  value={newDraft.priceEur}
                  onChange={(e) =>
                    setNewDraft((d) => ({ ...d, priceEur: e.target.value }))
                  }
                  disabled={creatingService}
                  style={inputStyle}
                />
              </div>
            </div>
            <textarea
              rows={2}
              placeholder={"Descripci\u00f3n breve para el asistente (opcional)"}
              value={newDraft.description}
              onChange={(e) =>
                setNewDraft((d) => ({ ...d, description: e.target.value }))
              }
              disabled={creatingService}
              style={{ ...inputStyle, resize: "vertical" }}
            />
            <div
              style={{
                display: "flex",
                alignItems: "center",
                justifyContent: "space-between",
                gap: "8px",
              }}
            >
              <label style={{ fontSize: "12px", color: "#334155", display: "flex", alignItems: "center", gap: "6px" }}>
                <input
                  type="checkbox"
                  checked={newDraft.isActive}
                  onChange={(e) =>
                    setNewDraft((d) => ({ ...d, isActive: e.target.checked }))
                  }
                  disabled={creatingService}
                />
                Activo para reservas
              </label>
              <button
                type="submit"
                disabled={creatingService}
                style={{
                  fontSize: "12px",
                  fontWeight: 600,
                  padding: "6px 12px",
                  borderRadius: "8px",
                  border: "none",
                  backgroundColor: creatingService ? "#93c5fd" : "#2563eb",
                  color: "#ffffff",
                  cursor: creatingService ? "wait" : "pointer",
                }}
              >
                {creatingService ? "Guardando..." : "Crear servicio"}
              </button>
            </div>
          </form>
        )}

        <div style={{ display: "flex", flexDirection: "column", gap: "8px" }}>
          {loading && services.length === 0 && (
            <div style={{ fontSize: "12px", color: "#64748b" }}>Cargando...</div>
          )}
          {services.map((svc) => {
            const isEditing = editingServiceId === svc.id;
            const isBusy = busyServiceId === svc.id;

            if (isEditing) {
              return (
                <div
                  key={svc.id}
                  style={{
                    backgroundColor: "#ffffff",
                    border: "1px solid #93c5fd",
                    borderRadius: "10px",
                    padding: "10px",
                    display: "flex",
                    flexDirection: "column",
                    gap: "8px",
                  }}
                >
                  <input
                    type="text"
                    value={editDraft.name}
                    onChange={(e) =>
                      setEditDraft((d) => ({ ...d, name: e.target.value }))
                    }
                    disabled={isBusy}
                    style={inputStyle}
                  />
                  <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "8px" }}>
                    <div>
                      <label style={{ display: "block", fontSize: "11px", color: "#475569", marginBottom: "3px" }}>
                        Duraci&oacute;n (min)
                      </label>
                      <input
                        type="number"
                        min={5}
                        max={480}
                        step={5}
                        value={editDraft.durationMinutes}
                        onChange={(e) =>
                          setEditDraft((d) => ({
                            ...d,
                            durationMinutes: e.target.value,
                          }))
                        }
                        disabled={isBusy}
                        style={inputStyle}
                      />
                    </div>
                    <div>
                      <label style={{ display: "block", fontSize: "11px", color: "#475569", marginBottom: "3px" }}>
                        Precio (&euro;)
                      </label>
                      <input
                        type="number"
                        min={0}
                        step="0.5"
                        value={editDraft.priceEur}
                        onChange={(e) =>
                          setEditDraft((d) => ({ ...d, priceEur: e.target.value }))
                        }
                        disabled={isBusy}
                        style={inputStyle}
                      />
                    </div>
                  </div>
                  <textarea
                    rows={2}
                    placeholder={"Descripci\u00f3n breve para el asistente"}
                    value={editDraft.description}
                    onChange={(e) =>
                      setEditDraft((d) => ({ ...d, description: e.target.value }))
                    }
                    disabled={isBusy}
                    style={{ ...inputStyle, resize: "vertical" }}
                  />
                  <div
                    style={{
                      display: "flex",
                      alignItems: "center",
                      justifyContent: "space-between",
                      flexWrap: "wrap",
                      gap: "8px",
                    }}
                  >
                    <label style={{ fontSize: "12px", color: "#334155", display: "flex", alignItems: "center", gap: "6px" }}>
                      <input
                        type="checkbox"
                        checked={editDraft.isActive}
                        onChange={(e) =>
                          setEditDraft((d) => ({
                            ...d,
                            isActive: e.target.checked,
                          }))
                        }
                        disabled={isBusy}
                      />
                      Activo
                    </label>
                    <div style={{ display: "flex", gap: "6px" }}>
                      <button
                        type="button"
                        onClick={() => setEditingServiceId(null)}
                        disabled={isBusy}
                        style={{
                          fontSize: "12px",
                          padding: "5px 10px",
                          borderRadius: "7px",
                          border: "1px solid #cbd5e1",
                          backgroundColor: "#ffffff",
                          color: "#334155",
                          cursor: isBusy ? "not-allowed" : "pointer",
                        }}
                      >
                        Cancelar
                      </button>
                      <button
                        type="button"
                        onClick={() => void handleSaveService(svc.id)}
                        disabled={isBusy}
                        style={{
                          fontSize: "12px",
                          fontWeight: 600,
                          padding: "5px 12px",
                          borderRadius: "7px",
                          border: "none",
                          backgroundColor: isBusy ? "#93c5fd" : "#2563eb",
                          color: "#ffffff",
                          cursor: isBusy ? "wait" : "pointer",
                        }}
                      >
                        {isBusy ? "Guardando..." : "Guardar"}
                      </button>
                    </div>
                  </div>
                </div>
              );
            }

            return (
              <div
                key={svc.id}
                style={{
                  backgroundColor: "#ffffff",
                  border: "1px solid #e2e8f0",
                  borderRadius: "10px",
                  padding: "10px",
                  display: "flex",
                  flexDirection: "column",
                  gap: "6px",
                  opacity: svc.isActive ? 1 : 0.7,
                }}
              >
                <div
                  style={{
                    display: "flex",
                    alignItems: "flex-start",
                    justifyContent: "space-between",
                    gap: "8px",
                    flexWrap: "wrap",
                  }}
                >
                  <div>
                    <div style={{ fontSize: "13px", fontWeight: 700, color: "#0f172a" }}>
                      {svc.name}{" "}
                      {!svc.isActive && (
                        <span style={{ fontSize: "11px", fontWeight: 600, color: "#64748b" }}>
                          (Inactivo)
                        </span>
                      )}
                    </div>
                    <div style={{ fontSize: "12px", color: "#1d4ed8", fontWeight: 600 }}>
                      {svc.durationMinutes} min &middot; {formatPrice(svc.priceEur)}
                    </div>
                  </div>
                  <div style={{ display: "flex", gap: "5px", flexWrap: "wrap" }}>
                    <button
                      type="button"
                      onClick={() => startEditService(svc)}
                      disabled={Boolean(busyServiceId)}
                      style={{
                        fontSize: "11px",
                        padding: "4px 8px",
                        borderRadius: "7px",
                        border: "1px solid #bfdbfe",
                        backgroundColor: "#eff6ff",
                        color: "#1d4ed8",
                        cursor: busyServiceId ? "not-allowed" : "pointer",
                      }}
                    >
                      Editar
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleToggleActive(svc)}
                      disabled={Boolean(busyServiceId)}
                      style={{
                        fontSize: "11px",
                        padding: "4px 8px",
                        borderRadius: "7px",
                        border: "1px solid #cbd5e1",
                        backgroundColor: "#f8fafc",
                        color: "#334155",
                        cursor: isBusy ? "wait" : "pointer",
                      }}
                    >
                      {svc.isActive ? "Desactivar" : "Activar"}
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleDeleteService(svc)}
                      disabled={Boolean(busyServiceId)}
                      style={{
                        fontSize: "11px",
                        padding: "4px 8px",
                        borderRadius: "7px",
                        border: "1px solid #fecaca",
                        backgroundColor: "#fef2f2",
                        color: "#b91c1c",
                        cursor: isBusy ? "wait" : "pointer",
                      }}
                    >
                      {isBusy ? "..." : "Borrar"}
                    </button>
                  </div>
                </div>
                {svc.description && (
                  <div style={{ fontSize: "11px", color: "#475569", lineHeight: 1.4 }}>
                    {svc.description}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </div>
      )}

      {(mode === "all" || mode === "schedule") && (
      <form
        onSubmit={handleSaveWorkingHours}
        style={{
          border: "1px solid #e2e8f0",
          borderRadius: "12px",
          padding: "14px",
          backgroundColor: "#f8fafc",
          display: "flex",
          flexDirection: "column",
          gap: "10px",
        }}
      >
        <div
          style={{
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
            flexWrap: "wrap",
            gap: "8px",
          }}
        >
          <div>
            <div style={{ fontSize: "14px", fontWeight: 700, color: "#0f172a" }}>
              Horario semanal ({timeZone}) y calendario
            </div>
            <div style={{ fontSize: "11px", color: "#64748b" }}>
              Controla los huecos reales disponibles en la agenda y el chat IA
            </div>
          </div>
          <div style={{ display: "flex", alignItems: "center", gap: "6px", flexWrap: "wrap" }}>
            <button
              type="button"
              onClick={() => {
                if (onOpenCalendarPage) {
                  onOpenCalendarPage();
                } else {
                  setShowCalendar(true);
                }
              }}
              style={{
                fontSize: "12px",
                fontWeight: 600,
                padding: "6px 12px",
                borderRadius: "8px",
                border: "none",
                backgroundColor: "#2563eb",
                color: "#ffffff",
                cursor: "pointer",
              }}
            >
              {onOpenCalendarPage
                ? calendarCount > 0
                  ? `Abrir calendario (${calendarCount})`
                  : "Abrir calendario"
                : calendarCount > 0
                  ? `Calendario (${calendarCount})`
                  : "Calendario"}
            </button>
            <button
              type="submit"
              disabled={savingHours}
              style={{
                fontSize: "12px",
                fontWeight: 600,
                padding: "6px 12px",
                borderRadius: "8px",
                border: "none",
                backgroundColor: savingHours ? "#93c5fd" : "#2563eb",
                color: "#ffffff",
                cursor: savingHours ? "wait" : "pointer",
              }}
            >
              {savingHours ? "Guardando..." : "Guardar horario"}
            </button>
          </div>
        </div>

        {hoursError && (
          <div
            style={{
              fontSize: "12px",
              color: "#b91c1c",
              backgroundColor: "#fef2f2",
              border: "1px solid #fecaca",
              borderRadius: "8px",
              padding: "8px 10px",
            }}
          >
            {hoursError}
          </div>
        )}
        {hoursNotice && (
          <div
            style={{
              fontSize: "12px",
              color: "#166534",
              backgroundColor: "#f0fdf4",
              border: "1px solid #bbf7d0",
              borderRadius: "8px",
              padding: "8px 10px",
            }}
          >
            {hoursNotice}
          </div>
        )}

        <div style={{ display: "flex", flexDirection: "column", gap: "6px" }}>
          {WEEKDAYS.map((day) => {
            const entry = workingHours[day] ?? { closed: true };
            const isOpen = !entry.closed;
            return (
              <div
                key={day}
                style={{
                  backgroundColor: "#ffffff",
                  border: "1px solid #e2e8f0",
                  borderRadius: "8px",
                  padding: "7px 10px",
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "space-between",
                  flexWrap: "wrap",
                  gap: "8px",
                }}
              >
                <label
                  style={{
                    display: "flex",
                    alignItems: "center",
                    gap: "7px",
                    fontSize: "12px",
                    fontWeight: 600,
                    color: "#0f172a",
                    minWidth: "105px",
                  }}
                >
                  <input
                    type="checkbox"
                    checked={isOpen}
                    onChange={(e) => handleDayToggle(day, e.target.checked)}
                    disabled={savingHours}
                  />
                  {getDayLabel(day)}
                </label>

                {isOpen ? (
                  <div style={{ display: "flex", alignItems: "center", gap: "6px" }}>
                    <input
                      type="time"
                      value={entry.open}
                      onChange={(e) =>
                        handleDayTimeChange(day, "open", e.target.value)
                      }
                      disabled={savingHours}
                      style={{
                        fontSize: "12px",
                        padding: "4px 6px",
                        borderRadius: "6px",
                        border: "1px solid #cbd5e1",
                      }}
                    />
                    <span style={{ fontSize: "12px", color: "#64748b" }}>a</span>
                    <input
                      type="time"
                      value={entry.close}
                      onChange={(e) =>
                        handleDayTimeChange(day, "close", e.target.value)
                      }
                      disabled={savingHours}
                      style={{
                        fontSize: "12px",
                        padding: "4px 6px",
                        borderRadius: "6px",
                        border: "1px solid #cbd5e1",
                      }}
                    />
                  </div>
                ) : (
                  <span style={{ fontSize: "12px", color: "#94a3b8" }}>
                    Cerrado
                  </span>
                )}
              </div>
            );
          })}
        </div>
      </form>
      )}
      {mode === "calendar" ? (
        <AdminCalendarModal
          businessId={businessId}
          timeZone={timeZone}
          workingHours={workingHours}
          variant="page"
          open={true}
          onClose={() => onCloseCalendarPage?.()}
          onSaved={() => {
            void loadAll();
            onCatalogChanged();
          }}
          onUnauthorized={onUnauthorized}
        />
      ) : (
        !onOpenCalendarPage && (
          <AdminCalendarModal
            businessId={businessId}
            timeZone={timeZone}
            workingHours={workingHours}
            open={showCalendar}
            onClose={() => setShowCalendar(false)}
            onSaved={() => {
              void loadAll();
              onCatalogChanged();
            }}
            onUnauthorized={onUnauthorized}
          />
        )
      )}
    </div>
  );
}