"use client";

import Link from "next/link";
import { useCallback, useEffect, useRef, useState, type FormEvent } from "react";
import {
  AdminCatalogConfig,
  AdminSyncedKnowledge,
} from "@/components/admin-catalog";
import { AdminTimeGreeting, AdminVideoBackdrop } from "@/components/video-slot";

type AppointmentItem = {
  id: string;
  serviceId: string;
  customerName: string;
  customerPhone: string | null;
  customerEmail?: string | null;
  reminderSentAt?: string | null;
  notes: string | null;
  status: string;
  serviceName: string;
  durationMinutes: number | null;
  date: string;
  startTime: string;
  endTime: string;
};

type ServiceItem = {
  id: string;
  name: string;
  durationMinutes: number;
  priceEur: number;
  description: string | null;
  isActive: boolean;
  createdAt: string;
};

type AvailabilitySlot = {
  label: string;
  startsAt?: string;
  endsAt?: string;
};

type KnowledgeChunk = {
  id: string;
  content: string;
  created_at: string;
};

type AuthState =
  | "checking"
  | "unconfigured"
  | "unauthenticated"
  | "authenticated";

const DEFAULT_BUSINESS_ID = "c2765808-2911-4615-a6d9-85e8db1401d8";
const DEFAULT_TIME_ZONE = "Europe/Madrid";

const UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const ISO_DATE_REGEX = /^\d{4}-\d{2}-\d{2}$/;
const TIME_REGEX = /^([01]\d|2[0-3]):[0-5]\d$/;
const CUSTOMER_EMAIL_REGEX =
  /^[^\s@<>\r\n]+@[^\s@<>\r\n]+\.[^\s@<>\r\n]{2,}$/;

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

function todayInTimeZone(timeZone: string): string {
  const format = (tz?: string) => {
    const parts = new Intl.DateTimeFormat("en-CA", {
      ...(tz ? { timeZone: tz } : {}),
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    }).formatToParts(new Date());
    const year = parts.find((p) => p.type === "year")?.value ?? "";
    const month = parts.find((p) => p.type === "month")?.value ?? "";
    const day = parts.find((p) => p.type === "day")?.value ?? "";
    return `${year}-${month}-${day}`;
  };
  try {
    return format(timeZone);
  } catch {
    return format();
  }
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

type AdminSection =
  | "agenda"
  | "historial"
  | "servicios"
  | "horario"
  | "calendario"
  | "conocimiento";

type HistoryFilters = {
  q: string;
  from: string;
  to: string;
  status: "all" | "confirmed" | "cancelled";
};

const VALID_SECTIONS: readonly AdminSection[] = [
  "agenda",
  "historial",
  "servicios",
  "horario",
  "calendario",
  "conocimiento",
];

const HISTORY_PAGE_SIZE = 50;

function formatPriceEur(price: number): string {
  return Number.isInteger(price) ? `${price} €` : `${price.toFixed(2)} €`;
}

export default function AdminPage() {
  const [authState, setAuthState] = useState<AuthState>("checking");
  const [password, setPassword] = useState("");
  const [authLoading, setAuthLoading] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);

  const [businessId, setBusinessId] = useState(DEFAULT_BUSINESS_ID);
  const [activeSection, setActiveSection] = useState<AdminSection>("agenda");
  const [businessName, setBusinessName] = useState("Clínica Dental");
  const [businessTimeZone, setBusinessTimeZone] = useState(DEFAULT_TIME_ZONE);

  const [services, setServices] = useState<ServiceItem[]>([]);
  const [appointments, setAppointments] = useState<AppointmentItem[]>([]);
  const [agendaHasMore, setAgendaHasMore] = useState(false);
  const [agendaTotal, setAgendaTotal] = useState(0);
  const [agendaLoading, setAgendaLoading] = useState(false);
  const [agendaError, setAgendaError] = useState<string | null>(null);
  const [agendaTab, setAgendaTab] = useState<"confirmed" | "cancelled">("confirmed");
  const [cancellingId, setCancellingId] = useState<string | null>(null);
  const [anonymizingId, setAnonymizingId] = useState<string | null>(null);

  const [historyAppointments, setHistoryAppointments] = useState<AppointmentItem[]>([]);
  const [historyLoading, setHistoryLoading] = useState(false);
  const [historyError, setHistoryError] = useState<string | null>(null);
  const [historyQuery, setHistoryQuery] = useState("");
  const [historyFrom, setHistoryFrom] = useState("");
  const [historyTo, setHistoryTo] = useState("");
  const [historyStatus, setHistoryStatus] = useState<"all" | "confirmed" | "cancelled">("all");
  const [historyAppliedFilters, setHistoryAppliedFilters] = useState<HistoryFilters>({
    q: "",
    from: "",
    to: "",
    status: "all",
  });
  const [historyOffset, setHistoryOffset] = useState(0);
  const [historyHasMore, setHistoryHasMore] = useState(false);
  const [historyTotal, setHistoryTotal] = useState(0);
  const [historyRefreshKey, setHistoryRefreshKey] = useState(0);
  const historyReqSeqRef = useRef(0);

  const [editingAppt, setEditingAppt] = useState<AppointmentItem | null>(null);
  const [editServiceId, setEditServiceId] = useState("");
  const [editDate, setEditDate] = useState("");
  const [editTime, setEditTime] = useState("");
  const [editStatus, setEditStatus] = useState<"confirmed" | "cancelled">("confirmed");
  const [editCustomerName, setEditCustomerName] = useState("");
  const [editCustomerPhone, setEditCustomerPhone] = useState("");
  const [editCustomerEmail, setEditCustomerEmail] = useState("");
  const [editNotes, setEditNotes] = useState("");
  const [editNotifyCustomer, setEditNotifyCustomer] = useState(false);
  const [editSubmitting, setEditSubmitting] = useState(false);
  const [editDeleting, setEditDeleting] = useState(false);
  const [confirmDeleteStep, setConfirmDeleteStep] = useState(false);
  const [editError, setEditError] = useState<string | null>(null);

  const [isManualOpen, setIsManualOpen] = useState(false);
  const [manualServiceId, setManualServiceId] = useState("");
  const [manualDate, setManualDate] = useState("");
  const [manualTime, setManualTime] = useState("");
  const [manualSlots, setManualSlots] = useState<AvailabilitySlot[]>([]);
  const [manualClosedReason, setManualClosedReason] = useState<string | null>(
    null,
  );
  const [slotsLoading, setSlotsLoading] = useState(false);
  const [slotsError, setSlotsError] = useState<string | null>(null);
  const [slotsReloadTick, setSlotsReloadTick] = useState(0);
  const [manualCustomerName, setManualCustomerName] = useState("");
  const [manualCustomerPhone, setManualCustomerPhone] = useState("");
  const [manualCustomerEmail, setManualCustomerEmail] = useState("");
  const [manualNotes, setManualNotes] = useState("");
  const [manualSubmitting, setManualSubmitting] = useState(false);
  const [manualError, setManualError] = useState<string | null>(null);

  const [chunks, setChunks] = useState<KnowledgeChunk[]>([]);
  const [knowledgeLoading, setKnowledgeLoading] = useState(false);
  const [knowledgeError, setKnowledgeError] = useState<string | null>(null);
  const [newChunkText, setNewChunkText] = useState("");
  const [savingChunk, setSavingChunk] = useState(false);
  const [deletingChunkId, setDeletingChunkId] = useState<string | null>(null);
  const [editingChunkId, setEditingChunkId] = useState<string | null>(null);
  const [editingChunkContent, setEditingChunkContent] = useState("");
  const [updatingChunkId, setUpdatingChunkId] = useState<string | null>(null);
  const [catalogRefreshKey, setCatalogRefreshKey] = useState(0);
  const agendaInFlightRef = useRef(false);
  const agendaReqSeqRef = useRef(0);
  const lastAgendaFetchAtRef = useRef(0);
  const lastAgendaSignatureRef = useRef<string | null>(null);

  const clearManualState = useCallback(() => {
    setIsManualOpen(false);
    setManualServiceId("");
    setManualDate("");
    setManualTime("");
    setManualSlots([]);
    setManualClosedReason(null);
    setSlotsLoading(false);
    setSlotsError(null);
    setManualCustomerName("");
    setManualCustomerPhone("");
    setManualCustomerEmail("");
    setManualNotes("");
    setManualError(null);
  }, []);

  const clearEditState = useCallback(() => {
    setEditingAppt(null);
    setEditServiceId("");
    setEditDate("");
    setEditTime("");
    setEditStatus("confirmed");
    setEditCustomerName("");
    setEditCustomerPhone("");
    setEditCustomerEmail("");
    setEditNotes("");
    setEditNotifyCustomer(false);
    setEditSubmitting(false);
    setEditDeleting(false);
    setConfirmDeleteStep(false);
    setEditError(null);
  }, []);

  useEffect(() => {
    const saved = window.localStorage.getItem("cita_business_id")?.trim();
    if (saved && UUID_REGEX.test(saved)) {
      setBusinessId(saved);
    } else {
      window.localStorage.setItem("cita_business_id", DEFAULT_BUSINESS_ID);
    }
  }, []);

  const checkSession = useCallback(async () => {
    setAuthState("checking");
    setAuthError(null);
    try {
      const res = await fetch("/api/admin/auth", { cache: "no-store" });
      const data = (await res.json().catch(() => null)) as {
        configured?: boolean;
        authenticated?: boolean;
      } | null;

      if (!data?.configured) {
        setAuthState("unconfigured");
        return;
      }

      setAuthState(data.authenticated ? "authenticated" : "unauthenticated");
    } catch {
      setAuthState("unauthenticated");
      setAuthError("No se pudo comprobar la sesión.");
    }
  }, []);

  useEffect(() => {
    void checkSession();
  }, [checkSession]);

  const handleUnauthorized = useCallback(() => {
    agendaReqSeqRef.current += 1;
    agendaInFlightRef.current = false;
    lastAgendaSignatureRef.current = null;
    lastAgendaFetchAtRef.current = 0;
    historyReqSeqRef.current += 1;
    setAgendaLoading(false);
    setAppointments([]);
    setAgendaHasMore(false);
    setAgendaTotal(0);
    setHistoryLoading(false);
    setHistoryError(null);
    setHistoryAppointments([]);
    setHistoryHasMore(false);
    setHistoryTotal(0);
    setHistoryOffset(0);
    setServices([]);
    setChunks([]);
    setBusinessTimeZone(DEFAULT_TIME_ZONE);
    clearManualState();
    clearEditState();
    setAuthState("unauthenticated");
    setAuthError("Sesión caducada. Inicia sesión de nuevo.");
  }, [clearManualState, clearEditState]);

  const loadAppointments = useCallback(
    async (idToLoad: string, options?: { silent?: boolean }) => {
      const trimmed = idToLoad.trim();
      if (!UUID_REGEX.test(trimmed)) return;

      const silent = options?.silent === true;
      if (silent && agendaInFlightRef.current) return;

      const reqSeq = agendaReqSeqRef.current + 1;
      agendaReqSeqRef.current = reqSeq;
      agendaInFlightRef.current = true;
      lastAgendaFetchAtRef.current = Date.now();

      if (!silent) {
        setAgendaLoading(true);
        setAgendaError(null);
      }
      try {
        const res = await fetch(
          `/api/appointments?businessId=${encodeURIComponent(trimmed)}&scope=agenda&limit=200`,
          { cache: "no-store" },
        );

        if (res.status === 401) {
          handleUnauthorized();
          return;
        }

        const data = (await res.json().catch(() => null)) as {
          ok?: boolean;
          businessName?: string;
          timeZone?: string;
          services?: ServiceItem[];
          appointments?: AppointmentItem[];
          hasMore?: boolean;
          total?: number;
          error?: string;
        } | null;

        if (!res.ok || !data?.ok) {
          throw new Error(
            data?.error || `Error al cargar agenda (${res.status})`,
          );
        }

        if (reqSeq !== agendaReqSeqRef.current) return;
        setAgendaError(null);

        const nextBusinessName = data.businessName || "";
        const nextTimeZone =
          typeof data.timeZone === "string" && data.timeZone.trim()
            ? data.timeZone.trim()
            : DEFAULT_TIME_ZONE;
        const nextServices = Array.isArray(data.services) ? data.services : [];
        const nextAppointments = data.appointments ?? [];
        const nextHasMore = Boolean(data.hasMore);
        const nextTotal =
          typeof data.total === "number" ? data.total : nextAppointments.length;
        const nextSignature = JSON.stringify({
          businessId: trimmed,
          businessName: nextBusinessName,
          timeZone: nextTimeZone,
          services: nextServices,
          appointments: nextAppointments,
          hasMore: nextHasMore,
          total: nextTotal,
        });

        if (silent && lastAgendaSignatureRef.current === nextSignature) {
          return;
        }

        lastAgendaSignatureRef.current = nextSignature;
        if (nextBusinessName) setBusinessName(nextBusinessName);
        setBusinessTimeZone(nextTimeZone);
        setServices(nextServices);
        setAppointments(nextAppointments);
        setAgendaHasMore(nextHasMore);
        setAgendaTotal(nextTotal);
      } catch (err) {
        if (!silent && reqSeq === agendaReqSeqRef.current) {
          setAgendaError(
            err instanceof Error ? err.message : "No se pudo cargar la agenda.",
          );
        }
      } finally {
        if (reqSeq === agendaReqSeqRef.current) {
          agendaInFlightRef.current = false;
          if (!silent) {
            setAgendaLoading(false);
          }
        }
      }
    },
    [handleUnauthorized],
  );

  const loadHistory = useCallback(
    async (idToLoad: string, offset: number, filters: HistoryFilters) => {
      const trimmed = idToLoad.trim();
      if (!UUID_REGEX.test(trimmed)) return;

      const reqSeq = historyReqSeqRef.current + 1;
      historyReqSeqRef.current = reqSeq;
      setHistoryLoading(true);
      setHistoryError(null);

      try {
        const params = new URLSearchParams({
          businessId: trimmed,
          scope: "history",
          limit: String(HISTORY_PAGE_SIZE),
          offset: String(offset),
        });
        if (filters.q) params.set("q", filters.q);
        if (filters.from) params.set("from", filters.from);
        if (filters.to) params.set("to", filters.to);
        if (filters.status !== "all") params.set("status", filters.status);

        const res = await fetch(`/api/appointments?${params.toString()}`, {
          cache: "no-store",
        });

        if (res.status === 401) {
          handleUnauthorized();
          return;
        }

        const data = (await res.json().catch(() => null)) as {
          ok?: boolean;
          businessName?: string;
          timeZone?: string;
          services?: ServiceItem[];
          appointments?: AppointmentItem[];
          hasMore?: boolean;
          total?: number;
          error?: string;
        } | null;

        if (!res.ok || !data?.ok) {
          throw new Error(
            data?.error || `Error al cargar el historial (${res.status})`,
          );
        }

        if (reqSeq !== historyReqSeqRef.current) return;

        if (data.businessName) setBusinessName(data.businessName);
        if (typeof data.timeZone === "string" && data.timeZone.trim()) {
          setBusinessTimeZone(data.timeZone.trim());
        }
        if (Array.isArray(data.services)) setServices(data.services);

        const nextRows = data.appointments ?? [];
        setHistoryAppointments(nextRows);
        setHistoryHasMore(Boolean(data.hasMore));
        setHistoryTotal(
          typeof data.total === "number" ? data.total : offset + nextRows.length,
        );
      } catch (err) {
        if (reqSeq === historyReqSeqRef.current) {
          setHistoryError(
            err instanceof Error
              ? err.message
              : "No se pudo cargar el historial de citas.",
          );
        }
      } finally {
        if (reqSeq === historyReqSeqRef.current) {
          setHistoryLoading(false);
        }
      }
    },
    [handleUnauthorized],
  );

  const navigateSection = useCallback((section: AdminSection) => {
    setActiveSection(section);
    try {
      const url = new URL(window.location.href);
      if (section === "agenda") {
        url.searchParams.delete("section");
      } else {
        url.searchParams.set("section", section);
      }
      window.history.pushState({}, "", url.toString());
    } catch {
      // ignore URL sync errors
    }
  }, []);

  const loadKnowledge = useCallback(
    async (idToLoad: string) => {
      const trimmed = idToLoad.trim();
      if (!UUID_REGEX.test(trimmed)) return;

      setKnowledgeLoading(true);
      setKnowledgeError(null);
      try {
        const res = await fetch(
          `/api/knowledge?businessId=${encodeURIComponent(trimmed)}`,
          { cache: "no-store" },
        );

        if (res.status === 401) {
          handleUnauthorized();
          return;
        }

        const data = (await res.json().catch(() => null)) as {
          ok?: boolean;
          chunks?: KnowledgeChunk[];
          error?: string;
        } | null;

        if (!res.ok || !data?.ok) {
          throw new Error(
            data?.error || `Error al cargar conocimiento (${res.status})`,
          );
        }

        setChunks(data.chunks ?? []);
      } catch (err) {
        setKnowledgeError(
          err instanceof Error
            ? err.message
            : "No se pudo cargar el conocimiento.",
        );
      } finally {
        setKnowledgeLoading(false);
      }
    },
    [handleUnauthorized],
  );

  useEffect(() => {
    const syncFromUrl = () => {
      const param = new URLSearchParams(window.location.search).get("section");
      if (param && VALID_SECTIONS.includes(param as AdminSection)) {
        setActiveSection(param as AdminSection);
      } else {
        setActiveSection("agenda");
      }
    };
    syncFromUrl();
    window.addEventListener("popstate", syncFromUrl);
    return () => window.removeEventListener("popstate", syncFromUrl);
  }, []);

  useEffect(() => {
    if (authState !== "authenticated") return;
    void loadAppointments(businessId);
    void loadKnowledge(businessId);
  }, [authState, businessId, loadAppointments, loadKnowledge]);

  useEffect(() => {
    if (authState !== "authenticated") return;
    if (activeSection !== "historial") return;
    void loadHistory(businessId, historyOffset, historyAppliedFilters);
  }, [
    authState,
    businessId,
    activeSection,
    historyOffset,
    historyAppliedFilters,
    historyRefreshKey,
    loadHistory,
  ]);

  useEffect(() => {
    if (authState !== "authenticated") return;
    if (activeSection !== "agenda") return;
    const trimmed = businessId.trim();
    if (!UUID_REGEX.test(trimmed)) return;

    const AGENDA_POLL_INTERVAL_MS = 30_000;
    const AGENDA_RESUME_THROTTLE_MS = 3_000;

    const pollIfVisible = () => {
      if (document.visibilityState !== "visible") return;
      void loadAppointments(trimmed, { silent: true });
    };

    const pollOnResume = () => {
      if (document.visibilityState !== "visible") return;
      if (Date.now() - lastAgendaFetchAtRef.current < AGENDA_RESUME_THROTTLE_MS) {
        return;
      }
      void loadAppointments(trimmed, { silent: true });
    };

    pollOnResume();
    const timer = window.setInterval(pollIfVisible, AGENDA_POLL_INTERVAL_MS);
    document.addEventListener("visibilitychange", pollOnResume);
    window.addEventListener("focus", pollOnResume);

    return () => {
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", pollOnResume);
      window.removeEventListener("focus", pollOnResume);
    };
  }, [authState, activeSection, businessId, loadAppointments]);

  useEffect(() => {
    if (!isManualOpen) return;
    const currentActive = services.filter((service) => service.isActive);
    if (currentActive.length === 0) {
      if (manualServiceId) setManualServiceId("");
      return;
    }
    if (!currentActive.some((service) => service.id === manualServiceId)) {
      setManualServiceId(currentActive[0].id);
    }
  }, [isManualOpen, services, manualServiceId]);

  useEffect(() => {
    if (!isManualOpen || authState !== "authenticated") return;
    const trimmedBusinessId = businessId.trim();
    if (
      !UUID_REGEX.test(trimmedBusinessId) ||
      !UUID_REGEX.test(manualServiceId) ||
      !isValidIsoDate(manualDate)
    ) {
      setManualSlots([]);
      setManualClosedReason(null);
      setManualTime("");
      setSlotsLoading(false);
      setSlotsError(null);
      return;
    }

    const controller = new AbortController();
    setSlotsLoading(true);
    setSlotsError(null);
    setManualClosedReason(null);

    const query = new URLSearchParams({
      businessId: trimmedBusinessId,
      serviceId: manualServiceId,
      date: manualDate,
    });

    void (async () => {
      try {
        const res = await fetch(`/api/availability?${query.toString()}`, {
          cache: "no-store",
          signal: controller.signal,
        });

        if (controller.signal.aborted) return;

        if (res.status === 401) {
          handleUnauthorized();
          return;
        }

        const data = (await res.json().catch(() => null)) as {
          ok?: boolean;
          slots?: AvailabilitySlot[];
          closedReason?: string | null;
          error?: string;
        } | null;

        if (controller.signal.aborted) return;

        if (!res.ok || !data?.ok) {
          throw new Error(
            data?.error || `No se pudieron cargar los huecos (${res.status})`,
          );
        }

        const nextSlots = Array.isArray(data.slots) ? data.slots : [];
        setManualSlots(nextSlots);
        setManualClosedReason(data.closedReason ?? null);
        setManualTime((prev) =>
          nextSlots.some((slot) => slot.label === prev)
            ? prev
            : (nextSlots[0]?.label ?? ""),
        );
      } catch (err) {
        if (controller.signal.aborted) return;
        setManualSlots([]);
        setManualTime("");
        setSlotsError(
          err instanceof Error
            ? err.message
            : "No se pudieron cargar los huecos.",
        );
      } finally {
        if (!controller.signal.aborted) {
          setSlotsLoading(false);
        }
      }
    })();

    return () => {
      controller.abort();
    };
  }, [
    isManualOpen,
    authState,
    businessId,
    manualServiceId,
    manualDate,
    slotsReloadTick,
    handleUnauthorized,
  ]);

  useEffect(() => {
    if (!isManualOpen) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape" && !manualSubmitting) {
        setIsManualOpen(false);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [isManualOpen, manualSubmitting]);

  useEffect(() => {
    if (!editingAppt) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape" && !editSubmitting && !editDeleting) {
        clearEditState();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [editingAppt, editSubmitting, editDeleting, clearEditState]);

  function handleBusinessIdChange(value: string) {
    setBusinessId(value);
    setAppointments([]);
    setServices([]);
    setBusinessTimeZone(DEFAULT_TIME_ZONE);
    clearManualState();
    clearEditState();
    window.localStorage.setItem("cita_business_id", value.trim());
  }

  function handleOpenManualModal() {
    if (!UUID_REGEX.test(businessId.trim())) return;
    const active = services.filter((service) => service.isActive);
    setManualServiceId(active[0]?.id ?? "");
    setManualDate(todayInTimeZone(businessTimeZone));
    setManualTime("");
    setManualSlots([]);
    setManualClosedReason(null);
    setSlotsError(null);
    setManualCustomerName("");
    setManualCustomerPhone("");
    setManualCustomerEmail("");
    setManualNotes("");
    setManualError(null);
    setIsManualOpen(true);
  }

  function handleCloseManualModal() {
    if (manualSubmitting) return;
    setIsManualOpen(false);
  }

  function handleOpenEditModal(appt: AppointmentItem) {
    setEditingAppt(appt);
    setEditServiceId(appt.serviceId || services[0]?.id || "");
    setEditDate(appt.date);
    setEditTime(appt.startTime);
    setEditStatus(appt.status === "cancelled" ? "cancelled" : "confirmed");
    setEditCustomerName(appt.customerName);
    setEditCustomerPhone(appt.customerPhone ?? "");
    setEditCustomerEmail(appt.customerEmail ?? "");
    setEditNotes(appt.notes ?? "");
    setEditNotifyCustomer(false);
    setConfirmDeleteStep(false);
    setEditError(null);
  }

  function handleCloseEditModal() {
    if (editSubmitting || editDeleting) return;
    clearEditState();
  }

  async function handleSaveEditAppointment(e: FormEvent) {
    e.preventDefault();
    if (!editingAppt || editSubmitting || editDeleting) return;

    const trimmedBusinessId = businessId.trim();
    if (!UUID_REGEX.test(trimmedBusinessId)) {
      setEditError("El Business ID no es un UUID v\u00e1lido.");
      return;
    }

    if (!UUID_REGEX.test(editServiceId)) {
      setEditError("Selecciona un servicio v\u00e1lido.");
      return;
    }

    if (!isValidIsoDate(editDate)) {
      setEditError("Selecciona una fecha v\u00e1lida.");
      return;
    }

    if (!TIME_REGEX.test(editTime)) {
      setEditError("Indica una hora v\u00e1lida en formato HH:mm.");
      return;
    }

    const trimmedName = editCustomerName.trim();
    if (trimmedName.length < 2 || trimmedName.length > 120) {
      setEditError("El nombre del cliente debe tener entre 2 y 120 caracteres.");
      return;
    }

    const trimmedPhone = editCustomerPhone.trim();
    if (
      trimmedPhone &&
      (trimmedPhone.length > 30 || !normalizeAndValidateManualPhone(trimmedPhone))
    ) {
      setEditError(
        "El tel\u00e9fono debe tener entre 9 y 15 d\u00edgitos (prefijo + opcional) o dejarse vac\u00edo.",
      );
      return;
    }

    const trimmedEmail = editCustomerEmail.trim();
    if (
      trimmedEmail &&
      (trimmedEmail.length > 254 || !CUSTOMER_EMAIL_REGEX.test(trimmedEmail))
    ) {
      setEditError("El email indicado no tiene un formato v\u00e1lido.");
      return;
    }

    const trimmedNotes = editNotes.trim();
    if (trimmedNotes.length > 500) {
      setEditError("Las notas no pueden superar los 500 caracteres.");
      return;
    }

    setEditSubmitting(true);
    setEditError(null);
    try {
      const res = await fetch("/api/appointments", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          businessId: trimmedBusinessId,
          appointmentId: editingAppt.id,
          action: "update",
          serviceId: editServiceId,
          date: editDate,
          time: editTime,
          status: editStatus,
          customerName: trimmedName,
          customerPhone: trimmedPhone || null,
          customerEmail: trimmedEmail || null,
          notes: trimmedNotes || null,
          notifyCustomer: Boolean(editNotifyCustomer && trimmedEmail),
        }),
      });

      if (res.status === 401) {
        handleUnauthorized();
        return;
      }

      const data = (await res.json().catch(() => null)) as {
        ok?: boolean;
        error?: string;
      } | null;

      if (!res.ok || !data?.ok) {
        throw new Error(data?.error || "No se pudo guardar los cambios de la cita.");
      }

      clearEditState();
      await loadAppointments(trimmedBusinessId);
      setHistoryRefreshKey((k) => k + 1);
    } catch (err) {
      setEditError(
        err instanceof Error
          ? err.message
          : "No se pudo guardar los cambios de la cita.",
      );
    } finally {
      setEditSubmitting(false);
    }
  }

  async function handleDeleteAppointment() {
    if (!editingAppt || editSubmitting || editDeleting) return;

    const trimmedBusinessId = businessId.trim();
    if (!UUID_REGEX.test(trimmedBusinessId)) {
      setEditError("El Business ID no es un UUID v\u00e1lido.");
      return;
    }

    setEditDeleting(true);
    setEditError(null);
    try {
      const params = new URLSearchParams({
        businessId: trimmedBusinessId,
        appointmentId: editingAppt.id,
      });
      const res = await fetch(`/api/appointments?${params.toString()}`, {
        method: "DELETE",
      });

      if (res.status === 401) {
        handleUnauthorized();
        return;
      }

      const data = (await res.json().catch(() => null)) as {
        ok?: boolean;
        error?: string;
      } | null;

      if (!res.ok || !data?.ok) {
        throw new Error(data?.error || "No se pudo eliminar la cita.");
      }

      clearEditState();
      await loadAppointments(trimmedBusinessId);
      setHistoryRefreshKey((k) => k + 1);
    } catch (err) {
      setEditError(
        err instanceof Error ? err.message : "No se pudo eliminar la cita.",
      );
    } finally {
      setEditDeleting(false);
    }
  }

  async function handleLogin(e: FormEvent) {
    e.preventDefault();
    if (!password.trim() || authLoading) return;

    setAuthLoading(true);
    setAuthError(null);
    try {
      const res = await fetch("/api/admin/auth", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ password }),
      });

      const data = (await res.json().catch(() => null)) as {
        ok?: boolean;
        error?: string;
      } | null;

      if (!res.ok || !data?.ok) {
        throw new Error(data?.error || "No se pudo iniciar sesión.");
      }

      setPassword("");
      setAuthState("authenticated");
    } catch (err) {
      setAuthError(
        err instanceof Error ? err.message : "No se pudo iniciar sesión.",
      );
    } finally {
      setAuthLoading(false);
    }
  }

  async function handleLogout() {
    setAuthLoading(true);
    try {
      await fetch("/api/admin/auth", { method: "DELETE" });
    } finally {
      setAppointments([]);
      setServices([]);
      setChunks([]);
      setBusinessTimeZone(DEFAULT_TIME_ZONE);
      clearManualState();
      clearEditState();
      setPassword("");
      setAuthError(null);
      setAuthState("unauthenticated");
      setAuthLoading(false);
    }
  }

  async function handleCreateManualAppointment(e: FormEvent) {
    e.preventDefault();
    if (manualSubmitting || slotsLoading) return;

    const trimmedBusinessId = businessId.trim();
    if (!UUID_REGEX.test(trimmedBusinessId)) {
      setManualError("El Business ID no es un UUID válido.");
      return;
    }

    const currentActiveServices = services.filter((s) => s.isActive);
    if (
      !UUID_REGEX.test(manualServiceId) ||
      !currentActiveServices.some((s) => s.id === manualServiceId)
    ) {
      setManualError("Selecciona un servicio activo.");
      return;
    }

    if (!isValidIsoDate(manualDate)) {
      setManualError("Selecciona una fecha válida.");
      return;
    }

    if (
      !TIME_REGEX.test(manualTime) ||
      !manualSlots.some((slot) => slot.label === manualTime)
    ) {
      setManualError("Selecciona un hueco libre disponible.");
      return;
    }

    const trimmedName = manualCustomerName.trim();
    if (trimmedName.length < 2 || trimmedName.length > 120) {
      setManualError(
        "El nombre del cliente debe tener entre 2 y 120 caracteres.",
      );
      return;
    }

    const trimmedPhone = manualCustomerPhone.trim();
    if (
      !trimmedPhone ||
      trimmedPhone.length > 30 ||
      !normalizeAndValidateManualPhone(trimmedPhone)
    ) {
      setManualError(
        "El teléfono es obligatorio y debe tener entre 9 y 15 dígitos (con prefijo + opcional, sin secuencias ficticias).",
      );
      return;
    }

    const trimmedEmail = manualCustomerEmail.trim();
    if (
      trimmedEmail &&
      (trimmedEmail.length > 254 || !CUSTOMER_EMAIL_REGEX.test(trimmedEmail))
    ) {
      setManualError("El email indicado no tiene un formato válido.");
      return;
    }

    const trimmedNotes = manualNotes.trim();
    if (trimmedNotes.length > 500) {
      setManualError("Las notas no pueden superar los 500 caracteres.");
      return;
    }

    const payload: {
      businessId: string;
      serviceId: string;
      date: string;
      time: string;
      customerName: string;
      customerPhone: string;
      customerEmail?: string;
      notes?: string;
    } = {
      businessId: trimmedBusinessId,
      serviceId: manualServiceId,
      date: manualDate,
      time: manualTime,
      customerName: trimmedName,
      customerPhone: trimmedPhone,
    };

    if (trimmedEmail) {
      payload.customerEmail = trimmedEmail;
    }
    if (trimmedNotes) {
      payload.notes = trimmedNotes;
    }

    setManualSubmitting(true);
    setManualError(null);
    try {
      const res = await fetch("/api/appointments", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });

      if (res.status === 401) {
        handleUnauthorized();
        return;
      }

      const data = (await res.json().catch(() => null)) as {
        ok?: boolean;
        error?: string;
      } | null;

      if (res.status === 409) {
        setManualError(
          data?.error ||
            "Ese hueco ya no está disponible. Se han actualizado los huecos.",
        );
        setSlotsReloadTick((prev) => prev + 1);
        return;
      }

      if (!res.ok || !data?.ok) {
        throw new Error(data?.error || "No se pudo crear la cita manual.");
      }

      clearManualState();
      await loadAppointments(trimmedBusinessId);
      setHistoryRefreshKey((k) => k + 1);
    } catch (err) {
      setManualError(
        err instanceof Error ? err.message : "No se pudo crear la cita manual.",
      );
    } finally {
      setManualSubmitting(false);
    }
  }

  async function handleCancelAppointment(appointmentId: string) {
    const trimmedBusinessId = businessId.trim();
    if (!UUID_REGEX.test(trimmedBusinessId) || cancellingId) return;

    setCancellingId(appointmentId);
    setAgendaError(null);
    try {
      const res = await fetch("/api/appointments", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          businessId: trimmedBusinessId,
          appointmentId,
          status: "cancelled",
        }),
      });

      if (res.status === 401) {
        handleUnauthorized();
        return;
      }

      const data = (await res.json().catch(() => null)) as {
        ok?: boolean;
        error?: string;
      } | null;

      if (!res.ok || !data?.ok) {
        throw new Error(data?.error || "No se pudo cancelar la cita.");
      }

      await loadAppointments(trimmedBusinessId);
      setHistoryRefreshKey((k) => k + 1);
    } catch (err) {
      setAgendaError(
        err instanceof Error ? err.message : "No se pudo cancelar la cita.",
      );
    } finally {
      setCancellingId(null);
    }
  }

  async function handleAnonymizeAppointment(appt: AppointmentItem) {
    const trimmedBusinessId = businessId.trim();
    if (!UUID_REGEX.test(trimmedBusinessId) || anonymizingId) return;

    const confirmed = window.confirm(
      `¿Anonimizar los datos personales de "${appt.customerName}" (RGPD)? Esta acción elimina nombre, teléfono, email y notas de forma irreversible, pero conserva la fila en el historial (y cancela la cita si sigue confirmada y es futura). Para borrar el registro por completo usa «Editar → Eliminar cita definitivamente».`,
    );
    if (!confirmed) return;

    setAnonymizingId(appt.id);
    setAgendaError(null);
    try {
      const res = await fetch("/api/appointments", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          businessId: trimmedBusinessId,
          appointmentId: appt.id,
          action: "anonymize",
        }),
      });

      if (res.status === 401) {
        handleUnauthorized();
        return;
      }

      const data = (await res.json().catch(() => null)) as {
        ok?: boolean;
        error?: string;
      } | null;

      if (!res.ok || !data?.ok) {
        throw new Error(data?.error || "No se pudo anonimizar la cita.");
      }

      await loadAppointments(trimmedBusinessId);
      setHistoryRefreshKey((k) => k + 1);
    } catch (err) {
      setAgendaError(
        err instanceof Error ? err.message : "No se pudo anonimizar la cita.",
      );
    } finally {
      setAnonymizingId(null);
    }
  }

  async function handleAddKnowledge(e: FormEvent) {
    e.preventDefault();
    const trimmedBusinessId = businessId.trim();
    const content = newChunkText.trim();
    if (!UUID_REGEX.test(trimmedBusinessId) || !content || savingChunk) return;

    setSavingChunk(true);
    setKnowledgeError(null);
    try {
      const res = await fetch("/api/knowledge", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          businessId: trimmedBusinessId,
          content,
        }),
      });

      if (res.status === 401) {
        handleUnauthorized();
        return;
      }

      const data = (await res.json().catch(() => null)) as {
        ok?: boolean;
        error?: string;
      } | null;

      if (!res.ok || !data?.ok) {
        throw new Error(
          data?.error || "No se pudo guardar el bloque de conocimiento.",
        );
      }

      setNewChunkText("");
      await loadKnowledge(trimmedBusinessId);
    } catch (err) {
      setKnowledgeError(
        err instanceof Error
          ? err.message
          : "No se pudo guardar el bloque de conocimiento.",
      );
    } finally {
      setSavingChunk(false);
    }
  }

  function handleStartEditKnowledge(chunk: { id: string; content: string }) {
    if (updatingChunkId || deletingChunkId) return;
    setKnowledgeError(null);
    setEditingChunkId(chunk.id);
    setEditingChunkContent(chunk.content);
  }

  function handleCancelEditKnowledge() {
    if (updatingChunkId) return;
    setEditingChunkId(null);
    setEditingChunkContent("");
  }

  async function handleSaveEditKnowledge(chunkId: string) {
    const trimmedBusinessId = businessId.trim();
    const trimmedContent = editingChunkContent.trim();
    if (
      !UUID_REGEX.test(trimmedBusinessId) ||
      updatingChunkId ||
      deletingChunkId
    ) {
      return;
    }
    if (!trimmedContent) {
      setKnowledgeError("El contenido del bloque no puede quedar vac\u00edo.");
      return;
    }

    setUpdatingChunkId(chunkId);
    setKnowledgeError(null);
    try {
      const res = await fetch("/api/knowledge", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          businessId: trimmedBusinessId,
          id: chunkId,
          content: trimmedContent,
        }),
      });

      if (res.status === 401) {
        handleUnauthorized();
        return;
      }

      const data = (await res.json().catch(() => null)) as {
        ok?: boolean;
        error?: string;
      } | null;

      if (!res.ok || !data?.ok) {
        throw new Error(data?.error || "No se pudo actualizar el bloque.");
      }

      setEditingChunkId(null);
      setEditingChunkContent("");
      await loadKnowledge(trimmedBusinessId);
    } catch (err) {
      setKnowledgeError(
        err instanceof Error
          ? err.message
          : "No se pudo actualizar el bloque.",
      );
    } finally {
      setUpdatingChunkId(null);
    }
  }

  async function handleDeleteKnowledge(chunkId: string) {
    const trimmedBusinessId = businessId.trim();
    if (
      !UUID_REGEX.test(trimmedBusinessId) ||
      deletingChunkId ||
      updatingChunkId
    ) {
      return;
    }

    setDeletingChunkId(chunkId);
    setKnowledgeError(null);
    try {
      const res = await fetch(
        `/api/knowledge?businessId=${encodeURIComponent(trimmedBusinessId)}&id=${encodeURIComponent(chunkId)}`,
        { method: "DELETE" },
      );

      if (res.status === 401) {
        handleUnauthorized();
        return;
      }

      const data = (await res.json().catch(() => null)) as {
        ok?: boolean;
        error?: string;
      } | null;

      if (!res.ok || !data?.ok) {
        throw new Error(data?.error || "No se pudo borrar el bloque.");
      }

      if (editingChunkId === chunkId) {
        setEditingChunkId(null);
        setEditingChunkContent("");
      }

      await loadKnowledge(trimmedBusinessId);
    } catch (err) {
      setKnowledgeError(
        err instanceof Error ? err.message : "No se pudo borrar el bloque.",
      );
    } finally {
      setDeletingChunkId(null);
    }
  }

  if (authState === "checking") {
    return (
      <main
        style={{
          minHeight: "100vh",
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
          padding: "20px",
        }}
      >
        <p style={{ fontSize: "14px", color: "#475569" }}>
          Comprobando sesión...
        </p>
      </main>
    );
  }

  if (authState === "unconfigured") {
    return (
      <main
        style={{
          minHeight: "100vh",
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
          padding: "20px",
        }}
      >
        <div
          style={{
            width: "100%",
            maxWidth: "440px",
            backgroundColor: "#ffffff",
            border: "1px solid #fecaca",
            borderRadius: "14px",
            padding: "24px",
            boxShadow: "0 1px 3px rgba(15, 23, 42, 0.06)",
          }}
        >
          <h1 style={{ margin: "0 0 8px", fontSize: "18px", color: "#991b1b" }}>
            Panel bloqueado por seguridad
          </h1>
          <p style={{ margin: "0 0 16px", fontSize: "14px", color: "#475569" }}>
            Falta definir la variable <code>ADMIN_PASSWORD</code> (mínimo 8
            caracteres) en el entorno del servidor.
          </p>
          <Link
            href="/reservar"
            style={{
              fontSize: "13px",
              color: "#2563eb",
              textDecoration: "none",
              fontWeight: 600,
            }}
          >
            ← Volver al chat público
          </Link>
        </div>
      </main>
    );
  }

  if (authState !== "authenticated") {
    return (
      <main
        style={{
          position: "relative",
          minHeight: "100vh",
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
          padding: "20px",
          boxSizing: "border-box",
          overflow: "hidden",
        }}
      >
        <AdminVideoBackdrop src="/videos/admin-welcome-bg.mp4" />
        <div
          style={{
            position: "relative",
            zIndex: 1,
            width: "100%",
            maxWidth: "420px",
            backgroundColor: "rgba(255, 255, 255, 0.96)",
            backdropFilter: "blur(8px)",
            border: "1px solid rgba(226, 232, 240, 0.9)",
            borderRadius: "16px",
            padding: "26px 24px",
            boxShadow: "0 20px 45px rgba(15, 23, 42, 0.35)",
          }}
        >
          <AdminTimeGreeting />
          <h1 style={{ margin: "0 0 6px", fontSize: "20px", fontWeight: 700 }}>
            Panel de administración
          </h1>
          <p style={{ margin: "0 0 18px", fontSize: "13px", color: "#64748b" }}>
            Introduce la contraseña para gestionar la agenda y la base de
            conocimiento IA.
          </p>

          <form
            onSubmit={handleLogin}
            style={{ display: "flex", flexDirection: "column", gap: "12px" }}
          >
            <div>
              <label
                htmlFor="adminPassword"
                style={{
                  display: "block",
                  fontSize: "12px",
                  fontWeight: 600,
                  color: "#334155",
                  marginBottom: "6px",
                }}
              >
                Contraseña
              </label>
              <input
                id="adminPassword"
                type="password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="Introduce tu clave..."
                autoFocus
                disabled={authLoading}
                style={{
                  width: "100%",
                  boxSizing: "border-box",
                  fontSize: "14px",
                  padding: "9px 12px",
                  borderRadius: "8px",
                  border: "1px solid #cbd5e1",
                  outline: "none",
                }}
              />
            </div>

            {authError && (
              <div
                style={{
                  padding: "10px 12px",
                  borderRadius: "8px",
                  backgroundColor: "#fef2f2",
                  border: "1px solid #fecaca",
                  color: "#b91c1c",
                  fontSize: "12px",
                }}
              >
                {authError}
              </div>
            )}

            <button
              type="submit"
              disabled={authLoading || !password.trim()}
              style={{
                padding: "10px 14px",
                fontSize: "14px",
                fontWeight: 600,
                borderRadius: "8px",
                border: "none",
                backgroundColor:
                  authLoading || !password.trim() ? "#93c5fd" : "#0f172a",
                color: "#ffffff",
                cursor:
                  authLoading || !password.trim() ? "not-allowed" : "pointer",
              }}
            >
              {authLoading ? "Verificando..." : "Entrar al panel"}
            </button>
          </form>

          <div style={{ marginTop: "16px", textAlign: "center" }}>
            <Link
              href="/reservar"
              style={{
                fontSize: "12px",
                color: "#2563eb",
                textDecoration: "none",
              }}
            >
              ← Volver al chat de pacientes
            </Link>
          </div>
        </div>
      </main>
    );
  }

  const isBusinessIdValid = UUID_REGEX.test(businessId.trim());
  const activeServices = services.filter((service) => service.isActive);
  const confirmedCount = appointments.filter(
    (a) => a.status === "confirmed",
  ).length;
  const cancelledCount = appointments.filter(
    (a) => a.status === "cancelled",
  ).length;
  const visibleAppointments = appointments.filter((a) => a.status === agendaTab);
  const visibleCount = agendaTab === "confirmed" ? confirmedCount : cancelledCount;

  const handleHistorySubmit = (e: FormEvent) => {
    e.preventDefault();
    setHistoryOffset(0);
    setHistoryAppliedFilters({
      q: historyQuery.trim(),
      from: historyFrom,
      to: historyTo,
      status: historyStatus,
    });
  };

  const handleHistoryReset = () => {
    setHistoryQuery("");
    setHistoryFrom("");
    setHistoryTo("");
    setHistoryStatus("all");
    setHistoryOffset(0);
    setHistoryAppliedFilters({ q: "", from: "", to: "", status: "all" });
  };

  const isNavItemActive = (item: AdminSection) =>
    activeSection === item || (item === "horario" && activeSection === "calendario");

  const historyRangeStart = historyAppointments.length > 0 ? historyOffset + 1 : 0;
  const historyRangeEnd = historyOffset + historyAppointments.length;
  const isHistoryFiltered =
    Boolean(historyAppliedFilters.q) ||
    Boolean(historyAppliedFilters.from) ||
    Boolean(historyAppliedFilters.to) ||
    historyAppliedFilters.status !== "all";

  return (
    <main style={{ minHeight: "100vh", padding: "20px", boxSizing: "border-box" }}>
      <style>{`
        .admin-shell {
          max-width: 1340px;
          margin: 0 auto;
          display: flex;
          flex-direction: column;
          gap: 16px;
        }
        .admin-layout {
          display: grid;
          grid-template-columns: 236px minmax(0, 1fr);
          gap: 16px;
          align-items: start;
        }
        .admin-sidebar {
          background-color: #ffffff;
          border: 1px solid #e2e8f0;
          border-radius: 14px;
          padding: 10px;
          box-shadow: 0 1px 3px rgba(15, 23, 42, 0.06);
          display: flex;
          flex-direction: column;
          gap: 4px;
          position: sticky;
          top: 16px;
        }
        .admin-nav-btn {
          width: 100%;
          display: flex;
          align-items: center;
          justify-content: space-between;
          gap: 8px;
          padding: 9px 11px;
          border-radius: 9px;
          border: 1px solid transparent;
          background-color: transparent;
          color: #334155;
          font-size: 13px;
          font-weight: 500;
          text-align: left;
          cursor: pointer;
          font-family: inherit;
        }
        .admin-nav-btn:hover {
          background-color: #f1f5f9;
        }
        .admin-nav-btn.is-active {
          background-color: #eff6ff;
          border-color: #bfdbfe;
          color: #1d4ed8;
          font-weight: 600;
        }
        .admin-nav-badge {
          font-size: 11px;
          font-weight: 600;
          padding: 1px 7px;
          border-radius: 999px;
          background-color: #f1f5f9;
          color: #475569;
          white-space: nowrap;
        }
        .admin-nav-btn.is-active .admin-nav-badge {
          background-color: #dbeafe;
          color: #1d4ed8;
        }
        .admin-content {
          min-width: 0;
          display: flex;
          flex-direction: column;
          gap: 12px;
        }
        .history-filter-grid {
          display: grid;
          grid-template-columns: minmax(200px, 1.8fr) repeat(3, minmax(125px, 1fr)) auto auto;
          gap: 8px;
          align-items: end;
        }
        .manual-row {
          display: grid;
          grid-template-columns: 1fr 1fr;
          gap: 12px;
        }
        @media (max-width: 980px) {
          .admin-layout {
            grid-template-columns: 1fr;
          }
          .admin-sidebar {
            position: static;
            flex-direction: row;
            flex-wrap: wrap;
          }
          .admin-nav-btn {
            width: auto;
          }
          .history-filter-grid {
            grid-template-columns: 1fr 1fr;
          }
        }
        @media (max-width: 520px) {
          .manual-row {
            grid-template-columns: 1fr;
          }
          .history-filter-grid {
            grid-template-columns: 1fr;
          }
        }
      `}</style>

      <div className="admin-shell">
        <header
          style={{
            backgroundColor: "#ffffff",
            border: "1px solid #e2e8f0",
            borderRadius: "14px",
            padding: "14px 18px",
            boxShadow: "0 1px 3px rgba(15, 23, 42, 0.06)",
          }}
        >
          <div
            style={{
              display: "flex",
              alignItems: "center",
              justifyContent: "space-between",
              flexWrap: "wrap",
              gap: "12px",
            }}
          >
            <div>
              <h1 style={{ margin: 0, fontSize: "18px", fontWeight: 700 }}>
                {businessName} — Panel de administración
              </h1>
              <p style={{ margin: "2px 0 0", fontSize: "12px", color: "#64748b" }}>
                Gestión privada de agenda, historial, servicios y asistente IA
              </p>
            </div>

            <div
              style={{
                display: "flex",
                gap: "8px",
                alignItems: "center",
                flexWrap: "wrap",
              }}
            >
              <Link
                href="/presentacion-ia"
                style={{
                  fontSize: "12px",
                  fontWeight: 600,
                  padding: "6px 10px",
                  borderRadius: "8px",
                  border: "1px solid #bfdbfe",
                  backgroundColor: "#eff6ff",
                  color: "#1d4ed8",
                  textDecoration: "none",
                  whiteSpace: "nowrap",
                }}
              >
                Presentaci&oacute;n Cita-AI
              </Link>
              <Link
                href="/reservar"
                style={{
                  fontSize: "12px",
                  padding: "6px 10px",
                  borderRadius: "8px",
                  border: "1px solid #cbd5e1",
                  backgroundColor: "#ffffff",
                  color: "#0f172a",
                  textDecoration: "none",
                  whiteSpace: "nowrap",
                }}
              >
                Abrir chat público
              </Link>

              <button
                type="button"
                onClick={() => void handleLogout()}
                disabled={authLoading}
                style={{
                  fontSize: "12px",
                  padding: "6px 10px",
                  borderRadius: "8px",
                  border: "1px solid #fecaca",
                  backgroundColor: "#fef2f2",
                  color: "#b91c1c",
                  cursor: authLoading ? "wait" : "pointer",
                }}
              >
                Cerrar sesión
              </button>
            </div>
          </div>

        </header>

        <div className="admin-layout">
          <nav className="admin-sidebar" aria-label="Secciones del panel">
            <button
              type="button"
              onClick={() => navigateSection("agenda")}
              className={`admin-nav-btn${isNavItemActive("agenda") ? " is-active" : ""}`}
            >
              <span>Agenda</span>
              <span className="admin-nav-badge">{confirmedCount}</span>
            </button>
            <button
              type="button"
              onClick={() => navigateSection("historial")}
              className={`admin-nav-btn${isNavItemActive("historial") ? " is-active" : ""}`}
            >
              <span>Historial</span>
              {historyTotal > 0 && (
                <span className="admin-nav-badge">{historyTotal}</span>
              )}
            </button>
            <button
              type="button"
              onClick={() => navigateSection("servicios")}
              className={`admin-nav-btn${isNavItemActive("servicios") ? " is-active" : ""}`}
            >
              <span>Servicios y tarifas</span>
              <span className="admin-nav-badge">{services.length}</span>
            </button>
            <button
              type="button"
              onClick={() => navigateSection("horario")}
              className={`admin-nav-btn${isNavItemActive("horario") ? " is-active" : ""}`}
            >
              <span>Horario y calendario</span>
            </button>
            <button
              type="button"
              onClick={() => navigateSection("conocimiento")}
              className={`admin-nav-btn${isNavItemActive("conocimiento") ? " is-active" : ""}`}
            >
              <span>Conocimiento IA</span>
              <span className="admin-nav-badge">{chunks.length}</span>
            </button>
          </nav>

          <div className="admin-content">
            {activeSection === "agenda" && (
              <>
                {agendaHasMore && (
                  <div
                    style={{
                      padding: "10px 14px",
                      borderRadius: "10px",
                      backgroundColor: "#fffbeb",
                      border: "1px solid #fde68a",
                      color: "#92400e",
                      fontSize: "12px",
                      display: "flex",
                      alignItems: "center",
                      justifyContent: "space-between",
                      gap: "10px",
                      flexWrap: "wrap",
                    }}
                  >
                    <span>
                      Mostrando las primeras {appointments.length} citas de {agendaTotal} (hoy y futuras).
                    </span>
                    <button
                      type="button"
                      onClick={() => navigateSection("historial")}
                      style={{
                        fontSize: "12px",
                        fontWeight: 600,
                        padding: "4px 10px",
                        borderRadius: "7px",
                        border: "1px solid #fcd34d",
                        backgroundColor: "#ffffff",
                        color: "#92400e",
                        cursor: "pointer",
                      }}
                    >
                      Buscar en Historial
                    </button>
                  </div>
                )}
                <section
                  style={{
                    backgroundColor: "#ffffff",
                    border: "1px solid #e2e8f0",
                    borderRadius: "14px",
                    boxShadow: "0 1px 3px rgba(15, 23, 42, 0.06)",
                    display: "flex",
                    flexDirection: "column",
                    minHeight: "62vh",
                    maxHeight: "78vh",
                    overflow: "hidden",
                  }}
                >
            <header
              style={{
                padding: "14px 16px",
                borderBottom: "1px solid #e2e8f0",
                display: "flex",
                alignItems: "center",
                justifyContent: "space-between",
                flexWrap: "wrap",
                gap: "8px",
              }}
            >
              <div>
                <h2 style={{ margin: 0, fontSize: "16px", fontWeight: 700 }}>
                  Agenda ({visibleCount})
                </h2>
                <p style={{ margin: "2px 0 0", fontSize: "12px", color: "#64748b" }}>
                  {agendaTab === "confirmed" ? "Citas de hoy y futuras confirmadas (auto-actualización 30 s)" : "Citas de hoy y futuras canceladas"}
                </p>
              </div>
              <div
                style={{
                  display: "flex",
                  gap: "6px",
                  flexWrap: "wrap",
                  alignItems: "center",
                }}
              >
                <button
                  type="button"
                  onClick={handleOpenManualModal}
                  disabled={!isBusinessIdValid}
                  style={{
                    fontSize: "12px",
                    fontWeight: 600,
                    padding: "6px 10px",
                    borderRadius: "8px",
                    border: "none",
                    backgroundColor: isBusinessIdValid ? "#0f172a" : "#94a3b8",
                    color: "#ffffff",
                    cursor: isBusinessIdValid ? "pointer" : "not-allowed",
                    whiteSpace: "nowrap",
                  }}
                >
                  Nueva cita manual
                </button>
                <div
                  role="tablist"
                  aria-label="Filtrar agenda por estado"
                  style={{
                    display: "inline-flex",
                    padding: "2px",
                    borderRadius: "8px",
                    border: "1px solid #cbd5e1",
                    backgroundColor: "#f1f5f9",
                    gap: "2px",
                  }}
                >
                  <button
                    type="button"
                    role="tab"
                    aria-selected={agendaTab === "confirmed"}
                    onClick={() => setAgendaTab("confirmed")}
                    style={{
                      fontSize: "12px",
                      fontWeight: agendaTab === "confirmed" ? 600 : 500,
                      padding: "4px 10px",
                      borderRadius: "6px",
                      border: "none",
                      backgroundColor: agendaTab === "confirmed" ? "#ffffff" : "transparent",
                      color: agendaTab === "confirmed" ? "#0f172a" : "#475569",
                      boxShadow: agendaTab === "confirmed" ? "0 1px 2px rgba(15, 23, 42, 0.08)" : "none",
                      cursor: "pointer",
                      whiteSpace: "nowrap",
                    }}
                  >
                    Activas ({confirmedCount})
                  </button>
                  <button
                    type="button"
                    role="tab"
                    aria-selected={agendaTab === "cancelled"}
                    onClick={() => setAgendaTab("cancelled")}
                    style={{
                      fontSize: "12px",
                      fontWeight: agendaTab === "cancelled" ? 600 : 500,
                      padding: "4px 10px",
                      borderRadius: "6px",
                      border: "none",
                      backgroundColor: agendaTab === "cancelled" ? "#ffffff" : "transparent",
                      color: agendaTab === "cancelled" ? "#0f172a" : "#475569",
                      boxShadow: agendaTab === "cancelled" ? "0 1px 2px rgba(15, 23, 42, 0.08)" : "none",
                      cursor: "pointer",
                      whiteSpace: "nowrap",
                    }}
                  >
                    Canceladas ({cancelledCount})
                  </button>
                </div>
                <button
                  type="button"
                  onClick={() => void loadAppointments(businessId)}
                  disabled={agendaLoading}
                  style={{
                    fontSize: "12px",
                    padding: "6px 10px",
                    borderRadius: "8px",
                    border: "1px solid #cbd5e1",
                    backgroundColor: "#ffffff",
                    cursor: agendaLoading ? "wait" : "pointer",
                  }}
                >
                  {agendaLoading ? "..." : "Refrescar"}
                </button>
              </div>
            </header>

            <div
              style={{
                flex: 1,
                overflowY: "auto",
                padding: "14px 16px",
                display: "flex",
                flexDirection: "column",
                gap: "10px",
              }}
            >
              {agendaError && (
                <div
                  style={{
                    padding: "10px 12px",
                    borderRadius: "8px",
                    backgroundColor: "#fef2f2",
                    border: "1px solid #fecaca",
                    color: "#b91c1c",
                    fontSize: "12px",
                  }}
                >
                  {agendaError}
                </div>
              )}

              {!agendaLoading && visibleAppointments.length === 0 && (
                <p style={{ fontSize: "13px", color: "#64748b", margin: "8px 0" }}>
                  {agendaTab === "confirmed" ? "No hay citas activas." : "No hay citas canceladas."}
                </p>
              )}

              {visibleAppointments.map((appt) => {
                const isConfirmed = appt.status === "confirmed";
                const trimmedNotes = appt.notes?.trim() ?? "";
                return (
                  <div
                    key={appt.id}
                    style={{
                      border: "1px solid #e2e8f0",
                      borderRadius: "10px",
                      padding: "12px",
                      backgroundColor: isConfirmed ? "#ffffff" : "#f8fafc",
                      opacity: isConfirmed ? 1 : 0.72,
                      display: "flex",
                      justifyContent: "space-between",
                      alignItems: "flex-start",
                      gap: "10px",
                    }}
                  >
                    <div style={{ flex: 1, minWidth: 0 }}>
                      <div
                        style={{
                          display: "flex",
                          alignItems: "center",
                          flexWrap: "wrap",
                          gap: "8px",
                          marginBottom: "4px",
                        }}
                      >
                        <strong style={{ fontSize: "14px" }}>
                          {appt.date} · {appt.startTime}–{appt.endTime}
                        </strong>
                        <span
                          style={{
                            fontSize: "11px",
                            fontWeight: 600,
                            padding: "2px 7px",
                            borderRadius: "999px",
                            backgroundColor: isConfirmed
                              ? "#dcfce7"
                              : "#fee2e2",
                            color: isConfirmed ? "#166534" : "#991b1b",
                          }}
                        >
                          {isConfirmed ? "Confirmada" : "Cancelada"}
                        </span>
                      </div>
                      <div
                        style={{
                          fontSize: "13px",
                          color: "#1e293b",
                          overflowWrap: "anywhere",
                        }}
                      >
                        {appt.customerName} — {appt.serviceName}
                      </div>
                      {appt.customerPhone && (
                        <div
                          style={{
                            fontSize: "12px",
                            color: "#64748b",
                            marginTop: "2px",
                          }}
                        >
                          Tel: {appt.customerPhone}
                        </div>
                      )}
                      {appt.customerEmail && (
                        <div
                          style={{
                            fontSize: "12px",
                            color: "#64748b",
                            marginTop: "2px",
                            display: "flex",
                            flexWrap: "wrap",
                            gap: "6px",
                            alignItems: "center",
                            overflowWrap: "anywhere",
                          }}
                        >
                          <span>Email: {appt.customerEmail}</span>
                          {appt.reminderSentAt && (
                            <span
                              style={{
                                fontSize: "10px",
                                fontWeight: 600,
                                padding: "1px 6px",
                                borderRadius: "999px",
                                backgroundColor: "#e0f2fe",
                                color: "#0369a1",
                              }}
                            >
                              Recordatorio enviado
                            </span>
                          )}
                        </div>
                      )}
                      {trimmedNotes && (
                        <div
                          style={{
                            fontSize: "12px",
                            color: "#475569",
                            marginTop: "6px",
                            padding: "6px 8px",
                            borderRadius: "6px",
                            backgroundColor: isConfirmed
                              ? "#f8fafc"
                              : "#f1f5f9",
                            border: "1px solid #e2e8f0",
                            whiteSpace: "pre-wrap",
                            overflowWrap: "anywhere",
                          }}
                        >
                          Notas: {trimmedNotes}
                        </div>
                      )}
                    </div>

                    <div
                      style={{
                        display: "flex",
                        gap: "6px",
                        flexWrap: "wrap",
                        justifyContent: "flex-end",
                        flexShrink: 0,
                      }}
                    >
                      <button
                        type="button"
                        onClick={() => handleOpenEditModal(appt)}
                        disabled={
                          cancellingId === appt.id || anonymizingId === appt.id
                        }
                        style={{
                          fontSize: "12px",
                          padding: "6px 10px",
                          borderRadius: "8px",
                          border: "1px solid #bfdbfe",
                          backgroundColor: "#eff6ff",
                          color: "#1d4ed8",
                          fontWeight: 600,
                          cursor: "pointer",
                          whiteSpace: "nowrap",
                        }}
                      >
                        Editar
                      </button>
                      {isConfirmed && (
                        <button
                          type="button"
                          onClick={() => void handleCancelAppointment(appt.id)}
                          disabled={
                            cancellingId === appt.id || anonymizingId === appt.id
                          }
                          style={{
                            fontSize: "12px",
                            padding: "6px 10px",
                            borderRadius: "8px",
                            border: "1px solid #fecaca",
                            backgroundColor: "#fef2f2",
                            color: "#b91c1c",
                            cursor:
                              cancellingId === appt.id ? "wait" : "pointer",
                            whiteSpace: "nowrap",
                          }}
                        >
                          {cancellingId === appt.id ? "..." : "Cancelar"}
                        </button>
                      )}
                      {(appt.customerName !== "Cliente anonimizado" ||
                        Boolean(appt.customerPhone) ||
                        Boolean(appt.customerEmail) ||
                        Boolean(appt.notes)) && (
                        <button
                          type="button"
                          onClick={() => void handleAnonymizeAppointment(appt)}
                          disabled={
                            cancellingId === appt.id || anonymizingId === appt.id
                          }
                          style={{
                            fontSize: "12px",
                            padding: "6px 10px",
                            borderRadius: "8px",
                            border: "1px solid #cbd5e1",
                            backgroundColor: "#f8fafc",
                            color: "#334155",
                            cursor:
                              anonymizingId === appt.id ? "wait" : "pointer",
                            whiteSpace: "nowrap",
                          }}
                        >
                          {anonymizingId === appt.id ? "..." : "Anonimizar"}
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          </section>
              </>
            )}

            {activeSection === "historial" && (
              <section
                style={{
                  backgroundColor: "#ffffff",
                  border: "1px solid #e2e8f0",
                  borderRadius: "14px",
                  boxShadow: "0 1px 3px rgba(15, 23, 42, 0.06)",
                  display: "flex",
                  flexDirection: "column",
                  minHeight: "62vh",
                  overflow: "hidden",
                }}
              >
                <header
                  style={{
                    padding: "14px 16px",
                    borderBottom: "1px solid #e2e8f0",
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "space-between",
                    flexWrap: "wrap",
                    gap: "8px",
                  }}
                >
                  <div>
                    <h2 style={{ margin: 0, fontSize: "16px", fontWeight: 700 }}>
                      Historial de citas ({historyTotal})
                    </h2>
                    <p style={{ margin: "2px 0 0", fontSize: "12px", color: "#64748b" }}>
                      Visitas pasadas, futuras y canceladas con sus notas internas
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() =>
                      void loadHistory(businessId, historyOffset, historyAppliedFilters)
                    }
                    disabled={historyLoading}
                    style={{
                      fontSize: "12px",
                      padding: "6px 10px",
                      borderRadius: "8px",
                      border: "1px solid #cbd5e1",
                      backgroundColor: "#ffffff",
                      cursor: historyLoading ? "wait" : "pointer",
                    }}
                  >
                    {historyLoading ? "..." : "Refrescar"}
                  </button>
                </header>

                <div
                  style={{
                    padding: "12px 16px",
                    borderBottom: "1px solid #e2e8f0",
                    backgroundColor: "#f8fafc",
                    display: "flex",
                    flexDirection: "column",
                    gap: "10px",
                  }}
                >
                  <form onSubmit={handleHistorySubmit} className="history-filter-grid">
                    <div>
                      <label
                        htmlFor="historyQuery"
                        style={{
                          display: "block",
                          fontSize: "11px",
                          fontWeight: 600,
                          color: "#475569",
                          marginBottom: "4px",
                        }}
                      >
                        Buscar cliente o notas
                      </label>
                      <input
                        id="historyQuery"
                        type="text"
                        value={historyQuery}
                        onChange={(e) => setHistoryQuery(e.target.value)}
                        placeholder="Nombre, teléfono, email o notas..."
                        style={{
                          width: "100%",
                          boxSizing: "border-box",
                          fontSize: "12px",
                          padding: "7px 10px",
                          borderRadius: "8px",
                          border: "1px solid #cbd5e1",
                          backgroundColor: "#ffffff",
                        }}
                      />
                    </div>
                    <div>
                      <label
                        htmlFor="historyFrom"
                        style={{
                          display: "block",
                          fontSize: "11px",
                          fontWeight: 600,
                          color: "#475569",
                          marginBottom: "4px",
                        }}
                      >
                        Desde
                      </label>
                      <input
                        id="historyFrom"
                        type="date"
                        value={historyFrom}
                        onChange={(e) => setHistoryFrom(e.target.value)}
                        style={{
                          width: "100%",
                          boxSizing: "border-box",
                          fontSize: "12px",
                          padding: "6px 8px",
                          borderRadius: "8px",
                          border: "1px solid #cbd5e1",
                          backgroundColor: "#ffffff",
                        }}
                      />
                    </div>
                    <div>
                      <label
                        htmlFor="historyTo"
                        style={{
                          display: "block",
                          fontSize: "11px",
                          fontWeight: 600,
                          color: "#475569",
                          marginBottom: "4px",
                        }}
                      >
                        Hasta
                      </label>
                      <input
                        id="historyTo"
                        type="date"
                        value={historyTo}
                        onChange={(e) => setHistoryTo(e.target.value)}
                        style={{
                          width: "100%",
                          boxSizing: "border-box",
                          fontSize: "12px",
                          padding: "6px 8px",
                          borderRadius: "8px",
                          border: "1px solid #cbd5e1",
                          backgroundColor: "#ffffff",
                        }}
                      />
                    </div>
                    <div>
                      <label
                        htmlFor="historyStatus"
                        style={{
                          display: "block",
                          fontSize: "11px",
                          fontWeight: 600,
                          color: "#475569",
                          marginBottom: "4px",
                        }}
                      >
                        Estado
                      </label>
                      <select
                        id="historyStatus"
                        value={historyStatus}
                        onChange={(e) =>
                          setHistoryStatus(
                            e.target.value as "all" | "confirmed" | "cancelled",
                          )
                        }
                        style={{
                          width: "100%",
                          boxSizing: "border-box",
                          fontSize: "12px",
                          padding: "7px 8px",
                          borderRadius: "8px",
                          border: "1px solid #cbd5e1",
                          backgroundColor: "#ffffff",
                        }}
                      >
                        <option value="all">Todos</option>
                        <option value="confirmed">Confirmadas</option>
                        <option value="cancelled">Canceladas</option>
                      </select>
                    </div>
                    <button
                      type="submit"
                      disabled={historyLoading}
                      style={{
                        fontSize: "12px",
                        fontWeight: 600,
                        padding: "7px 14px",
                        borderRadius: "8px",
                        border: "none",
                        backgroundColor: "#0f172a",
                        color: "#ffffff",
                        cursor: historyLoading ? "wait" : "pointer",
                        whiteSpace: "nowrap",
                      }}
                    >
                      Filtrar
                    </button>
                    <button
                      type="button"
                      onClick={handleHistoryReset}
                      disabled={historyLoading}
                      style={{
                        fontSize: "12px",
                        padding: "7px 12px",
                        borderRadius: "8px",
                        border: "1px solid #cbd5e1",
                        backgroundColor: "#ffffff",
                        color: "#334155",
                        cursor: "pointer",
                        whiteSpace: "nowrap",
                      }}
                    >
                      Limpiar
                    </button>
                  </form>
                  <div style={{ fontSize: "11px", color: "#64748b", lineHeight: 1.45 }}>
                    Las <strong>notas</strong> se conservan junto con el historial para anotaciones administrativas y referencias internas opcionales (evita introducir datos clínicos sensibles).{" "}
                    <strong>Anonimizar</strong> borra datos personales y notas manteniendo la fila (RGPD);{" "}
                    <strong>Editar &rarr; Eliminar cita definitivamente</strong> borra el registro de la base de datos.
                  </div>
                </div>

                <div
                  style={{
                    flex: 1,
                    padding: "14px 16px",
                    display: "flex",
                    flexDirection: "column",
                    gap: "10px",
                  }}
                >
                  {historyError && (
                    <div
                      style={{
                        padding: "10px 12px",
                        borderRadius: "10px",
                        backgroundColor: "#fef2f2",
                        border: "1px solid #fecaca",
                        color: "#b91c1c",
                        fontSize: "12px",
                      }}
                    >
                      {historyError}
                    </div>
                  )}

                  {!historyError && historyLoading && historyAppointments.length === 0 && (
                    <div style={{ fontSize: "13px", color: "#64748b", padding: "12px 0" }}>
                      Cargando historial...
                    </div>
                  )}

                  {!historyError && !historyLoading && historyAppointments.length === 0 && (
                    <div style={{ fontSize: "13px", color: "#64748b", padding: "12px 0" }}>
                      {isHistoryFiltered
                        ? "No hay citas que coincidan con esos filtros."
                        : "Todavía no hay citas registradas en el historial."}
                    </div>
                  )}

                  {historyAppointments.map((appt) => {
                    const isConfirmed = appt.status === "confirmed";
                    const trimmedNotes = appt.notes?.trim() ?? "";
                    const canAnonymize =
                      appt.customerName !== "Cliente anonimizado" ||
                      Boolean(appt.customerPhone) ||
                      Boolean(appt.customerEmail) ||
                      Boolean(appt.notes);

                    return (
                      <div
                        key={appt.id}
                        style={{
                          border: "1px solid #e2e8f0",
                          borderRadius: "12px",
                          padding: "12px 14px",
                          backgroundColor: isConfirmed ? "#ffffff" : "#f8fafc",
                          display: "flex",
                          justifyContent: "space-between",
                          alignItems: "flex-start",
                          gap: "12px",
                          flexWrap: "wrap",
                        }}
                      >
                        <div style={{ minWidth: 0, flex: "1 1 280px" }}>
                          <div
                            style={{
                              display: "flex",
                              alignItems: "center",
                              gap: "8px",
                              flexWrap: "wrap",
                            }}
                          >
                            <strong style={{ fontSize: "13px", color: "#0f172a" }}>
                              {appt.date} &middot; {appt.startTime}&ndash;{appt.endTime}
                            </strong>
                            <span
                              style={{
                                fontSize: "11px",
                                fontWeight: 600,
                                padding: "2px 8px",
                                borderRadius: "999px",
                                backgroundColor: isConfirmed ? "#f0fdf4" : "#fef2f2",
                                color: isConfirmed ? "#15803d" : "#b91c1c",
                                border: isConfirmed
                                  ? "1px solid #bbf7d0"
                                  : "1px solid #fecaca",
                              }}
                            >
                              {isConfirmed ? "Confirmada" : "Cancelada"}
                            </span>
                          </div>
                          <div style={{ fontSize: "13px", color: "#0f172a", marginTop: "4px" }}>
                            {appt.customerName} &mdash;{" "}
                            <span style={{ color: "#475569" }}>{appt.serviceName}</span>
                          </div>
                          <div style={{ fontSize: "11px", color: "#64748b", marginTop: "2px" }}>
                            Tel: {appt.customerPhone || "—"}
                            {appt.customerEmail ? ` · Email: ${appt.customerEmail}` : ""}
                          </div>
                          <div
                            style={{
                              marginTop: "6px",
                              padding: "6px 8px",
                              borderRadius: "8px",
                              fontSize: "12px",
                              color: trimmedNotes ? "#334155" : "#94a3b8",
                              backgroundColor: trimmedNotes ? "#f8fafc" : "transparent",
                              border: trimmedNotes
                                ? "1px solid #cbd5e1"
                                : "1px dashed #e2e8f0",
                              whiteSpace: "pre-wrap",
                              overflowWrap: "anywhere",
                            }}
                          >
                            {trimmedNotes ? `Notas: ${trimmedNotes}` : "Sin notas internas"}
                          </div>
                        </div>

                        <div
                          style={{
                            display: "flex",
                            gap: "6px",
                            flexWrap: "wrap",
                            justifyContent: "flex-end",
                            flexShrink: 0,
                          }}
                        >
                          <button
                            type="button"
                            onClick={() => handleOpenEditModal(appt)}
                            disabled={cancellingId === appt.id || anonymizingId === appt.id}
                            style={{
                              fontSize: "12px",
                              padding: "6px 10px",
                              borderRadius: "8px",
                              border: "1px solid #bfdbfe",
                              backgroundColor: "#eff6ff",
                              color: "#1d4ed8",
                              fontWeight: 600,
                              cursor: "pointer",
                              whiteSpace: "nowrap",
                            }}
                          >
                            {trimmedNotes ? "Editar" : "Editar / Nota"}
                          </button>
                          {isConfirmed && (
                            <button
                              type="button"
                              onClick={() => void handleCancelAppointment(appt.id)}
                              disabled={cancellingId === appt.id || anonymizingId === appt.id}
                              style={{
                                fontSize: "12px",
                                padding: "6px 10px",
                                borderRadius: "8px",
                                border: "1px solid #fecaca",
                                backgroundColor: "#fef2f2",
                                color: "#b91c1c",
                                cursor: cancellingId === appt.id ? "wait" : "pointer",
                                whiteSpace: "nowrap",
                              }}
                            >
                              {cancellingId === appt.id ? "..." : "Cancelar"}
                            </button>
                          )}
                          {canAnonymize && (
                            <button
                              type="button"
                              onClick={() => void handleAnonymizeAppointment(appt)}
                              disabled={cancellingId === appt.id || anonymizingId === appt.id}
                              style={{
                                fontSize: "12px",
                                padding: "6px 10px",
                                borderRadius: "8px",
                                border: "1px solid #cbd5e1",
                                backgroundColor: "#f8fafc",
                                color: "#334155",
                                cursor: anonymizingId === appt.id ? "wait" : "pointer",
                                whiteSpace: "nowrap",
                              }}
                            >
                              {anonymizingId === appt.id ? "..." : "Anonimizar"}
                            </button>
                          )}
                        </div>
                      </div>
                    );
                  })}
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
                    gap: "8px",
                    fontSize: "12px",
                    color: "#475569",
                  }}
                >
                  <span>
                    {historyTotal > 0
                      ? `Mostrando ${historyRangeStart}–${historyRangeEnd} de ${historyTotal}`
                      : "Sin resultados"}
                  </span>
                  <div style={{ display: "flex", gap: "6px" }}>
                    <button
                      type="button"
                      disabled={historyOffset === 0 || historyLoading}
                      onClick={() =>
                        setHistoryOffset((prev) => Math.max(0, prev - HISTORY_PAGE_SIZE))
                      }
                      style={{
                        fontSize: "12px",
                        padding: "5px 10px",
                        borderRadius: "7px",
                        border: "1px solid #cbd5e1",
                        backgroundColor:
                          historyOffset === 0 ? "#f1f5f9" : "#ffffff",
                        color: historyOffset === 0 ? "#94a3b8" : "#0f172a",
                        cursor:
                          historyOffset === 0 || historyLoading
                            ? "not-allowed"
                            : "pointer",
                      }}
                    >
                      &larr; Anterior
                    </button>
                    <button
                      type="button"
                      disabled={!historyHasMore || historyLoading}
                      onClick={() =>
                        setHistoryOffset((prev) => prev + HISTORY_PAGE_SIZE)
                      }
                      style={{
                        fontSize: "12px",
                        padding: "5px 10px",
                        borderRadius: "7px",
                        border: "1px solid #cbd5e1",
                        backgroundColor: !historyHasMore ? "#f1f5f9" : "#ffffff",
                        color: !historyHasMore ? "#94a3b8" : "#0f172a",
                        cursor:
                          !historyHasMore || historyLoading
                            ? "not-allowed"
                            : "pointer",
                      }}
                    >
                      Siguiente &rarr;
                    </button>
                  </div>
                </footer>
              </section>
            )}

            {(activeSection === "servicios" ||
              activeSection === "horario" ||
              activeSection === "calendario") && (
              <div
                style={{
                  backgroundColor: activeSection === "calendario" ? "transparent" : "#ffffff",
                  border: activeSection === "calendario" ? "none" : "1px solid #e2e8f0",
                  borderRadius: "14px",
                  padding: activeSection === "calendario" ? "0" : "16px",
                  boxShadow:
                    activeSection === "calendario"
                      ? "none"
                      : "0 1px 3px rgba(15, 23, 42, 0.06)",
                }}
              >
                <AdminCatalogConfig
                  businessId={businessId}
                  refreshKey={catalogRefreshKey}
                  mode={
                    activeSection === "servicios"
                      ? "services"
                      : activeSection === "calendario"
                        ? "calendar"
                        : "schedule"
                  }
                  onOpenCalendarPage={() => navigateSection("calendario")}
                  onCloseCalendarPage={() => navigateSection("horario")}
                  onCatalogChanged={() => {
                    setCatalogRefreshKey((k) => k + 1);
                    void loadAppointments(businessId);
                  }}
                  onUnauthorized={handleUnauthorized}
                />

                {activeSection === "horario" && (
                  <details style={{ marginTop: "14px", paddingTop: "10px", borderTop: "1px solid #e2e8f0" }}>
                    <summary
                      style={{
                        fontSize: "11px",
                        fontWeight: 600,
                        color: "#64748b",
                        cursor: "pointer",
                      }}
                    >
                      Opciones t&eacute;cnicas (Business ID)
                    </summary>
                    <div style={{ marginTop: "8px" }}>
                      <label
                        htmlFor="businessId"
                        style={{
                          display: "block",
                          fontSize: "11px",
                          fontWeight: 600,
                          color: "#475569",
                          marginBottom: "4px",
                        }}
                      >
                        Business ID (UUID de Supabase)
                      </label>
                      <input
                        id="businessId"
                        type="text"
                        value={businessId}
                        onChange={(e) => handleBusinessIdChange(e.target.value)}
                        style={{
                          width: "100%",
                          boxSizing: "border-box",
                          fontSize: "13px",
                          padding: "7px 10px",
                          border: "1px solid #cbd5e1",
                          borderRadius: "8px",
                          fontFamily: "monospace",
                        }}
                      />
                    </div>
                  </details>
                )}
              </div>
            )}

            {activeSection === "conocimiento" && (
              <section
                style={{
                  backgroundColor: "#ffffff",
                  border: "1px solid #e2e8f0",
                  borderRadius: "14px",
                  boxShadow: "0 1px 3px rgba(15, 23, 42, 0.06)",
                  display: "flex",
                  flexDirection: "column",
                  minHeight: "62vh",
                  maxHeight: "78vh",
                  overflow: "hidden",
                }}
              >
            <header
              style={{
                padding: "14px 16px",
                borderBottom: "1px solid #e2e8f0",
                display: "flex",
                alignItems: "center",
                justifyContent: "space-between",
                gap: "8px",
              }}
            >
              <div>
                <h2 style={{ margin: 0, fontSize: "16px", fontWeight: 700 }}>
                  Conocimiento IA ({chunks.length})
                </h2>
                <p style={{ margin: "2px 0 0", fontSize: "12px", color: "#64748b" }}>
                  Información vectorizada que consulta el asistente
                </p>
              </div>
              <button
                type="button"
                onClick={() => {
                  void loadKnowledge(businessId);
                  setCatalogRefreshKey((k) => k + 1);
                }}
                disabled={knowledgeLoading}
                style={{
                  fontSize: "12px",
                  padding: "6px 10px",
                  borderRadius: "8px",
                  border: "1px solid #cbd5e1",
                  backgroundColor: "#ffffff",
                  cursor: knowledgeLoading ? "wait" : "pointer",
                }}
              >
                {knowledgeLoading ? "..." : "Refrescar"}
              </button>
            </header>

            <div
              style={{
                flex: 1,
                overflowY: "auto",
                padding: "14px 16px",
                display: "flex",
                flexDirection: "column",
                gap: "12px",
              }}
            >
              <AdminSyncedKnowledge
                businessId={businessId}
                refreshKey={catalogRefreshKey}
                onOpenConfig={() => navigateSection("servicios")}
                onUnauthorized={handleUnauthorized}
              />

              <form
                onSubmit={handleAddKnowledge}
                style={{ display: "flex", flexDirection: "column", gap: "8px" }}
              >
                <textarea
                  value={newChunkText}
                  onChange={(e) => setNewChunkText(e.target.value)}
                  placeholder="Añade información para el asistente (ej: Aceptamos pago con Bizum y financiación sin intereses)."
                  rows={3}
                  disabled={savingChunk}
                  style={{
                    width: "100%",
                    boxSizing: "border-box",
                    fontSize: "13px",
                    padding: "9px 10px",
                    borderRadius: "8px",
                    border: "1px solid #cbd5e1",
                    resize: "vertical",
                    fontFamily: "inherit",
                  }}
                />
                <button
                  type="submit"
                  disabled={savingChunk || !newChunkText.trim()}
                  style={{
                    alignSelf: "flex-end",
                    padding: "7px 14px",
                    fontSize: "13px",
                    fontWeight: 600,
                    borderRadius: "8px",
                    border: "none",
                    backgroundColor:
                      savingChunk || !newChunkText.trim()
                        ? "#93c5fd"
                        : "#2563eb",
                    color: "#ffffff",
                    cursor:
                      savingChunk || !newChunkText.trim()
                        ? "not-allowed"
                        : "pointer",
                  }}
                >
                  {savingChunk ? "Vectorizando..." : "Guardar y vectorizar"}
                </button>
              </form>

              {knowledgeError && (
                <div
                  style={{
                    padding: "10px 12px",
                    borderRadius: "8px",
                    backgroundColor: "#fef2f2",
                    border: "1px solid #fecaca",
                    color: "#b91c1c",
                    fontSize: "12px",
                  }}
                >
                  {knowledgeError}
                </div>
              )}

              {!knowledgeLoading && chunks.length === 0 && (
                <p style={{ fontSize: "13px", color: "#64748b", margin: "4px 0" }}>
                  No hay bloques de conocimiento cargados.
                </p>
              )}

              {chunks.map((chunk) => {
                const isEditing = editingChunkId === chunk.id;
                const isUpdating = updatingChunkId === chunk.id;
                const isDeleting = deletingChunkId === chunk.id;
                const isBusy = Boolean(updatingChunkId || deletingChunkId);

                if (isEditing) {
                  return (
                    <div
                      key={chunk.id}
                      style={{
                        border: "1px solid #93c5fd",
                        borderRadius: "10px",
                        padding: "10px 12px",
                        backgroundColor: "#ffffff",
                        display: "flex",
                        flexDirection: "column",
                        gap: "8px",
                      }}
                    >
                      <textarea
                        value={editingChunkContent}
                        onChange={(e) => setEditingChunkContent(e.target.value)}
                        rows={4}
                        maxLength={8000}
                        disabled={isUpdating}
                        style={{
                          width: "100%",
                          boxSizing: "border-box",
                          fontSize: "13px",
                          lineHeight: 1.45,
                          padding: "8px 10px",
                          borderRadius: "8px",
                          border: "1px solid #cbd5e1",
                          color: "#0f172a",
                          resize: "vertical",
                          fontFamily: "inherit",
                          outline: "none",
                        }}
                      />
                      <div
                        style={{
                          display: "flex",
                          justifyContent: "flex-end",
                          gap: "6px",
                          flexWrap: "wrap",
                        }}
                      >
                        <button
                          type="button"
                          onClick={handleCancelEditKnowledge}
                          disabled={isUpdating}
                          style={{
                            fontSize: "12px",
                            padding: "5px 10px",
                            borderRadius: "8px",
                            border: "1px solid #cbd5e1",
                            backgroundColor: "#ffffff",
                            color: "#334155",
                            cursor: isUpdating ? "not-allowed" : "pointer",
                          }}
                        >
                          Cancelar
                        </button>
                        <button
                          type="button"
                          onClick={() => void handleSaveEditKnowledge(chunk.id)}
                          disabled={isUpdating || !editingChunkContent.trim()}
                          style={{
                            fontSize: "12px",
                            fontWeight: 600,
                            padding: "5px 12px",
                            borderRadius: "8px",
                            border: "none",
                            backgroundColor:
                              isUpdating || !editingChunkContent.trim()
                                ? "#93c5fd"
                                : "#2563eb",
                            color: "#ffffff",
                            cursor:
                              isUpdating || !editingChunkContent.trim()
                                ? "not-allowed"
                                : "pointer",
                          }}
                        >
                          {isUpdating ? "Guardando..." : "Guardar y vectorizar"}
                        </button>
                      </div>
                    </div>
                  );
                }

                return (
                  <div
                    key={chunk.id}
                    style={{
                      border: "1px solid #e2e8f0",
                      borderRadius: "10px",
                      padding: "10px 12px",
                      backgroundColor: "#f8fafc",
                      display: "flex",
                      justifyContent: "space-between",
                      alignItems: "flex-start",
                      gap: "10px",
                    }}
                  >
                    <p
                      style={{
                        margin: 0,
                        flex: 1,
                        minWidth: 0,
                        fontSize: "13px",
                        lineHeight: 1.45,
                        color: "#1e293b",
                        whiteSpace: "pre-wrap",
                        wordBreak: "break-word",
                      }}
                    >
                      {chunk.content}
                    </p>
                    <div
                      style={{
                        display: "flex",
                        gap: "6px",
                        flexShrink: 0,
                      }}
                    >
                      <button
                        type="button"
                        onClick={() => handleStartEditKnowledge(chunk)}
                        disabled={isBusy}
                        style={{
                          fontSize: "12px",
                          padding: "5px 9px",
                          borderRadius: "8px",
                          border: "1px solid #bfdbfe",
                          backgroundColor: "#eff6ff",
                          color: "#1d4ed8",
                          cursor: isBusy ? "not-allowed" : "pointer",
                          whiteSpace: "nowrap",
                        }}
                      >
                        Editar
                      </button>
                      <button
                        type="button"
                        onClick={() => void handleDeleteKnowledge(chunk.id)}
                        disabled={isBusy}
                        style={{
                          fontSize: "12px",
                          padding: "5px 9px",
                          borderRadius: "8px",
                          border: "1px solid #fecaca",
                          backgroundColor: "#fef2f2",
                          color: "#b91c1c",
                          cursor: isDeleting ? "wait" : isBusy ? "not-allowed" : "pointer",
                          whiteSpace: "nowrap",
                        }}
                      >
                        {isDeleting ? "..." : "Borrar"}
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          </section>
            )}
          </div>
        </div>
      </div>

      {isManualOpen && (
        <div
          onClick={(e) => {
            if (e.target === e.currentTarget) {
              handleCloseManualModal();
            }
          }}
          style={{
            position: "fixed",
            inset: 0,
            backgroundColor: "rgba(15, 23, 42, 0.45)",
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            padding: "16px",
            zIndex: 50,
          }}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="manual-appointment-title"
            style={{
              width: "100%",
              maxWidth: "520px",
              maxHeight: "90vh",
              overflowY: "auto",
              backgroundColor: "#ffffff",
              borderRadius: "14px",
              border: "1px solid #e2e8f0",
              padding: "20px",
              boxShadow: "0 20px 40px rgba(15, 23, 42, 0.18)",
              boxSizing: "border-box",
            }}
          >
            <div
              style={{
                display: "flex",
                alignItems: "flex-start",
                justifyContent: "space-between",
                gap: "12px",
                marginBottom: "16px",
              }}
            >
              <div>
                <h2
                  id="manual-appointment-title"
                  style={{ margin: 0, fontSize: "17px", fontWeight: 700 }}
                >
                  Nueva cita manual
                </h2>
                <p
                  style={{
                    margin: "2px 0 0",
                    fontSize: "12px",
                    color: "#64748b",
                  }}
                >
                  Zona horaria: {businessTimeZone}
                </p>
              </div>
              <button
                type="button"
                onClick={handleCloseManualModal}
                disabled={manualSubmitting}
                aria-label="Cerrar"
                style={{
                  fontSize: "18px",
                  lineHeight: 1,
                  padding: "4px 8px",
                  borderRadius: "8px",
                  border: "1px solid #e2e8f0",
                  backgroundColor: "#ffffff",
                  color: "#475569",
                  cursor: manualSubmitting ? "not-allowed" : "pointer",
                }}
              >
                ×
              </button>
            </div>

            <form
              onSubmit={handleCreateManualAppointment}
              noValidate
              style={{ display: "flex", flexDirection: "column", gap: "12px" }}
            >
              {activeServices.length === 0 && (
                <div
                  style={{
                    padding: "10px 12px",
                    borderRadius: "8px",
                    backgroundColor: "#fffbeb",
                    border: "1px solid #fde68a",
                    color: "#92400e",
                    fontSize: "12px",
                  }}
                >
                  No hay servicios activos disponibles para este negocio.
                </div>
              )}

              <div>
                <label
                  htmlFor="manualService"
                  style={{
                    display: "block",
                    fontSize: "12px",
                    fontWeight: 600,
                    color: "#334155",
                    marginBottom: "4px",
                  }}
                >
                  Servicio
                </label>
                <select
                  id="manualService"
                  value={manualServiceId}
                  onChange={(e) => {
                    setManualServiceId(e.target.value);
                    setManualSlots([]);
                    setManualTime("");
                    setManualClosedReason(null);
                    setSlotsError(null);
                    setManualError(null);
                  }}
                  disabled={manualSubmitting || activeServices.length === 0}
                  style={{
                    width: "100%",
                    boxSizing: "border-box",
                    fontSize: "13px",
                    padding: "8px 10px",
                    borderRadius: "8px",
                    border: "1px solid #cbd5e1",
                    backgroundColor: "#ffffff",
                  }}
                >
                  {activeServices.length === 0 ? (
                    <option value="">Sin servicios activos</option>
                  ) : (
                    activeServices.map((service) => (
                      <option key={service.id} value={service.id}>
                        {service.name} ({service.durationMinutes} min ·{" "}
                        {formatPriceEur(service.priceEur)})
                      </option>
                    ))
                  )}
                </select>
              </div>

              <div className="manual-row">
                <div>
                  <label
                    htmlFor="manualDate"
                    style={{
                      display: "block",
                      fontSize: "12px",
                      fontWeight: 600,
                      color: "#334155",
                      marginBottom: "4px",
                    }}
                  >
                    Fecha
                  </label>
                  <input
                    id="manualDate"
                    type="date"
                    value={manualDate}
                    onChange={(e) => {
                      setManualDate(e.target.value);
                      setManualSlots([]);
                      setManualTime("");
                      setManualClosedReason(null);
                      setSlotsError(null);
                      setManualError(null);
                    }}
                    disabled={manualSubmitting || activeServices.length === 0}
                    style={{
                      width: "100%",
                      boxSizing: "border-box",
                      fontSize: "13px",
                      padding: "8px 10px",
                      borderRadius: "8px",
                      border: "1px solid #cbd5e1",
                    }}
                  />
                </div>

                <div>
                  <label
                    htmlFor="manualTime"
                    style={{
                      display: "block",
                      fontSize: "12px",
                      fontWeight: 600,
                      color: "#334155",
                      marginBottom: "4px",
                    }}
                  >
                    Hora libre
                  </label>
                  <select
                    id="manualTime"
                    value={manualTime}
                    onChange={(e) => {
                      setManualTime(e.target.value);
                      setManualError(null);
                    }}
                    disabled={
                      manualSubmitting ||
                      slotsLoading ||
                      activeServices.length === 0 ||
                      manualSlots.length === 0
                    }
                    style={{
                      width: "100%",
                      boxSizing: "border-box",
                      fontSize: "13px",
                      padding: "8px 10px",
                      borderRadius: "8px",
                      border: "1px solid #cbd5e1",
                      backgroundColor: "#ffffff",
                    }}
                  >
                    {slotsLoading ? (
                      <option value="">Cargando huecos...</option>
                    ) : manualSlots.length === 0 ? (
                      <option value="">Sin huecos disponibles</option>
                    ) : (
                      manualSlots.map((slot) => (
                        <option key={slot.label} value={slot.label}>
                          {slot.label}
                        </option>
                      ))
                    )}
                  </select>
                </div>
              </div>

              {slotsError && (
                <div
                  style={{
                    padding: "8px 10px",
                    borderRadius: "8px",
                    backgroundColor: "#fef2f2",
                    border: "1px solid #fecaca",
                    color: "#b91c1c",
                    fontSize: "12px",
                  }}
                >
                  {slotsError}
                </div>
              )}

              {!slotsLoading && !slotsError && manualClosedReason && (
                <div
                  style={{
                    padding: "8px 10px",
                    borderRadius: "8px",
                    backgroundColor: "#fffbeb",
                    border: "1px solid #fde68a",
                    color: "#92400e",
                    fontSize: "12px",
                  }}
                >
                  {manualClosedReason}
                </div>
              )}

              {!slotsLoading &&
                !slotsError &&
                !manualClosedReason &&
                activeServices.length > 0 &&
                isValidIsoDate(manualDate) &&
                manualSlots.length === 0 && (
                  <p style={{ margin: 0, fontSize: "12px", color: "#64748b" }}>
                    No hay huecos libres para esta fecha.
                  </p>
                )}

              <div>
                <label
                  htmlFor="manualCustomerName"
                  style={{
                    display: "block",
                    fontSize: "12px",
                    fontWeight: 600,
                    color: "#334155",
                    marginBottom: "4px",
                  }}
                >
                  Nombre del cliente
                </label>
                <input
                  id="manualCustomerName"
                  type="text"
                  maxLength={120}
                  value={manualCustomerName}
                  onChange={(e) => {
                    setManualCustomerName(e.target.value);
                    setManualError(null);
                  }}
                  placeholder="Ej: Laura García"
                  disabled={manualSubmitting}
                  style={{
                    width: "100%",
                    boxSizing: "border-box",
                    fontSize: "13px",
                    padding: "8px 10px",
                    borderRadius: "8px",
                    border: "1px solid #cbd5e1",
                  }}
                />
              </div>

              <div>
                <label
                  htmlFor="manualCustomerPhone"
                  style={{
                    display: "block",
                    fontSize: "12px",
                    fontWeight: 600,
                    color: "#334155",
                    marginBottom: "4px",
                  }}
                >
                  Teléfono (obligatorio)
                </label>
                <input
                  id="manualCustomerPhone"
                  type="tel"
                  maxLength={30}
                  value={manualCustomerPhone}
                  onChange={(e) => {
                    setManualCustomerPhone(e.target.value);
                    setManualError(null);
                  }}
                  placeholder="Ej: 612345678 o +34612345678"
                  disabled={manualSubmitting}
                  style={{
                    width: "100%",
                    boxSizing: "border-box",
                    fontSize: "13px",
                    padding: "8px 10px",
                    borderRadius: "8px",
                    border: "1px solid #cbd5e1",
                  }}
                />
                <p
                  style={{
                    margin: "4px 0 0",
                    fontSize: "11px",
                    color: "#64748b",
                  }}
                >
                  Entre 9 y 15 dígitos (prefijo + opcional).
                </p>
              </div>

              <div>
                <label
                  htmlFor="manualCustomerEmail"
                  style={{
                    display: "block",
                    fontSize: "12px",
                    fontWeight: 600,
                    color: "#334155",
                    marginBottom: "4px",
                  }}
                >
                  Email (opcional)
                </label>
                <input
                  id="manualCustomerEmail"
                  type="email"
                  maxLength={254}
                  value={manualCustomerEmail}
                  onChange={(e) => {
                    setManualCustomerEmail(e.target.value);
                    setManualError(null);
                  }}
                  placeholder="cliente@ejemplo.com"
                  disabled={manualSubmitting}
                  style={{
                    width: "100%",
                    boxSizing: "border-box",
                    fontSize: "13px",
                    padding: "8px 10px",
                    borderRadius: "8px",
                    border: "1px solid #cbd5e1",
                  }}
                />
                <p
                  style={{
                    margin: "4px 0 0",
                    fontSize: "11px",
                    color: "#64748b",
                  }}
                >
                  Opcional. Si Resend está configurado, se enviarán confirmación
                  y recordatorio.
                </p>
              </div>

              <div>
                <div
                  style={{
                    display: "flex",
                    justifyContent: "space-between",
                    alignItems: "center",
                    marginBottom: "4px",
                  }}
                >
                  <label
                    htmlFor="manualNotes"
                    style={{
                      fontSize: "12px",
                      fontWeight: 600,
                      color: "#334155",
                    }}
                  >
                    Notas (opcional)
                  </label>
                  <span style={{ fontSize: "11px", color: "#64748b" }}>
                    {manualNotes.length}/500
                  </span>
                </div>
                <textarea
                  id="manualNotes"
                  rows={3}
                  maxLength={500}
                  value={manualNotes}
                  onChange={(e) => {
                    setManualNotes(e.target.value);
                    setManualError(null);
                  }}
                  placeholder="Ej: Paciente con sensibilidad dental."
                  disabled={manualSubmitting}
                  style={{
                    width: "100%",
                    boxSizing: "border-box",
                    fontSize: "13px",
                    padding: "8px 10px",
                    borderRadius: "8px",
                    border: "1px solid #cbd5e1",
                    resize: "vertical",
                    fontFamily: "inherit",
                  }}
                />
              </div>

              {manualError && (
                <div
                  style={{
                    padding: "10px 12px",
                    borderRadius: "8px",
                    backgroundColor: "#fef2f2",
                    border: "1px solid #fecaca",
                    color: "#b91c1c",
                    fontSize: "12px",
                  }}
                >
                  {manualError}
                </div>
              )}

              <div
                style={{
                  display: "flex",
                  justifyContent: "flex-end",
                  gap: "8px",
                  marginTop: "4px",
                }}
              >
                <button
                  type="button"
                  onClick={handleCloseManualModal}
                  disabled={manualSubmitting}
                  style={{
                    fontSize: "13px",
                    padding: "8px 14px",
                    borderRadius: "8px",
                    border: "1px solid #cbd5e1",
                    backgroundColor: "#ffffff",
                    color: "#334155",
                    cursor: manualSubmitting ? "not-allowed" : "pointer",
                  }}
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  disabled={
                    manualSubmitting ||
                    slotsLoading ||
                    activeServices.length === 0 ||
                    !manualTime
                  }
                  style={{
                    fontSize: "13px",
                    fontWeight: 600,
                    padding: "8px 14px",
                    borderRadius: "8px",
                    border: "none",
                    backgroundColor:
                      manualSubmitting ||
                      slotsLoading ||
                      activeServices.length === 0 ||
                      !manualTime
                        ? "#94a3b8"
                        : "#0f172a",
                    color: "#ffffff",
                    cursor:
                      manualSubmitting ||
                      slotsLoading ||
                      activeServices.length === 0 ||
                      !manualTime
                        ? "not-allowed"
                        : "pointer",
                  }}
                >
                  {manualSubmitting ? "Guardando..." : "Guardar cita"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
      {editingAppt && (
        <div
          onClick={(e) => {
            if (e.target === e.currentTarget) {
              handleCloseEditModal();
            }
          }}
          style={{
            position: "fixed",
            inset: 0,
            backgroundColor: "rgba(15, 23, 42, 0.45)",
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            padding: "16px",
            zIndex: 55,
          }}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="edit-appointment-title"
            style={{
              width: "100%",
              maxWidth: "540px",
              maxHeight: "90vh",
              overflowY: "auto",
              backgroundColor: "#ffffff",
              borderRadius: "14px",
              border: "1px solid #e2e8f0",
              padding: "20px",
              boxShadow: "0 20px 40px rgba(15, 23, 42, 0.18)",
              boxSizing: "border-box",
            }}
          >
            <div
              style={{
                display: "flex",
                alignItems: "flex-start",
                justifyContent: "space-between",
                gap: "12px",
                marginBottom: "16px",
              }}
            >
              <div>
                <h2
                  id="edit-appointment-title"
                  style={{ margin: 0, fontSize: "17px", fontWeight: 700 }}
                >
                  Editar cita
                </h2>
                <p
                  style={{
                    margin: "2px 0 0",
                    fontSize: "12px",
                    color: "#64748b",
                  }}
                >
                  Zona horaria: {businessTimeZone} &middot; Puedes ajustar cualquier campo u hora
                </p>
              </div>
              <button
                type="button"
                onClick={handleCloseEditModal}
                disabled={editSubmitting || editDeleting}
                aria-label="Cerrar"
                style={{
                  fontSize: "18px",
                  lineHeight: 1,
                  padding: "4px 8px",
                  borderRadius: "8px",
                  border: "1px solid #e2e8f0",
                  backgroundColor: "#ffffff",
                  color: "#475569",
                  cursor: editSubmitting || editDeleting ? "not-allowed" : "pointer",
                }}
              >
                &times;
              </button>
            </div>

            <form
              onSubmit={(e) => void handleSaveEditAppointment(e)}
              noValidate
              style={{ display: "flex", flexDirection: "column", gap: "12px" }}
            >
              <div>
                <label
                  htmlFor="editService"
                  style={{
                    display: "block",
                    fontSize: "12px",
                    fontWeight: 600,
                    color: "#334155",
                    marginBottom: "4px",
                  }}
                >
                  Servicio
                </label>
                <select
                  id="editService"
                  value={editServiceId}
                  onChange={(e) => {
                    setEditServiceId(e.target.value);
                    setEditError(null);
                  }}
                  disabled={editSubmitting || editDeleting || services.length === 0}
                  style={{
                    width: "100%",
                    boxSizing: "border-box",
                    fontSize: "13px",
                    padding: "8px 10px",
                    borderRadius: "8px",
                    border: "1px solid #cbd5e1",
                    backgroundColor: "#ffffff",
                  }}
                >
                  {services.map((service) => (
                    <option key={service.id} value={service.id}>
                      {service.name} ({service.durationMinutes} min &middot;{" "}
                      {formatPriceEur(service.priceEur)})
                      {service.isActive ? "" : " [Inactivo]"}
                    </option>
                  ))}
                </select>
              </div>

              <div className="manual-row">
                <div>
                  <label
                    htmlFor="editDate"
                    style={{
                      display: "block",
                      fontSize: "12px",
                      fontWeight: 600,
                      color: "#334155",
                      marginBottom: "4px",
                    }}
                  >
                    Fecha
                  </label>
                  <input
                    id="editDate"
                    type="date"
                    value={editDate}
                    onChange={(e) => {
                      setEditDate(e.target.value);
                      setEditError(null);
                    }}
                    disabled={editSubmitting || editDeleting}
                    style={{
                      width: "100%",
                      boxSizing: "border-box",
                      fontSize: "13px",
                      padding: "8px 10px",
                      borderRadius: "8px",
                      border: "1px solid #cbd5e1",
                    }}
                  />
                </div>

                <div>
                  <label
                    htmlFor="editTime"
                    style={{
                      display: "block",
                      fontSize: "12px",
                      fontWeight: 600,
                      color: "#334155",
                      marginBottom: "4px",
                    }}
                  >
                    Hora (cualquier hora libre)
                  </label>
                  <input
                    id="editTime"
                    type="time"
                    value={editTime}
                    onChange={(e) => {
                      setEditTime(e.target.value);
                      setEditError(null);
                    }}
                    disabled={editSubmitting || editDeleting}
                    style={{
                      width: "100%",
                      boxSizing: "border-box",
                      fontSize: "13px",
                      padding: "8px 10px",
                      borderRadius: "8px",
                      border: "1px solid #cbd5e1",
                    }}
                  />
                </div>
              </div>

              <p style={{ margin: "-6px 0 0", fontSize: "11px", color: "#64748b" }}>
                Puedes asignar horas fuera del horario habitual; el servidor sigue bloqueando solapamientos con otras citas confirmadas.
              </p>

              <div>
                <label
                  htmlFor="editStatus"
                  style={{
                    display: "block",
                    fontSize: "12px",
                    fontWeight: 600,
                    color: "#334155",
                    marginBottom: "4px",
                  }}
                >
                  Estado
                </label>
                <select
                  id="editStatus"
                  value={editStatus}
                  onChange={(e) => {
                    setEditStatus(
                      e.target.value === "cancelled" ? "cancelled" : "confirmed",
                    );
                    setEditError(null);
                  }}
                  disabled={editSubmitting || editDeleting}
                  style={{
                    width: "100%",
                    boxSizing: "border-box",
                    fontSize: "13px",
                    padding: "8px 10px",
                    borderRadius: "8px",
                    border: "1px solid #cbd5e1",
                    backgroundColor: "#ffffff",
                  }}
                >
                  <option value="confirmed">Confirmada</option>
                  <option value="cancelled">Cancelada</option>
                </select>
              </div>

              <div>
                <label
                  htmlFor="editCustomerName"
                  style={{
                    display: "block",
                    fontSize: "12px",
                    fontWeight: 600,
                    color: "#334155",
                    marginBottom: "4px",
                  }}
                >
                  Nombre del cliente
                </label>
                <input
                  id="editCustomerName"
                  type="text"
                  maxLength={120}
                  value={editCustomerName}
                  onChange={(e) => {
                    setEditCustomerName(e.target.value);
                    setEditError(null);
                  }}
                  disabled={editSubmitting || editDeleting}
                  style={{
                    width: "100%",
                    boxSizing: "border-box",
                    fontSize: "13px",
                    padding: "8px 10px",
                    borderRadius: "8px",
                    border: "1px solid #cbd5e1",
                  }}
                />
              </div>

              <div className="manual-row">
                <div>
                  <label
                    htmlFor="editCustomerPhone"
                    style={{
                      display: "block",
                      fontSize: "12px",
                      fontWeight: 600,
                      color: "#334155",
                      marginBottom: "4px",
                    }}
                  >
                    Tel&eacute;fono
                  </label>
                  <input
                    id="editCustomerPhone"
                    type="tel"
                    maxLength={30}
                    value={editCustomerPhone}
                    onChange={(e) => {
                      setEditCustomerPhone(e.target.value);
                      setEditError(null);
                    }}
                    placeholder="Ej: 612345678"
                    disabled={editSubmitting || editDeleting}
                    style={{
                      width: "100%",
                      boxSizing: "border-box",
                      fontSize: "13px",
                      padding: "8px 10px",
                      borderRadius: "8px",
                      border: "1px solid #cbd5e1",
                    }}
                  />
                </div>

                <div>
                  <label
                    htmlFor="editCustomerEmail"
                    style={{
                      display: "block",
                      fontSize: "12px",
                      fontWeight: 600,
                      color: "#334155",
                      marginBottom: "4px",
                    }}
                  >
                    Email (opcional)
                  </label>
                  <input
                    id="editCustomerEmail"
                    type="email"
                    maxLength={254}
                    value={editCustomerEmail}
                    onChange={(e) => {
                      setEditCustomerEmail(e.target.value);
                      setEditError(null);
                    }}
                    placeholder="cliente@ejemplo.com"
                    disabled={editSubmitting || editDeleting}
                    style={{
                      width: "100%",
                      boxSizing: "border-box",
                      fontSize: "13px",
                      padding: "8px 10px",
                      borderRadius: "8px",
                      border: "1px solid #cbd5e1",
                    }}
                  />
                </div>
              </div>

              <div>
                <div
                  style={{
                    display: "flex",
                    justifyContent: "space-between",
                    alignItems: "center",
                    marginBottom: "4px",
                  }}
                >
                  <label
                    htmlFor="editNotes"
                    style={{
                      fontSize: "12px",
                      fontWeight: 600,
                      color: "#334155",
                    }}
                  >
                    Notas (opcional)
                  </label>
                  <span style={{ fontSize: "11px", color: "#64748b" }}>
                    {editNotes.length}/500
                  </span>
                </div>
                <textarea
                  id="editNotes"
                  rows={3}
                  maxLength={500}
                  value={editNotes}
                  onChange={(e) => {
                    setEditNotes(e.target.value);
                    setEditError(null);
                  }}
                  disabled={editSubmitting || editDeleting}
                  style={{
                    width: "100%",
                    boxSizing: "border-box",
                    fontSize: "13px",
                    padding: "8px 10px",
                    borderRadius: "8px",
                    border: "1px solid #cbd5e1",
                    resize: "vertical",
                    fontFamily: "inherit",
                  }}
                />
              </div>

              <label
                style={{
                  display: "flex",
                  alignItems: "flex-start",
                  gap: "8px",
                  fontSize: "12px",
                  color: editCustomerEmail.trim() ? "#334155" : "#94a3b8",
                  cursor: editCustomerEmail.trim() ? "pointer" : "not-allowed",
                }}
              >
                <input
                  type="checkbox"
                  checked={editNotifyCustomer && Boolean(editCustomerEmail.trim())}
                  disabled={
                    editSubmitting || editDeleting || !editCustomerEmail.trim()
                  }
                  onChange={(e) => setEditNotifyCustomer(e.target.checked)}
                  style={{ marginTop: "2px" }}
                />
                <span>
                  Enviar email de aviso al cliente al guardar (desactivado por defecto para cambios internos o en recepci&oacute;n).
                </span>
              </label>

              {editError && (
                <div
                  style={{
                    padding: "10px 12px",
                    borderRadius: "8px",
                    backgroundColor: "#fef2f2",
                    border: "1px solid #fecaca",
                    color: "#b91c1c",
                    fontSize: "12px",
                  }}
                >
                  {editError}
                </div>
              )}

              <div
                style={{
                  display: "flex",
                  justifyContent: "flex-end",
                  gap: "8px",
                  marginTop: "4px",
                }}
              >
                <button
                  type="button"
                  onClick={handleCloseEditModal}
                  disabled={editSubmitting || editDeleting}
                  style={{
                    fontSize: "13px",
                    padding: "8px 14px",
                    borderRadius: "8px",
                    border: "1px solid #cbd5e1",
                    backgroundColor: "#ffffff",
                    color: "#334155",
                    cursor:
                      editSubmitting || editDeleting ? "not-allowed" : "pointer",
                  }}
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  disabled={editSubmitting || editDeleting}
                  style={{
                    fontSize: "13px",
                    fontWeight: 600,
                    padding: "8px 14px",
                    borderRadius: "8px",
                    border: "none",
                    backgroundColor:
                      editSubmitting || editDeleting ? "#94a3b8" : "#0f172a",
                    color: "#ffffff",
                    cursor:
                      editSubmitting || editDeleting ? "not-allowed" : "pointer",
                  }}
                >
                  {editSubmitting ? "Guardando..." : "Guardar cambios"}
                </button>
              </div>
            </form>

            <div
              style={{
                marginTop: "18px",
                paddingTop: "14px",
                borderTop: "1px solid #fee2e2",
                display: "flex",
                flexDirection: "column",
                gap: "8px",
              }}
            >
              <div style={{ fontSize: "12px", fontWeight: 700, color: "#991b1b" }}>
                Zona peligrosa
              </div>
              <p style={{ margin: 0, fontSize: "11px", color: "#64748b" }}>
                Eliminar borra el registro permanentemente de la base de datos. Para conservar historial, usa &laquo;Cancelada&raquo; o &laquo;Anonimizar&raquo;.
              </p>

              {!confirmDeleteStep ? (
                <button
                  type="button"
                  disabled={editSubmitting || editDeleting}
                  onClick={() => setConfirmDeleteStep(true)}
                  style={{
                    alignSelf: "flex-start",
                    fontSize: "12px",
                    fontWeight: 600,
                    padding: "7px 12px",
                    borderRadius: "8px",
                    border: "1px solid #fecaca",
                    backgroundColor: "#fef2f2",
                    color: "#b91c1c",
                    cursor:
                      editSubmitting || editDeleting ? "not-allowed" : "pointer",
                  }}
                >
                  Eliminar cita definitivamente
                </button>
              ) : (
                <div style={{ display: "flex", gap: "8px", flexWrap: "wrap" }}>
                  <button
                    type="button"
                    disabled={editSubmitting || editDeleting}
                    onClick={() => void handleDeleteAppointment()}
                    style={{
                      fontSize: "12px",
                      fontWeight: 700,
                      padding: "7px 12px",
                      borderRadius: "8px",
                      border: "none",
                      backgroundColor: editDeleting ? "#fca5a5" : "#dc2626",
                      color: "#ffffff",
                      cursor: editDeleting ? "wait" : "pointer",
                    }}
                  >
                    {editDeleting ? "Eliminando..." : "Confirmar borrado definitivo"}
                  </button>
                  <button
                    type="button"
                    disabled={editDeleting}
                    onClick={() => setConfirmDeleteStep(false)}
                    style={{
                      fontSize: "12px",
                      padding: "7px 12px",
                      borderRadius: "8px",
                      border: "1px solid #cbd5e1",
                      backgroundColor: "#ffffff",
                      color: "#334155",
                      cursor: editDeleting ? "not-allowed" : "pointer",
                    }}
                  >
                    No borrar
                  </button>
                </div>
              )}
            </div>
          </div>
        </div>
      )}
    </main>
  );
}