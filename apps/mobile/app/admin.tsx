import * as Notifications from "expo-notifications";
import { useLocalSearchParams, useRouter } from "expo-router";
import { StatusBar } from "expo-status-bar";
import { useCallback, useEffect, useMemo, useState } from "react";
import {
  ActivityIndicator,
  Alert,
  KeyboardAvoidingView,
  Linking,
  Modal,
  Platform,
  Pressable,
  RefreshControl,
  ScrollView,
  Text,
  TextInput,
  View,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import {
  addKnowledgeChunk,
  AdminUnauthorizedError,
  anonymizeAdminAppointment,
  cancelAdminAppointment,
  createAdminService,
  createManualAppointment,
  createScheduleBlock,
  deleteAdminService,
  deleteKnowledgeChunk,
  deleteScheduleBlock,
  fetchAdminAppointments,
  fetchAdminAvailability,
  fetchAdminServices,
  fetchBusinessSettings,
  fetchKnowledgeChunks,
  fetchScheduleBlocks,
  hasAdminToken,
  loginAdmin,
  logoutAdmin,
  registerAdminPushToken,
  restoreAdminSession,
  updateAdminService,
  updateWorkingHours,
  type AdminAppointment,
  type AdminScheduleBlock,
  type AdminService,
  type AvailableSlotItem,
  type KnowledgeChunk,
  type Weekday,
  type WeekWorkingHours,
} from "../lib/adminApi";
import {
  getPushPlatform,
  requestExpoPushToken,
} from "../lib/pushNotifications";

type AdminTab = "agenda" | "blocks" | "knowledge" | "config";
type AgendaFilter = "all" | "today" | "upcoming" | "cancelled";

interface AgendaSection {
  key: string;
  title: string;
  items: AdminAppointment[];
}

interface DayDraft {
  closed: boolean;
  open: string;
  close: string;
}

type WeekDraft = Record<Weekday, DayDraft>;

const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const TIME_RE = /^([01]\d|2[0-3]):[0-5]\d$/;
const PRICE_RE = /^\d+([.,]\d{1,2})?$/;
const EMAIL_RE = /^[^\s@<>\r\n]+@[^\s@<>\r\n]+\.[^\s@<>\r\n]{2,}$/;
const QUICK_BLOCK_REASONS = ["Festivo", "Vacaciones", "Reunión", "Médico"];

const WEEKDAY_ITEMS: ReadonlyArray<{ key: Weekday; label: string }> = [
  { key: "monday", label: "Lunes" },
  { key: "tuesday", label: "Martes" },
  { key: "wednesday", label: "Miércoles" },
  { key: "thursday", label: "Jueves" },
  { key: "friday", label: "Viernes" },
  { key: "saturday", label: "Sábado" },
  { key: "sunday", label: "Domingo" },
];

function createDefaultWeekDraft(): WeekDraft {
  return {
    monday: { closed: false, open: "09:00", close: "18:00" },
    tuesday: { closed: false, open: "09:00", close: "18:00" },
    wednesday: { closed: false, open: "09:00", close: "18:00" },
    thursday: { closed: false, open: "09:00", close: "18:00" },
    friday: { closed: false, open: "09:00", close: "18:00" },
    saturday: { closed: true, open: "09:00", close: "14:00" },
    sunday: { closed: true, open: "09:00", close: "14:00" },
  };
}

function toWeekDraft(hours: WeekWorkingHours): WeekDraft {
  const defaults = createDefaultWeekDraft();
  const next = {} as WeekDraft;
  for (const { key } of WEEKDAY_ITEMS) {
    const entry = hours[key];
    if (entry && !entry.closed) {
      next[key] = {
        closed: false,
        open: entry.open,
        close: entry.close,
      };
    } else {
      next[key] = {
        closed: true,
        open: defaults[key].open,
        close: defaults[key].close,
      };
    }
  }
  return next;
}

function formatPriceEur(value: number): string {
  return `${Number(value).toFixed(2).replace(".", ",")} €`;
}

function formatCreatedAt(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return date.toLocaleString("es-ES", {
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

function getTodayDateString(timeZone: string): string {
  try {
    const parts = new Intl.DateTimeFormat("en-CA", {
      timeZone,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    }).formatToParts(new Date());
    const year = parts.find((p) => p.type === "year")?.value;
    const month = parts.find((p) => p.type === "month")?.value;
    const day = parts.find((p) => p.type === "day")?.value;
    if (year && month && day) {
      return `${year}-${month}-${day}`;
    }
  } catch {
  }
  const now = new Date();
  const year = now.getFullYear();
  const month = String(now.getMonth() + 1).padStart(2, "0");
  const day = String(now.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

function shiftIsoDate(baseDate: string, days: number): string {
  if (!ISO_DATE_RE.test(baseDate)) return baseDate;
  const [year, month, day] = baseDate.split("-").map(Number);
  const shifted = new Date(Date.UTC(year, month - 1, day + days));
  return shifted.toISOString().slice(0, 10);
}

function normalizePhoneForTel(raw: string): string {
  return raw.trim().replace(/(?!^\+)[^\d]/g, "");
}

function normalizePhoneForWhatsApp(raw: string): string {
  let digits = raw.replace(/\D/g, "");
  if (digits.startsWith("00")) {
    digits = digits.slice(2);
  }
  if (digits.length === 9 && /^[6789]/.test(digits)) {
    digits = `34${digits}`;
  }
  return digits;
}

export default function AdminScreen() {
  const router = useRouter();
  const { pushEvent } = useLocalSearchParams<{ pushEvent?: string }>();

  const [checkingSession, setCheckingSession] = useState(!hasAdminToken());
  const [authenticated, setAuthenticated] = useState(hasAdminToken());
  const [password, setPassword] = useState("");
  const [loginLoading, setLoginLoading] = useState(false);

  const [activeTab, setActiveTab] = useState<AdminTab>("agenda");
  const [agendaFilter, setAgendaFilter] = useState<AgendaFilter>("all");
  const [searchQuery, setSearchQuery] = useState("");

  const [businessName, setBusinessName] = useState("Clínica Dental Velázquez");
  const [businessTimeZone, setBusinessTimeZone] = useState("Europe/Madrid");
  const [services, setServices] = useState<AdminService[]>([]);
  const [appointments, setAppointments] = useState<AdminAppointment[]>([]);
  const [blocks, setBlocks] = useState<AdminScheduleBlock[]>([]);
  const [chunks, setChunks] = useState<KnowledgeChunk[]>([]);
  const [weekDraft, setWeekDraft] = useState<WeekDraft>(createDefaultWeekDraft);

  const [loadingData, setLoadingData] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [anonymizingId, setAnonymizingId] = useState<string | null>(null);

  const [newChunkText, setNewChunkText] = useState("");
  const [savingChunk, setSavingChunk] = useState(false);

  // Manual appointment modal state
  const [manualModalOpen, setManualModalOpen] = useState(false);
  const [manualServiceId, setManualServiceId] = useState<string>("");
  const [manualDate, setManualDate] = useState<string>("");
  const [manualSlots, setManualSlots] = useState<AvailableSlotItem[]>([]);
  const [manualClosedReason, setManualClosedReason] = useState<string | null>(null);
  const [manualLoadingSlots, setManualLoadingSlots] = useState(false);
  const [manualSelectedTime, setManualSelectedTime] = useState<string>("");
  const [manualName, setManualName] = useState("");
  const [manualPhone, setManualPhone] = useState("");
  const [manualEmail, setManualEmail] = useState("");
  const [manualNotes, setManualNotes] = useState("");
  const [manualError, setManualError] = useState<string | null>(null);
  const [savingManual, setSavingManual] = useState(false);

  // Schedule block form state
  const [blockAllDay, setBlockAllDay] = useState(true);
  const [blockStartDate, setBlockStartDate] = useState("");
  const [blockEndDate, setBlockEndDate] = useState("");
  const [blockStartTime, setBlockStartTime] = useState("13:00");
  const [blockEndTime, setBlockEndTime] = useState("15:00");
  const [blockReason, setBlockReason] = useState("");
  const [savingBlock, setSavingBlock] = useState(false);

  // Business config state (Phase 1B)
  const [savingHours, setSavingHours] = useState(false);
  const [editingServiceId, setEditingServiceId] = useState<string | null>(null);
  const [svcName, setSvcName] = useState("");
  const [svcDuration, setSvcDuration] = useState("30");
  const [svcPrice, setSvcPrice] = useState("");
  const [svcDescription, setSvcDescription] = useState("");
  const [svcActive, setSvcActive] = useState(true);
  const [savingService, setSavingService] = useState(false);

  const [errorText, setErrorText] = useState<string | null>(null);
  const [noticeText, setNoticeText] = useState<string | null>(null);

  const todayDate = useMemo(
    () => getTodayDateString(businessTimeZone),
    [businessTimeZone],
  );

  const activeServices = useMemo(
    () => services.filter((svc) => svc.isActive),
    [services],
  );

  useEffect(() => {
    if (!blockStartDate) {
      setBlockStartDate(todayDate);
    }
  }, [blockStartDate, todayDate]);

  useEffect(() => {
    if (authenticated) {
      setCheckingSession(false);
      return;
    }

    let active = true;
    void (async () => {
      const restored = await restoreAdminSession();
      if (!active) return;
      setAuthenticated(restored);
      setCheckingSession(false);
    })();

    return () => {
      active = false;
    };
  }, [authenticated]);

  const handleBackToChat = () => {
    if (router.canGoBack()) {
      router.back();
    } else {
      router.replace("/");
    }
  };

  const handleError = useCallback((error: unknown, fallback: string) => {
    setNoticeText(null);
    if (error instanceof AdminUnauthorizedError) {
      setAuthenticated(false);
      setAppointments([]);
      setServices([]);
      setBlocks([]);
      setChunks([]);
      setManualModalOpen(false);
      setErrorText(error.message);
      return;
    }
    const message = error instanceof Error ? error.message : fallback;
    setErrorText(message);
  }, []);

  const loadAdminData = useCallback(
    async (isPullRefresh = false) => {
      if (isPullRefresh) {
        setRefreshing(true);
      } else {
        setLoadingData(true);
      }
      setErrorText(null);

      try {
        const [
          agendaResult,
          knowledgeResult,
          blocksResult,
          settingsResult,
          servicesResult,
        ] = await Promise.all([
          fetchAdminAppointments(),
          fetchKnowledgeChunks(),
          fetchScheduleBlocks(),
          fetchBusinessSettings(),
          fetchAdminServices(),
        ]);
        setBusinessName(settingsResult.businessName || agendaResult.businessName);
        setBusinessTimeZone(settingsResult.timeZone || agendaResult.timeZone);
        setAppointments(agendaResult.appointments);
        setChunks(knowledgeResult);
        setBlocks(blocksResult);
        setWeekDraft(toWeekDraft(settingsResult.workingHours));
        setServices(servicesResult);
      } catch (error) {
        handleError(error, "No se pudieron cargar los datos de administración.");
      } finally {
        setLoadingData(false);
        setRefreshing(false);
      }
    },
    [handleError],
  );

  useEffect(() => {
    if (authenticated) {
      void loadAdminData(false);
    }
  }, [authenticated, loadAdminData]);

  useEffect(() => {
    if (!authenticated) return;

    let active = true;
    void (async () => {
      const token = await requestExpoPushToken();
      if (!active || !token) return;
      try {
        await registerAdminPushToken(token, getPushPlatform());
      } catch {
      }
    })();

    const subscription = Notifications.addNotificationReceivedListener(() => {
      void loadAdminData(true);
    });

    return () => {
      active = false;
      subscription.remove();
    };
  }, [authenticated, loadAdminData]);

  useEffect(() => {
    if (!authenticated || !pushEvent) return;
    setActiveTab("agenda");
    void loadAdminData(true);
  }, [authenticated, pushEvent, loadAdminData]);

  // Fetch available slots whenever manual modal service or date changes
  useEffect(() => {
    if (!manualModalOpen || !manualServiceId || !ISO_DATE_RE.test(manualDate)) {
      return;
    }

    let active = true;
    setManualLoadingSlots(true);
    setManualError(null);
    setManualSelectedTime("");

    void (async () => {
      try {
        const res = await fetchAdminAvailability(manualServiceId, manualDate);
        if (!active) return;
        setManualSlots(res.slots);
        setManualClosedReason(res.closedReason);
      } catch (error) {
        if (!active) return;
        setManualSlots([]);
        setManualClosedReason(null);
        setManualError(
          error instanceof Error
            ? error.message
            : "No se pudo consultar la disponibilidad.",
        );
      } finally {
        if (active) setManualLoadingSlots(false);
      }
    })();

    return () => {
      active = false;
    };
  }, [manualModalOpen, manualServiceId, manualDate]);

  const openManualModal = () => {
    setManualServiceId((prev) =>
      activeServices.some((s) => s.id === prev)
        ? prev
        : activeServices[0]?.id || "",
    );
    setManualDate(todayDate);
    setManualSelectedTime("");
    setManualName("");
    setManualPhone("");
    setManualEmail("");
    setManualNotes("");
    setManualError(null);
    setManualModalOpen(true);
  };

  const handleSaveManualAppointment = async () => {
    if (savingManual) return;
    if (!manualServiceId) {
      setManualError("Selecciona un servicio activo.");
      return;
    }
    if (!ISO_DATE_RE.test(manualDate)) {
      setManualError("Indica una fecha válida (YYYY-MM-DD).");
      return;
    }
    if (!manualSelectedTime) {
      setManualError("Elige un hueco horario disponible.");
      return;
    }
    if (manualName.trim().length < 2) {
      setManualError("Indica el nombre del cliente.");
      return;
    }
    const trimmedPhone = manualPhone.trim();
    if (!trimmedPhone) {
      setManualError("Indica el teléfono del cliente.");
      return;
    }
    let phoneDigits = trimmedPhone.replace(/\D/g, "");
    if (!trimmedPhone.startsWith("+") && phoneDigits.startsWith("00")) {
      phoneDigits = phoneDigits.slice(2);
    }
    if (
      /[a-zA-Z]/.test(trimmedPhone) ||
      phoneDigits.length < 9 ||
      phoneDigits.length > 15
    ) {
      setManualError("Indica un teléfono válido (9 a 15 dígitos).");
      return;
    }

    const trimmedEmail = manualEmail.trim();
    if (trimmedEmail && !EMAIL_RE.test(trimmedEmail)) {
      setManualError("El email indicado no tiene un formato válido.");
      return;
    }

    setSavingManual(true);
    setManualError(null);

    try {
      const created = await createManualAppointment({
        serviceId: manualServiceId,
        date: manualDate,
        time: manualSelectedTime,
        customerName: manualName,
        customerPhone: trimmedPhone,
        customerEmail: trimmedEmail || undefined,
        notes: manualNotes,
      });
      setAppointments((prev) =>
        [...prev, created].sort((a, b) =>
          `${a.date} ${a.startTime}`.localeCompare(`${b.date} ${b.startTime}`),
        ),
      );
      setManualModalOpen(false);
    } catch (error) {
      if (error instanceof AdminUnauthorizedError) {
        handleError(error, error.message);
        return;
      }
      setManualError(
        error instanceof Error ? error.message : "No se pudo crear la cita.",
      );
    } finally {
      setSavingManual(false);
    }
  };

  const handleCreateBlock = async () => {
    if (savingBlock) return;
    if (!ISO_DATE_RE.test(blockStartDate)) {
      setErrorText("La fecha de inicio debe tener formato YYYY-MM-DD.");
      return;
    }
    if (blockAllDay && blockEndDate.trim() && !ISO_DATE_RE.test(blockEndDate.trim())) {
      setErrorText("La fecha de fin debe tener formato YYYY-MM-DD.");
      return;
    }

    setSavingBlock(true);
    setErrorText(null);
    setNoticeText(null);

    try {
      const result = await createScheduleBlock({
        startDate: blockStartDate,
        endDate: blockAllDay ? blockEndDate.trim() || undefined : undefined,
        allDay: blockAllDay,
        startTime: blockAllDay ? undefined : blockStartTime,
        endTime: blockAllDay ? undefined : blockEndTime,
        reason: blockReason,
      });

      setBlocks((prev) =>
        [...prev, result.block].sort((a, b) =>
          a.startsAt.localeCompare(b.startsAt),
        ),
      );
      setBlockEndDate("");
      setBlockReason("");

      if (result.conflictingAppointmentsCount > 0) {
        Alert.alert(
          "Bloqueo guardado con aviso",
          `Ya existen ${result.conflictingAppointmentsCount} cita(s) confirmada(s) dentro de ese tramo. Revísalas en la pestaña Agenda si necesitas cancelarlas o avisar al cliente.`,
        );
      } else {
        setNoticeText("Bloqueo guardado.");
      }
    } catch (error) {
      handleError(error, "No se pudo guardar el bloqueo.");
    } finally {
      setSavingBlock(false);
    }
  };

  const confirmDeleteBlock = (block: AdminScheduleBlock) => {
    const label = block.isAllDay
      ? block.startDate === block.endDate
        ? `${block.startDate} (todo el día)`
        : `${block.startDate} → ${block.endDate}`
      : `${block.startDate} ${block.startTime}-${block.endTime}`;

    Alert.alert(
      "Eliminar bloqueo",
      `¿Quitar el bloqueo de ${label}? La agenda volverá a ofrecer esos huecos.`,
      [
        { text: "Cancelar", style: "cancel" },
        {
          text: "Eliminar",
          style: "destructive",
          onPress: () => {
            void (async () => {
              setBusyId(block.id);
              setErrorText(null);
              setNoticeText(null);
              try {
                await deleteScheduleBlock(block.id);
                setBlocks((prev) => prev.filter((item) => item.id !== block.id));
              } catch (error) {
                handleError(error, "No se pudo eliminar el bloqueo.");
              } finally {
                setBusyId(null);
              }
            })();
          },
        },
      ],
    );
  };

  const updateDayDraft = (
    dayKey: Weekday,
    patch: Partial<DayDraft>,
  ) => {
    setWeekDraft((prev) => ({
      ...prev,
      [dayKey]: {
        ...prev[dayKey],
        ...patch,
      },
    }));
  };

  const handleSaveWorkingHours = async () => {
    if (savingHours) return;
    setErrorText(null);
    setNoticeText(null);

    const payload = {} as WeekWorkingHours;
    for (const { key, label } of WEEKDAY_ITEMS) {
      const draft = weekDraft[key];
      if (draft.closed) {
        payload[key] = { closed: true };
      } else {
        const open = draft.open.trim();
        const close = draft.close.trim();
        if (!TIME_RE.test(open) || !TIME_RE.test(close)) {
          setErrorText(
            `${label}: usa formato HH:mm (por ejemplo 09:00 y 18:00).`,
          );
          return;
        }
        if (close <= open) {
          setErrorText(
            `${label}: la hora de cierre debe ser posterior a la apertura.`,
          );
          return;
        }
        payload[key] = { closed: false, open, close };
      }
    }

    setSavingHours(true);
    try {
      const updated = await updateWorkingHours(payload);
      setWeekDraft(toWeekDraft(updated.workingHours));
      setNoticeText("Horario habitual actualizado.");
    } catch (error) {
      handleError(error, "No se pudo guardar el horario.");
    } finally {
      setSavingHours(false);
    }
  };

  const resetServiceForm = () => {
    setEditingServiceId(null);
    setSvcName("");
    setSvcDuration("30");
    setSvcPrice("");
    setSvcDescription("");
    setSvcActive(true);
  };

  const startEditService = (svc: AdminService) => {
    setErrorText(null);
    setNoticeText(null);
    setEditingServiceId(svc.id);
    setSvcName(svc.name);
    setSvcDuration(String(svc.durationMinutes));
    setSvcPrice(String(svc.priceEur).replace(".", ","));
    setSvcDescription(svc.description ?? "");
    setSvcActive(svc.isActive);
  };

  const handleSubmitService = async () => {
    if (savingService) return;
    setErrorText(null);
    setNoticeText(null);

    const trimmedName = svcName.trim();
    if (trimmedName.length < 2) {
      setErrorText("El nombre del servicio debe tener al menos 2 caracteres.");
      return;
    }

    const durationNum = Number(svcDuration.trim());
    if (
      !Number.isInteger(durationNum) ||
      durationNum < 5 ||
      durationNum > 480
    ) {
      setErrorText("La duración debe ser un entero entre 5 y 480 minutos.");
      return;
    }

    const trimmedPrice = svcPrice.trim();
    if (!PRICE_RE.test(trimmedPrice)) {
      setErrorText("Indica un precio válido (ejemplo: 35 o 35,50).");
      return;
    }
    const priceNum = Number(trimmedPrice.replace(",", "."));
    if (!Number.isFinite(priceNum) || priceNum < 0 || priceNum > 100000) {
      setErrorText("El precio debe estar entre 0 y 100000 €.");
      return;
    }

    setSavingService(true);
    try {
      if (editingServiceId) {
        const updated = await updateAdminService(editingServiceId, {
          name: trimmedName,
          durationMinutes: durationNum,
          priceEur: priceNum,
          description: svcDescription.trim() || null,
          isActive: svcActive,
        });
        setServices((prev) =>
          prev
            .map((item) => (item.id === updated.id ? updated : item))
            .sort((a, b) => a.name.localeCompare(b.name, "es")),
        );
        setNoticeText("Servicio actualizado.");
      } else {
        const created = await createAdminService({
          name: trimmedName,
          durationMinutes: durationNum,
          priceEur: priceNum,
          description: svcDescription.trim() || null,
          isActive: svcActive,
        });
        setServices((prev) =>
          [...prev, created].sort((a, b) => a.name.localeCompare(b.name, "es")),
        );
        setNoticeText("Servicio añadido.");
      }
      resetServiceForm();
    } catch (error) {
      handleError(error, "No se pudo guardar el servicio.");
    } finally {
      setSavingService(false);
    }
  };

  const handleToggleServiceActive = async (svc: AdminService) => {
    setBusyId(svc.id);
    setErrorText(null);
    setNoticeText(null);
    try {
      const updated = await updateAdminService(svc.id, {
        isActive: !svc.isActive,
      });
      setServices((prev) =>
        prev.map((item) => (item.id === updated.id ? updated : item)),
      );
      if (editingServiceId === svc.id) {
        setSvcActive(updated.isActive);
      }
      setNoticeText(
        updated.isActive ? "Servicio activado." : "Servicio desactivado.",
      );
    } catch (error) {
      handleError(error, "No se pudo cambiar el estado del servicio.");
    } finally {
      setBusyId(null);
    }
  };

  const confirmDeleteService = (svc: AdminService) => {
    Alert.alert(
      "Eliminar servicio",
      `¿Eliminar "${svc.name}"? Si tiene citas en el historial, no podrá borrarse y tendrás que desactivarlo.`,
      [
        { text: "Cancelar", style: "cancel" },
        {
          text: "Eliminar",
          style: "destructive",
          onPress: () => {
            void (async () => {
              setBusyId(svc.id);
              setErrorText(null);
              setNoticeText(null);
              try {
                await deleteAdminService(svc.id);
                setServices((prev) => prev.filter((item) => item.id !== svc.id));
                if (editingServiceId === svc.id) {
                  resetServiceForm();
                }
                setNoticeText("Servicio eliminado.");
              } catch (error) {
                if (error instanceof AdminUnauthorizedError) {
                  handleError(error, error.message);
                  return;
                }
                const message =
                  error instanceof Error
                    ? error.message
                    : "No se pudo eliminar el servicio.";
                setErrorText(message);
                Alert.alert("No se puede eliminar", message);
              } finally {
                setBusyId(null);
              }
            })();
          },
        },
      ],
    );
  };

  const handleLogin = async () => {
    const trimmed = password.trim();
    if (!trimmed || loginLoading) return;

    setLoginLoading(true);
    setErrorText(null);
    setNoticeText(null);

    try {
      await loginAdmin(trimmed);
      setPassword("");
      setAuthenticated(true);
    } catch (error) {
      handleError(error, "No se pudo iniciar sesión.");
    } finally {
      setLoginLoading(false);
    }
  };

  const handleLogout = async () => {
    await logoutAdmin();
    setAuthenticated(false);
    setAppointments([]);
    setServices([]);
    setBlocks([]);
    setChunks([]);
    resetServiceForm();
    setNewChunkText("");
    setSearchQuery("");
    setErrorText(null);
    setNoticeText(null);
  };

  const handleCallPatient = async (phone: string) => {
    const normalized = normalizePhoneForTel(phone);
    if (!normalized) {
      Alert.alert("Teléfono no válido", "No se pudo interpretar el número.");
      return;
    }
    try {
      await Linking.openURL(`tel:${normalized}`);
    } catch {
      Alert.alert(
        "No se pudo llamar",
        "No se ha podido abrir el marcador telefónico en este dispositivo.",
      );
    }
  };

  const handleWhatsAppPatient = async (item: AdminAppointment) => {
    if (!item.customerPhone) return;
    const digits = normalizePhoneForWhatsApp(item.customerPhone);
    if (!digits) {
      Alert.alert("Teléfono no válido", "No se pudo abrir WhatsApp.");
      return;
    }
    const text = `Hola ${item.customerName}, te escribimos de ${businessName} sobre tu cita del ${item.date} a las ${item.startTime}.`;
    const url = `https://wa.me/${digits}?text=${encodeURIComponent(text)}`;
    try {
      await Linking.openURL(url);
    } catch {
      Alert.alert(
        "WhatsApp no disponible",
        "No se pudo abrir WhatsApp en este dispositivo.",
      );
    }
  };

  const confirmCancelAppointment = (item: AdminAppointment) => {
    Alert.alert(
      "Cancelar cita",
      `¿Cancelar la cita de ${item.customerName} (${item.date} ${item.startTime})?`,
      [
        { text: "Volver", style: "cancel" },
        {
          text: "Cancelar cita",
          style: "destructive",
          onPress: () => {
            void (async () => {
              setBusyId(item.id);
              setErrorText(null);
              setNoticeText(null);
              try {
                await cancelAdminAppointment(item.id);
                setAppointments((prev) =>
                  prev.map((row) =>
                    row.id === item.id ? { ...row, status: "cancelled" } : row,
                  ),
                );
              } catch (error) {
                handleError(error, "No se pudo cancelar la cita.");
              } finally {
                setBusyId(null);
              }
            })();
          },
        },
      ],
    );
  };

  const confirmAnonymizeAppointment = (item: AdminAppointment) => {
    const futureConfirmed =
      item.status === "confirmed" && item.date >= todayDate;
    Alert.alert(
      "Anonimizar datos (RGPD)",
      futureConfirmed
        ? `Se borrarán nombre, teléfono y notas de ${item.customerName} de forma irreversible y la cita pasará a cancelada. ¿Continuar?`
        : `Se borrarán nombre, teléfono y notas de ${item.customerName} de forma irreversible. ¿Continuar?`,
      [
        { text: "Volver", style: "cancel" },
        {
          text: "Anonimizar",
          style: "destructive",
          onPress: () => {
            void (async () => {
              setAnonymizingId(item.id);
              setErrorText(null);
              setNoticeText(null);
              try {
                const updated = await anonymizeAdminAppointment(item.id);
                setAppointments((prev) =>
                  prev.map((row) =>
                    row.id === item.id
                      ? {
                          ...row,
                          customerName: updated.customerName,
                          customerPhone: null,
                          customerEmail: null,
                          reminderSentAt: null,
                          notes: null,
                          status: updated.status,
                        }
                      : row,
                  ),
                );
                setNoticeText("Datos de la cita anonimizados.");
              } catch (error) {
                handleError(error, "No se pudo anonimizar la cita.");
              } finally {
                setAnonymizingId(null);
              }
            })();
          },
        },
      ],
    );
  };

  const handleAddChunk = async () => {
    const trimmed = newChunkText.trim();
    if (!trimmed || savingChunk) return;

    setSavingChunk(true);
    setErrorText(null);
    setNoticeText(null);

    try {
      const created = await addKnowledgeChunk(trimmed);
      setChunks((prev) => [created, ...prev]);
      setNewChunkText("");
    } catch (error) {
      handleError(error, "No se pudo guardar el bloque de conocimiento.");
    } finally {
      setSavingChunk(false);
    }
  };

  const confirmDeleteChunk = (chunk: KnowledgeChunk) => {
    Alert.alert(
      "Eliminar bloque",
      "¿Seguro que quieres eliminar este bloque de Conocimiento IA?",
      [
        { text: "Cancelar", style: "cancel" },
        {
          text: "Eliminar",
          style: "destructive",
          onPress: () => {
            void (async () => {
              setBusyId(chunk.id);
              setErrorText(null);
              setNoticeText(null);
              try {
                await deleteKnowledgeChunk(chunk.id);
                setChunks((prev) => prev.filter((item) => item.id !== chunk.id));
              } catch (error) {
                handleError(error, "No se pudo eliminar el bloque.");
              } finally {
                setBusyId(null);
              }
            })();
          },
        },
      ],
    );
  };

  const counts = useMemo(() => {
    let today = 0;
    let upcoming = 0;
    let cancelled = 0;
    let confirmed = 0;

    for (const item of appointments) {
      if (item.status === "confirmed") {
        confirmed += 1;
        if (item.date === todayDate) {
          today += 1;
        } else if (item.date > todayDate) {
          upcoming += 1;
        }
      } else {
        cancelled += 1;
      }
    }

    return {
      all: appointments.length,
      confirmed,
      today,
      upcoming,
      cancelled,
    };
  }, [appointments, todayDate]);

  const agendaSections = useMemo<AgendaSection[]>(() => {
    const query = searchQuery.trim().toLowerCase();
    const queryDigits = query.replace(/\D/g, "");

    const searched = appointments.filter((item) => {
      if (!query) return true;
      const inName = item.customerName.toLowerCase().includes(query);
      const inService = item.serviceName.toLowerCase().includes(query);
      const inDate = item.date.toLowerCase().includes(query);
      const phone = item.customerPhone ?? "";
      const inPhoneText = phone.toLowerCase().includes(query);
      const inPhoneDigits =
        queryDigits.length >= 3 &&
        phone.replace(/\D/g, "").includes(queryDigits);
      return inName || inService || inDate || inPhoneText || inPhoneDigits;
    });

    if (agendaFilter === "today") {
      const items = searched.filter(
        (item) => item.status === "confirmed" && item.date === todayDate,
      );
      return items.length > 0
        ? [{ key: "today", title: `Hoy (${todayDate})`, items }]
        : [];
    }

    if (agendaFilter === "upcoming") {
      const items = searched.filter(
        (item) => item.status === "confirmed" && item.date > todayDate,
      );
      return items.length > 0
        ? [{ key: "upcoming", title: "Próximas citas", items }]
        : [];
    }

    if (agendaFilter === "cancelled") {
      const items = searched.filter((item) => item.status !== "confirmed");
      return items.length > 0
        ? [{ key: "cancelled", title: "Canceladas", items }]
        : [];
    }

    const todayItems = searched.filter(
      (item) => item.status === "confirmed" && item.date === todayDate,
    );
    const upcomingItems = searched.filter(
      (item) => item.status === "confirmed" && item.date > todayDate,
    );
    const historyItems = searched.filter(
      (item) => item.status !== "confirmed" || item.date < todayDate,
    );

    const sections: AgendaSection[] = [];
    if (todayItems.length > 0) {
      sections.push({
        key: "today",
        title: `Hoy · ${todayDate}`,
        items: todayItems,
      });
    }
    if (upcomingItems.length > 0) {
      sections.push({
        key: "upcoming",
        title: "Próximas",
        items: upcomingItems,
      });
    }
    if (historyItems.length > 0) {
      sections.push({
        key: "history",
        title: "Historial y canceladas",
        items: historyItems,
      });
    }
    return sections;
  }, [appointments, agendaFilter, searchQuery, todayDate]);

  const filterChips: { id: AgendaFilter; label: string }[] = [
    { id: "all", label: `Todas (${counts.all})` },
    { id: "today", label: `Hoy (${counts.today})` },
    { id: "upcoming", label: `Próximas (${counts.upcoming})` },
    { id: "cancelled", label: `Canceladas (${counts.cancelled})` },
  ];

  const tabs: { id: AdminTab; label: string }[] = [
    { id: "agenda", label: "Agenda" },
    { id: "blocks", label: "Bloqueos" },
    { id: "knowledge", label: "IA" },
    { id: "config", label: "Config" },
  ];

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: "#f8fafc" }}>
      <StatusBar style="dark" />
      <KeyboardAvoidingView
        style={{ flex: 1 }}
        behavior={Platform.OS === "ios" ? "padding" : "height"}
        keyboardVerticalOffset={Platform.OS === "ios" ? 0 : 20}
      >
        <View className="flex-row items-center justify-between border-b border-slate-200 bg-white px-4 py-3">
          <View className="flex-row items-center gap-3 flex-1 pr-2">
            <Pressable
              onPress={handleBackToChat}
              className="rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5"
            >
              <Text className="text-xs font-medium text-slate-700">← Chat</Text>
            </Pressable>
            <View className="flex-1">
              <Text
                numberOfLines={1}
                className="text-base font-semibold text-slate-900"
              >
                Panel Admin
              </Text>
              <Text numberOfLines={1} className="text-xs text-slate-500">
                {businessName}
              </Text>
            </View>
          </View>

          {authenticated ? (
            <Pressable
              onPress={handleLogout}
              className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-1.5"
            >
              <Text className="text-xs font-medium text-slate-700">Salir</Text>
            </Pressable>
          ) : null}
        </View>

        {checkingSession ? (
          <View className="flex-1 items-center justify-center px-5">
            <ActivityIndicator size="small" color="#0f172a" />
            <Text className="mt-2 text-xs text-slate-500">
              Comprobando sesión...
            </Text>
          </View>
        ) : !authenticated ? (
          <View className="flex-1 justify-center px-5">
            <View className="rounded-2xl border border-slate-200 bg-white p-5 gap-4">
              <View>
                <Text className="text-lg font-semibold text-slate-900">
                  Acceso administrador
                </Text>
                <Text className="mt-1 text-xs text-slate-500">
                  Introduce la contraseña de administración para gestionar citas,
                  bloqueos, horarios, servicios y Conocimiento IA. La sesión se
                  guarda de forma segura en este dispositivo.
                </Text>
              </View>

              <TextInput
                value={password}
                onChangeText={setPassword}
                placeholder="Contraseña"
                placeholderTextColor="#94a3b8"
                secureTextEntry
                autoCapitalize="none"
                autoCorrect={false}
                editable={!loginLoading}
                onSubmitEditing={handleLogin}
                className="rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-3 text-sm text-slate-900"
              />

              {errorText ? (
                <View className="rounded-xl border border-red-200 bg-red-50 px-3 py-2">
                  <Text className="text-xs text-red-700">{errorText}</Text>
                </View>
              ) : null}

              <Pressable
                onPress={handleLogin}
                disabled={loginLoading || !password.trim()}
                className={
                  !loginLoading && password.trim()
                    ? "items-center rounded-xl bg-slate-900 py-3"
                    : "items-center rounded-xl bg-slate-300 py-3"
                }
              >
                {loginLoading ? (
                  <ActivityIndicator size="small" color="#ffffff" />
                ) : (
                  <Text className="text-sm font-semibold text-white">
                    Entrar
                  </Text>
                )}
              </Pressable>
            </View>
          </View>
        ) : (
          <View className="flex-1">
            <View className="flex-row gap-1.5 border-b border-slate-200 bg-white px-3 py-2.5">
              {tabs.map((tab) => {
                const selected = activeTab === tab.id;
                return (
                  <Pressable
                    key={tab.id}
                    onPress={() => {
                      setActiveTab(tab.id);
                      setErrorText(null);
                      setNoticeText(null);
                    }}
                    className={
                      selected
                        ? "flex-1 items-center rounded-xl bg-slate-900 px-1 py-2"
                        : "flex-1 items-center rounded-xl border border-slate-200 bg-slate-50 px-1 py-2"
                    }
                  >
                    <Text
                      numberOfLines={1}
                      className={
                        selected
                          ? "text-xs font-semibold text-white"
                          : "text-xs font-medium text-slate-700"
                      }
                    >
                      {tab.label}
                    </Text>
                  </Pressable>
                );
              })}
            </View>

            {errorText ? (
              <View className="border-b border-red-200 bg-red-50 px-4 py-2.5">
                <Text className="text-xs text-red-700">{errorText}</Text>
              </View>
            ) : noticeText ? (
              <View className="border-b border-emerald-200 bg-emerald-50 px-4 py-2.5">
                <Text className="text-xs text-emerald-800">{noticeText}</Text>
              </View>
            ) : null}

            <ScrollView
              className="flex-1"
              contentContainerStyle={{ padding: 16, paddingBottom: 36, gap: 12 }}
              refreshControl={
                <RefreshControl
                  refreshing={refreshing}
                  onRefresh={() => void loadAdminData(true)}
                />
              }
            >
              {loadingData && !refreshing ? (
                <View className="items-center py-10">
                  <ActivityIndicator size="small" color="#0f172a" />
                  <Text className="mt-2 text-xs text-slate-500">
                    Cargando datos...
                  </Text>
                </View>
              ) : activeTab === "agenda" ? (
                <>
                  <Pressable
                    onPress={openManualModal}
                    className="items-center rounded-xl bg-slate-900 py-3"
                  >
                    <Text className="text-sm font-semibold text-white">
                      + Nueva cita manual
                    </Text>
                  </Pressable>

                  <View className="flex-row items-center gap-2">
                    <TextInput
                      value={searchQuery}
                      onChangeText={setSearchQuery}
                      placeholder="Buscar por paciente, teléfono o servicio..."
                      placeholderTextColor="#94a3b8"
                      autoCorrect={false}
                      className="flex-1 rounded-xl border border-slate-200 bg-white px-3.5 py-2.5 text-sm text-slate-900"
                    />
                    {searchQuery.length > 0 ? (
                      <Pressable
                        onPress={() => setSearchQuery("")}
                        className="rounded-xl border border-slate-200 bg-white px-3 py-2.5"
                      >
                        <Text className="text-xs font-semibold text-slate-600">
                          ✕
                        </Text>
                      </Pressable>
                    ) : (
                      <Pressable
                        onPress={() => void loadAdminData(true)}
                        className="rounded-xl border border-slate-200 bg-white px-3 py-2.5"
                      >
                        <Text className="text-xs font-medium text-slate-700">
                          Actualizar
                        </Text>
                      </Pressable>
                    )}
                  </View>

                  <View className="flex-row flex-wrap gap-2">
                    {filterChips.map((chip) => {
                      const selected = agendaFilter === chip.id;
                      return (
                        <Pressable
                          key={chip.id}
                          onPress={() => setAgendaFilter(chip.id)}
                          className={
                            selected
                              ? "rounded-full bg-slate-900 px-3 py-1.5"
                              : "rounded-full border border-slate-300 bg-white px-3 py-1.5"
                          }
                        >
                          <Text
                            className={
                              selected
                                ? "text-xs font-medium text-white"
                                : "text-xs font-medium text-slate-700"
                            }
                          >
                            {chip.label}
                          </Text>
                        </Pressable>
                      );
                    })}
                  </View>

                  {agendaSections.length === 0 ? (
                    <View className="rounded-2xl border border-slate-200 bg-white p-5 items-center">
                      <Text className="text-sm text-slate-500">
                        No hay citas que coincidan con esta vista.
                      </Text>
                    </View>
                  ) : (
                    agendaSections.map((section) => (
                      <View key={section.key} className="gap-2.5">
                        <View className="flex-row items-center justify-between pt-1">
                          <Text className="text-xs font-semibold uppercase tracking-wide text-slate-500">
                            {section.title}
                          </Text>
                          <Text className="text-xs text-slate-400">
                            {`${section.items.length}`}
                          </Text>
                        </View>

                        {section.items.map((item) => {
                          const isConfirmed = item.status === "confirmed";
                          const isToday = item.date === todayDate && isConfirmed;
                          const isBusy = busyId === item.id;
                          const isAnonymizing = anonymizingId === item.id;
                          const isAnonymized =
                            item.customerName === "Cliente anonimizado" &&
                            !item.customerPhone &&
                            !item.customerEmail &&
                            !item.notes;

                          return (
                            <View
                              key={item.id}
                              className={
                                isToday
                                  ? "rounded-2xl border border-sky-300 bg-white p-4 gap-2"
                                  : "rounded-2xl border border-slate-200 bg-white p-4 gap-2"
                              }
                            >
                              <View className="flex-row items-center justify-between gap-2">
                                <Text className="text-xs font-semibold text-slate-900">
                                  {`${item.date} · ${item.startTime} - ${item.endTime}`}
                                </Text>
                                <View
                                  className={
                                    isConfirmed
                                      ? "rounded-full bg-emerald-100 px-2.5 py-0.5"
                                      : "rounded-full bg-slate-200 px-2.5 py-0.5"
                                  }
                                >
                                  <Text
                                    className={
                                      isConfirmed
                                        ? "text-xs font-medium text-emerald-800"
                                        : "text-xs font-medium text-slate-600"
                                    }
                                  >
                                    {isConfirmed ? "Confirmada" : "Cancelada"}
                                  </Text>
                                </View>
                              </View>

                              <Text className="text-sm font-semibold text-slate-900">
                                {item.serviceName}
                                {item.durationMinutes
                                  ? ` (${item.durationMinutes} min)`
                                  : ""}
                              </Text>

                              <Text className="text-sm text-slate-700">
                                {item.customerName}
                                {item.customerPhone
                                  ? ` · ${item.customerPhone}`
                                  : ""}
                              </Text>

                              {item.customerEmail ? (
                                <Text className="text-xs text-slate-600">
                                  {`Email: ${item.customerEmail}${item.reminderSentAt ? " · Recordatorio enviado" : ""}`}
                                </Text>
                              ) : null}

                              {item.notes ? (
                                <Text className="text-xs text-slate-500">
                                  {`Nota: ${item.notes}`}
                                </Text>
                              ) : null}

                              <View className="flex-row flex-wrap items-center gap-2 pt-1">
                                {item.customerPhone ? (
                                  <>
                                    <Pressable
                                      onPress={() =>
                                        void handleCallPatient(
                                          item.customerPhone!,
                                        )
                                      }
                                      className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-1.5"
                                    >
                                      <Text className="text-xs font-medium text-slate-800">
                                        Llamar
                                      </Text>
                                    </Pressable>

                                    <Pressable
                                      onPress={() =>
                                        void handleWhatsAppPatient(item)
                                      }
                                      className="rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-1.5"
                                    >
                                      <Text className="text-xs font-medium text-emerald-800">
                                        WhatsApp
                                      </Text>
                                    </Pressable>
                                  </>
                                ) : null}

                                {isConfirmed ? (
                                  <Pressable
                                    onPress={() =>
                                      confirmCancelAppointment(item)
                                    }
                                    disabled={isBusy || isAnonymizing}
                                    className="rounded-lg border border-red-200 bg-red-50 px-3 py-1.5"
                                  >
                                    <Text className="text-xs font-medium text-red-700">
                                      {isBusy
                                        ? "Cancelando..."
                                        : "Cancelar cita"}
                                    </Text>
                                  </Pressable>
                                ) : null}

                                {!isAnonymized ? (
                                  <Pressable
                                    onPress={() =>
                                      confirmAnonymizeAppointment(item)
                                    }
                                    disabled={isBusy || isAnonymizing}
                                    className="rounded-lg border border-slate-300 bg-slate-100 px-3 py-1.5"
                                  >
                                    <Text className="text-xs font-medium text-slate-700">
                                      {isAnonymizing
                                        ? "Anonimizando..."
                                        : "Anonimizar"}
                                    </Text>
                                  </Pressable>
                                ) : null}
                              </View>
                            </View>
                          );
                        })}
                      </View>
                    ))
                  )}
                </>
              ) : activeTab === "blocks" ? (
                <>
                  <View className="rounded-2xl border border-slate-200 bg-white p-4 gap-3">
                    <Text className="text-sm font-semibold text-slate-900">
                      Bloquear festivo, vacaciones o franja
                    </Text>

                    <View className="flex-row gap-2">
                      <Pressable
                        onPress={() => setBlockAllDay(true)}
                        className={
                          blockAllDay
                            ? "flex-1 items-center rounded-xl bg-slate-900 py-2"
                            : "flex-1 items-center rounded-xl border border-slate-200 bg-slate-50 py-2"
                        }
                      >
                        <Text
                          className={
                            blockAllDay
                              ? "text-xs font-semibold text-white"
                              : "text-xs font-medium text-slate-700"
                          }
                        >
                          Día completo / Rango
                        </Text>
                      </Pressable>

                      <Pressable
                        onPress={() => setBlockAllDay(false)}
                        className={
                          !blockAllDay
                            ? "flex-1 items-center rounded-xl bg-slate-900 py-2"
                            : "flex-1 items-center rounded-xl border border-slate-200 bg-slate-50 py-2"
                        }
                      >
                        <Text
                          className={
                            !blockAllDay
                              ? "text-xs font-semibold text-white"
                              : "text-xs font-medium text-slate-700"
                          }
                        >
                          Franja horaria
                        </Text>
                      </Pressable>
                    </View>

                    <View className="gap-1.5">
                      <Text className="text-xs font-medium text-slate-600">
                        {blockAllDay ? "Fecha inicio (YYYY-MM-DD)" : "Fecha (YYYY-MM-DD)"}
                      </Text>
                      <View className="flex-row items-center gap-2">
                        <Pressable
                          onPress={() =>
                            setBlockStartDate(shiftIsoDate(blockStartDate || todayDate, -1))
                          }
                          className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-2.5"
                        >
                          <Text className="text-xs font-semibold text-slate-700">-1d</Text>
                        </Pressable>
                        <TextInput
                          value={blockStartDate}
                          onChangeText={setBlockStartDate}
                          placeholder="YYYY-MM-DD"
                          placeholderTextColor="#94a3b8"
                          autoCorrect={false}
                          className="flex-1 rounded-xl border border-slate-200 bg-slate-50 px-3 py-2.5 text-sm text-slate-900"
                        />
                        <Pressable
                          onPress={() =>
                            setBlockStartDate(shiftIsoDate(blockStartDate || todayDate, 1))
                          }
                          className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-2.5"
                        >
                          <Text className="text-xs font-semibold text-slate-700">+1d</Text>
                        </Pressable>
                      </View>
                      <View className="flex-row gap-2 pt-1">
                        <Pressable
                          onPress={() => setBlockStartDate(todayDate)}
                          className="rounded-full border border-slate-200 bg-slate-50 px-2.5 py-1"
                        >
                          <Text className="text-xs text-slate-700">Hoy</Text>
                        </Pressable>
                        <Pressable
                          onPress={() => setBlockStartDate(shiftIsoDate(todayDate, 1))}
                          className="rounded-full border border-slate-200 bg-slate-50 px-2.5 py-1"
                        >
                          <Text className="text-xs text-slate-700">Mañana</Text>
                        </Pressable>
                      </View>
                    </View>

                    {blockAllDay ? (
                      <View className="gap-1.5">
                        <Text className="text-xs font-medium text-slate-600">
                          Fecha fin opcional (dejar vacío para un solo día)
                        </Text>
                        <TextInput
                          value={blockEndDate}
                          onChangeText={setBlockEndDate}
                          placeholder="YYYY-MM-DD (opcional)"
                          placeholderTextColor="#94a3b8"
                          autoCorrect={false}
                          className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-2.5 text-sm text-slate-900"
                        />
                      </View>
                    ) : (
                      <View className="flex-row gap-3">
                        <View className="flex-1 gap-1.5">
                          <Text className="text-xs font-medium text-slate-600">
                            Desde (HH:mm)
                          </Text>
                          <TextInput
                            value={blockStartTime}
                            onChangeText={setBlockStartTime}
                            placeholder="13:00"
                            placeholderTextColor="#94a3b8"
                            autoCorrect={false}
                            className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-2.5 text-sm text-slate-900"
                          />
                        </View>
                        <View className="flex-1 gap-1.5">
                          <Text className="text-xs font-medium text-slate-600">
                            Hasta (HH:mm)
                          </Text>
                          <TextInput
                            value={blockEndTime}
                            onChangeText={setBlockEndTime}
                            placeholder="15:00"
                            placeholderTextColor="#94a3b8"
                            autoCorrect={false}
                            className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-2.5 text-sm text-slate-900"
                          />
                        </View>
                      </View>
                    )}

                    <View className="gap-1.5">
                      <Text className="text-xs font-medium text-slate-600">
                        Motivo (opcional)
                      </Text>
                      <View className="flex-row flex-wrap gap-1.5">
                        {QUICK_BLOCK_REASONS.map((label) => (
                          <Pressable
                            key={label}
                            onPress={() => setBlockReason(label)}
                            className="rounded-full border border-slate-200 bg-slate-50 px-2.5 py-1"
                          >
                            <Text className="text-xs text-slate-700">{label}</Text>
                          </Pressable>
                        ))}
                      </View>
                      <TextInput
                        value={blockReason}
                        onChangeText={setBlockReason}
                        placeholder="Ej.: Festivo local, vacaciones..."
                        placeholderTextColor="#94a3b8"
                        maxLength={200}
                        className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-2.5 text-sm text-slate-900"
                      />
                    </View>

                    <Pressable
                      onPress={handleCreateBlock}
                      disabled={savingBlock}
                      className={
                        savingBlock
                          ? "items-center rounded-xl bg-slate-300 py-3"
                          : "items-center rounded-xl bg-slate-900 py-3"
                      }
                    >
                      <Text className="text-sm font-semibold text-white">
                        {savingBlock ? "Guardando bloqueo..." : "Guardar bloqueo"}
                      </Text>
                    </Pressable>
                  </View>

                  {blocks.length === 0 ? (
                    <View className="rounded-2xl border border-slate-200 bg-white p-5 items-center">
                      <Text className="text-sm text-slate-500">
                        No hay bloqueos activos en la agenda.
                      </Text>
                    </View>
                  ) : (
                    blocks.map((block) => {
                      const isBusy = busyId === block.id;
                      const rangeLabel = block.isAllDay
                        ? block.startDate === block.endDate
                          ? `${block.startDate} · Todo el día`
                          : `${block.startDate} → ${block.endDate} · Todo el día`
                        : `${block.startDate} · ${block.startTime} - ${block.endTime}`;

                      return (
                        <View
                          key={block.id}
                          className="rounded-2xl border border-amber-200 bg-white p-4 gap-2"
                        >
                          <View className="flex-row items-center justify-between gap-2">
                            <Text className="text-xs font-semibold text-slate-900 flex-1">
                              {rangeLabel}
                            </Text>
                            <Pressable
                              onPress={() => confirmDeleteBlock(block)}
                              disabled={isBusy}
                              className="rounded-lg border border-red-200 bg-red-50 px-2.5 py-1"
                            >
                              <Text className="text-xs font-medium text-red-700">
                                {isBusy ? "Quitando..." : "Eliminar"}
                              </Text>
                            </Pressable>
                          </View>
                          {block.reason ? (
                            <Text className="text-sm text-slate-700">
                              {block.reason}
                            </Text>
                          ) : (
                            <Text className="text-xs text-slate-400">
                              Sin motivo especificado
                            </Text>
                          )}
                        </View>
                      );
                    })
                  )}
                </>
              ) : activeTab === "knowledge" ? (
                <>
                  <View className="rounded-2xl border border-slate-200 bg-white p-4 gap-3">
                    <Text className="text-sm font-semibold text-slate-900">
                      Añadir información al asistente
                    </Text>
                    <TextInput
                      value={newChunkText}
                      onChangeText={setNewChunkText}
                      placeholder="Ej.: Horario de urgencias, precios, políticas de cancelación..."
                      placeholderTextColor="#94a3b8"
                      multiline
                      maxLength={8000}
                      editable={!savingChunk}
                      className="min-h-24 rounded-xl border border-slate-200 bg-slate-50 p-3 text-sm text-slate-900"
                      style={{ textAlignVertical: "top" }}
                    />
                    <View className="flex-row items-center justify-between">
                      <Text className="text-xs text-slate-400">
                        {`${newChunkText.trim().length} / 8000`}
                      </Text>
                      <Pressable
                        onPress={handleAddChunk}
                        disabled={savingChunk || !newChunkText.trim()}
                        className={
                          !savingChunk && newChunkText.trim()
                            ? "rounded-xl bg-slate-900 px-4 py-2"
                            : "rounded-xl bg-slate-300 px-4 py-2"
                        }
                      >
                        <Text className="text-xs font-semibold text-white">
                          {savingChunk ? "Guardando..." : "Guardar bloque"}
                        </Text>
                      </Pressable>
                    </View>
                  </View>

                  {chunks.length === 0 ? (
                    <View className="rounded-2xl border border-slate-200 bg-white p-5 items-center">
                      <Text className="text-sm text-slate-500">
                        No hay bloques de conocimiento todavía.
                      </Text>
                    </View>
                  ) : (
                    chunks.map((chunk) => {
                      const isBusy = busyId === chunk.id;
                      return (
                        <View
                          key={chunk.id}
                          className="rounded-2xl border border-slate-200 bg-white p-4 gap-2"
                        >
                          <View className="flex-row items-center justify-between gap-2">
                            <Text className="text-xs text-slate-400">
                              {formatCreatedAt(chunk.created_at)}
                            </Text>
                            <Pressable
                              onPress={() => confirmDeleteChunk(chunk)}
                              disabled={isBusy}
                              className="rounded-lg border border-red-200 bg-red-50 px-2.5 py-1"
                            >
                              <Text className="text-xs font-medium text-red-700">
                                {isBusy ? "Eliminando..." : "Eliminar"}
                              </Text>
                            </Pressable>
                          </View>
                          <Text className="text-sm leading-5 text-slate-800">
                            {chunk.content}
                          </Text>
                        </View>
                      );
                    })
                  )}
                </>
              ) : (
                <>
                  {/* Horario habitual */}
                  <View className="rounded-2xl border border-slate-200 bg-white p-4 gap-3">
                    <View>
                      <Text className="text-sm font-semibold text-slate-900">
                        Horario habitual
                      </Text>
                      <Text className="mt-0.5 text-xs text-slate-500">
                        {`Horario continuo por día (${businessTimeZone}). Para pausas puntuales o festivos usa la pestaña Bloqueos.`}
                      </Text>
                    </View>

                    <View className="gap-2">
                      {WEEKDAY_ITEMS.map(({ key, label }) => {
                        const day = weekDraft[key];
                        return (
                          <View
                            key={key}
                            className="rounded-xl border border-slate-200 bg-slate-50 p-3 gap-2"
                          >
                            <View className="flex-row items-center justify-between">
                              <Text className="text-xs font-semibold text-slate-800">
                                {label}
                              </Text>
                              <Pressable
                                onPress={() =>
                                  updateDayDraft(key, { closed: !day.closed })
                                }
                                className={
                                  day.closed
                                    ? "rounded-full bg-slate-200 px-3 py-1"
                                    : "rounded-full bg-emerald-100 px-3 py-1"
                                }
                              >
                                <Text
                                  className={
                                    day.closed
                                      ? "text-xs font-medium text-slate-700"
                                      : "text-xs font-medium text-emerald-800"
                                  }
                                >
                                  {day.closed ? "Cerrado" : "Abierto"}
                                </Text>
                              </Pressable>
                            </View>

                            {!day.closed ? (
                              <View className="flex-row gap-2.5">
                                <View className="flex-1 gap-1">
                                  <Text className="text-xs text-slate-500">
                                    Apertura (HH:mm)
                                  </Text>
                                  <TextInput
                                    value={day.open}
                                    onChangeText={(val) =>
                                      updateDayDraft(key, { open: val })
                                    }
                                    placeholder="09:00"
                                    placeholderTextColor="#94a3b8"
                                    autoCorrect={false}
                                    className="rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm text-slate-900"
                                  />
                                </View>
                                <View className="flex-1 gap-1">
                                  <Text className="text-xs text-slate-500">
                                    Cierre (HH:mm)
                                  </Text>
                                  <TextInput
                                    value={day.close}
                                    onChangeText={(val) =>
                                      updateDayDraft(key, { close: val })
                                    }
                                    placeholder="18:00"
                                    placeholderTextColor="#94a3b8"
                                    autoCorrect={false}
                                    className="rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm text-slate-900"
                                  />
                                </View>
                              </View>
                            ) : null}
                          </View>
                        );
                      })}
                    </View>

                    <Pressable
                      onPress={handleSaveWorkingHours}
                      disabled={savingHours}
                      className={
                        savingHours
                          ? "items-center rounded-xl bg-slate-300 py-3"
                          : "items-center rounded-xl bg-slate-900 py-3"
                      }
                    >
                      <Text className="text-sm font-semibold text-white">
                        {savingHours ? "Guardando horario..." : "Guardar horario"}
                      </Text>
                    </Pressable>
                  </View>

                  {/* Gestión de servicios */}
                  <View className="rounded-2xl border border-slate-200 bg-white p-4 gap-3">
                    <View className="flex-row items-center justify-between">
                      <Text className="text-sm font-semibold text-slate-900">
                        {editingServiceId ? "Editar servicio" : "Añadir servicio"}
                      </Text>
                      {editingServiceId ? (
                        <Pressable
                          onPress={resetServiceForm}
                          className="rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1"
                        >
                          <Text className="text-xs font-medium text-slate-700">
                            Cancelar
                          </Text>
                        </Pressable>
                      ) : null}
                    </View>

                    <TextInput
                      value={svcName}
                      onChangeText={setSvcName}
                      placeholder="Nombre del servicio (obligatorio)"
                      placeholderTextColor="#94a3b8"
                      maxLength={120}
                      className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-2.5 text-sm text-slate-900"
                    />

                    <View className="flex-row gap-2.5">
                      <View className="flex-1 gap-1">
                        <Text className="text-xs text-slate-500">
                          Duración (min)
                        </Text>
                        <TextInput
                          value={svcDuration}
                          onChangeText={setSvcDuration}
                          placeholder="30"
                          placeholderTextColor="#94a3b8"
                          keyboardType="number-pad"
                          className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-2.5 text-sm text-slate-900"
                        />
                      </View>
                      <View className="flex-1 gap-1">
                        <Text className="text-xs text-slate-500">
                          Precio (€)
                        </Text>
                        <TextInput
                          value={svcPrice}
                          onChangeText={setSvcPrice}
                          placeholder="45,00"
                          placeholderTextColor="#94a3b8"
                          keyboardType="decimal-pad"
                          className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-2.5 text-sm text-slate-900"
                        />
                      </View>
                    </View>

                    <TextInput
                      value={svcDescription}
                      onChangeText={setSvcDescription}
                      placeholder="Descripción breve (opcional)"
                      placeholderTextColor="#94a3b8"
                      maxLength={500}
                      multiline
                      className="min-h-16 rounded-xl border border-slate-200 bg-slate-50 p-3 text-sm text-slate-900"
                      style={{ textAlignVertical: "top" }}
                    />

                    <View className="flex-row items-center justify-between">
                      <Text className="text-xs font-medium text-slate-700">
                        Disponible para reservas
                      </Text>
                      <Pressable
                        onPress={() => setSvcActive((prev) => !prev)}
                        className={
                          svcActive
                            ? "rounded-full bg-emerald-100 px-3 py-1"
                            : "rounded-full bg-slate-200 px-3 py-1"
                        }
                      >
                        <Text
                          className={
                            svcActive
                              ? "text-xs font-medium text-emerald-800"
                              : "text-xs font-medium text-slate-700"
                          }
                        >
                          {svcActive ? "Activo" : "Inactivo"}
                        </Text>
                      </Pressable>
                    </View>

                    <Pressable
                      onPress={handleSubmitService}
                      disabled={savingService}
                      className={
                        savingService
                          ? "items-center rounded-xl bg-slate-300 py-3"
                          : "items-center rounded-xl bg-slate-900 py-3"
                      }
                    >
                      <Text className="text-sm font-semibold text-white">
                        {savingService
                          ? "Guardando servicio..."
                          : editingServiceId
                            ? "Guardar cambios"
                            : "Crear servicio"}
                      </Text>
                    </Pressable>
                  </View>

                  <View className="gap-2.5">
                    <Text className="text-xs font-semibold uppercase tracking-wide text-slate-500 pt-1">
                      {`Servicios configurados (${services.length})`}
                    </Text>

                    {services.length === 0 ? (
                      <View className="rounded-2xl border border-slate-200 bg-white p-5 items-center">
                        <Text className="text-sm text-slate-500">
                          No hay servicios registrados todavía.
                        </Text>
                      </View>
                    ) : (
                      services.map((svc) => {
                        const isBusy = busyId === svc.id;
                        return (
                          <View
                            key={svc.id}
                            className="rounded-2xl border border-slate-200 bg-white p-4 gap-2"
                          >
                            <View className="flex-row items-center justify-between gap-2">
                              <Text className="text-sm font-semibold text-slate-900 flex-1">
                                {svc.name}
                              </Text>
                              <View
                                className={
                                  svc.isActive
                                    ? "rounded-full bg-emerald-100 px-2.5 py-0.5"
                                    : "rounded-full bg-slate-200 px-2.5 py-0.5"
                                }
                              >
                                <Text
                                  className={
                                    svc.isActive
                                      ? "text-xs font-medium text-emerald-800"
                                      : "text-xs font-medium text-slate-600"
                                  }
                                >
                                  {svc.isActive ? "Activo" : "Inactivo"}
                                </Text>
                              </View>
                            </View>

                            <Text className="text-xs font-medium text-slate-600">
                              {`${svc.durationMinutes} min · ${formatPriceEur(svc.priceEur)}`}
                            </Text>

                            {svc.description ? (
                              <Text className="text-xs text-slate-500">
                                {svc.description}
                              </Text>
                            ) : null}

                            <View className="flex-row flex-wrap items-center gap-2 pt-1">
                              <Pressable
                                onPress={() => startEditService(svc)}
                                disabled={isBusy}
                                className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-1.5"
                              >
                                <Text className="text-xs font-medium text-slate-800">
                                  Editar
                                </Text>
                              </Pressable>

                              <Pressable
                                onPress={() => void handleToggleServiceActive(svc)}
                                disabled={isBusy}
                                className={
                                  svc.isActive
                                    ? "rounded-lg border border-amber-200 bg-amber-50 px-3 py-1.5"
                                    : "rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-1.5"
                                }
                              >
                                <Text
                                  className={
                                    svc.isActive
                                      ? "text-xs font-medium text-amber-800"
                                      : "text-xs font-medium text-emerald-800"
                                  }
                                >
                                  {isBusy
                                    ? "Actualizando..."
                                    : svc.isActive
                                      ? "Desactivar"
                                      : "Activar"}
                                </Text>
                              </Pressable>

                              <Pressable
                                onPress={() => confirmDeleteService(svc)}
                                disabled={isBusy}
                                className="rounded-lg border border-red-200 bg-red-50 px-3 py-1.5"
                              >
                                <Text className="text-xs font-medium text-red-700">
                                  Eliminar
                                </Text>
                              </Pressable>
                            </View>
                          </View>
                        );
                      })
                    )}
                  </View>
                </>
              )}
            </ScrollView>
          </View>
        )}
      </KeyboardAvoidingView>

      <Modal
        visible={manualModalOpen}
        animationType="slide"
        onRequestClose={() => setManualModalOpen(false)}
      >
        <SafeAreaView style={{ flex: 1, backgroundColor: "#f8fafc" }}>
          <KeyboardAvoidingView
            style={{ flex: 1 }}
            behavior={Platform.OS === "ios" ? "padding" : "height"}
          >
            <View className="flex-row items-center justify-between border-b border-slate-200 bg-white px-4 py-3">
              <Text className="text-base font-semibold text-slate-900">
                Nueva cita manual
              </Text>
              <Pressable
                onPress={() => setManualModalOpen(false)}
                className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-1.5"
              >
                <Text className="text-xs font-medium text-slate-700">Cerrar</Text>
              </Pressable>
            </View>

            <ScrollView
              className="flex-1"
              contentContainerStyle={{ padding: 16, paddingBottom: 32, gap: 14 }}
            >
              {manualError ? (
                <View className="rounded-xl border border-red-200 bg-red-50 px-3 py-2.5">
                  <Text className="text-xs text-red-700">{manualError}</Text>
                </View>
              ) : null}

              <View className="gap-2">
                <Text className="text-xs font-semibold uppercase tracking-wide text-slate-500">
                  1. Servicio
                </Text>
                {activeServices.length === 0 ? (
                  <Text className="text-xs text-slate-500">
                    No hay servicios activos configurados en Config.
                  </Text>
                ) : (
                  <View className="flex-row flex-wrap gap-2">
                    {activeServices.map((svc) => {
                      const selected = manualServiceId === svc.id;
                      return (
                        <Pressable
                          key={svc.id}
                          onPress={() => setManualServiceId(svc.id)}
                          className={
                            selected
                              ? "rounded-xl bg-slate-900 px-3 py-2"
                              : "rounded-xl border border-slate-200 bg-white px-3 py-2"
                          }
                        >
                          <Text
                            className={
                              selected
                                ? "text-xs font-semibold text-white"
                                : "text-xs font-medium text-slate-700"
                            }
                          >
                            {`${svc.name} (${svc.durationMinutes}m · ${formatPriceEur(svc.priceEur)})`}
                          </Text>
                        </Pressable>
                      );
                    })}
                  </View>
                )}
              </View>

              <View className="gap-2">
                <Text className="text-xs font-semibold uppercase tracking-wide text-slate-500">
                  2. Fecha (YYYY-MM-DD)
                </Text>
                <View className="flex-row items-center gap-2">
                  <Pressable
                    onPress={() =>
                      setManualDate(shiftIsoDate(manualDate || todayDate, -1))
                    }
                    className="rounded-xl border border-slate-200 bg-white px-3 py-2.5"
                  >
                    <Text className="text-xs font-semibold text-slate-700">-1d</Text>
                  </Pressable>
                  <TextInput
                    value={manualDate}
                    onChangeText={setManualDate}
                    placeholder="YYYY-MM-DD"
                    placeholderTextColor="#94a3b8"
                    autoCorrect={false}
                    className="flex-1 rounded-xl border border-slate-200 bg-white px-3 py-2.5 text-sm text-slate-900"
                  />
                  <Pressable
                    onPress={() =>
                      setManualDate(shiftIsoDate(manualDate || todayDate, 1))
                    }
                    className="rounded-xl border border-slate-200 bg-white px-3 py-2.5"
                  >
                    <Text className="text-xs font-semibold text-slate-700">+1d</Text>
                  </Pressable>
                </View>
                <View className="flex-row gap-2">
                  {[
                    { label: "Hoy", offset: 0 },
                    { label: "Mañana", offset: 1 },
                    { label: "+2 días", offset: 2 },
                    { label: "+3 días", offset: 3 },
                  ].map((opt) => (
                    <Pressable
                      key={opt.label}
                      onPress={() => setManualDate(shiftIsoDate(todayDate, opt.offset))}
                      className="rounded-full border border-slate-200 bg-white px-2.5 py-1"
                    >
                      <Text className="text-xs text-slate-700">{opt.label}</Text>
                    </Pressable>
                  ))}
                </View>
              </View>

              <View className="gap-2">
                <Text className="text-xs font-semibold uppercase tracking-wide text-slate-500">
                  3. Hueco disponible
                </Text>
                {manualLoadingSlots ? (
                  <View className="flex-row items-center gap-2 py-2">
                    <ActivityIndicator size="small" color="#0f172a" />
                    <Text className="text-xs text-slate-500">
                      Consultando huecos libres...
                    </Text>
                  </View>
                ) : manualSlots.length === 0 ? (
                  <View className="rounded-xl border border-slate-200 bg-white p-3">
                    <Text className="text-xs text-slate-500">
                      {manualClosedReason ?? "No hay huecos libres para esta fecha."}
                    </Text>
                  </View>
                ) : (
                  <View className="flex-row flex-wrap gap-2">
                    {manualSlots.map((slot) => {
                      const selected = manualSelectedTime === slot.label;
                      return (
                        <Pressable
                          key={slot.startsAt}
                          onPress={() => setManualSelectedTime(slot.label)}
                          className={
                            selected
                              ? "rounded-xl bg-slate-900 px-3 py-2"
                              : "rounded-xl border border-slate-200 bg-white px-3 py-2"
                          }
                        >
                          <Text
                            className={
                              selected
                                ? "text-xs font-semibold text-white"
                                : "text-xs font-medium text-slate-800"
                            }
                          >
                            {slot.label}
                          </Text>
                        </Pressable>
                      );
                    })}
                  </View>
                )}
              </View>

              <View className="gap-2">
                <Text className="text-xs font-semibold uppercase tracking-wide text-slate-500">
                  4. Datos del cliente
                </Text>
                <TextInput
                  value={manualName}
                  onChangeText={setManualName}
                  placeholder="Nombre del cliente (obligatorio)"
                  placeholderTextColor="#94a3b8"
                  className="rounded-xl border border-slate-200 bg-white px-3.5 py-2.5 text-sm text-slate-900"
                />
                <TextInput
                  value={manualPhone}
                  onChangeText={setManualPhone}
                  placeholder="Teléfono (obligatorio)"
                  placeholderTextColor="#94a3b8"
                  keyboardType="phone-pad"
                  className="rounded-xl border border-slate-200 bg-white px-3.5 py-2.5 text-sm text-slate-900"
                />
                <TextInput
                  value={manualEmail}
                  onChangeText={setManualEmail}
                  placeholder="Email (opcional, para recordatorio)"
                  placeholderTextColor="#94a3b8"
                  keyboardType="email-address"
                  autoCapitalize="none"
                  autoCorrect={false}
                  className="rounded-xl border border-slate-200 bg-white px-3.5 py-2.5 text-sm text-slate-900"
                />
                <TextInput
                  value={manualNotes}
                  onChangeText={setManualNotes}
                  placeholder="Nota breve (opcional)"
                  placeholderTextColor="#94a3b8"
                  maxLength={500}
                  className="rounded-xl border border-slate-200 bg-white px-3.5 py-2.5 text-sm text-slate-900"
                />
              </View>

              <Pressable
                onPress={handleSaveManualAppointment}
                disabled={savingManual}
                className={
                  savingManual
                    ? "items-center rounded-xl bg-slate-300 py-3.5"
                    : "items-center rounded-xl bg-slate-900 py-3.5"
                }
              >
                <Text className="text-sm font-semibold text-white">
                  {savingManual ? "Guardando cita..." : "Confirmar cita manual"}
                </Text>
              </Pressable>
            </ScrollView>
          </KeyboardAvoidingView>
        </SafeAreaView>
      </Modal>
    </SafeAreaView>
  );
}