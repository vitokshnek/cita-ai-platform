import * as Notifications from "expo-notifications";
import { useLocalSearchParams, useRouter } from "expo-router";
import { StatusBar } from "expo-status-bar";
import { useCallback, useEffect, useMemo, useState } from "react";
import {
  ActivityIndicator,
  Alert,
  KeyboardAvoidingView,
  Linking,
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
  cancelAdminAppointment,
  deleteKnowledgeChunk,
  fetchAdminAppointments,
  fetchKnowledgeChunks,
  hasAdminToken,
  loginAdmin,
  logoutAdmin,
  registerAdminPushToken,
  restoreAdminSession,
  type AdminAppointment,
  type KnowledgeChunk,
} from "../lib/adminApi";
import {
  getPushPlatform,
  requestExpoPushToken,
} from "../lib/pushNotifications";

type AdminTab = "agenda" | "knowledge";
type AgendaFilter = "all" | "today" | "upcoming" | "cancelled";

interface AgendaSection {
  key: string;
  title: string;
  items: AdminAppointment[];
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
    // Fallback to device local date
  }
  const now = new Date();
  const year = now.getFullYear();
  const month = String(now.getMonth() + 1).padStart(2, "0");
  const day = String(now.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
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
  const [appointments, setAppointments] = useState<AdminAppointment[]>([]);
  const [chunks, setChunks] = useState<KnowledgeChunk[]>([]);

  const [loadingData, setLoadingData] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);

  const [newChunkText, setNewChunkText] = useState("");
  const [savingChunk, setSavingChunk] = useState(false);

  const [errorText, setErrorText] = useState<string | null>(null);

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
    if (error instanceof AdminUnauthorizedError) {
      setAuthenticated(false);
      setAppointments([]);
      setChunks([]);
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
        const [agendaResult, knowledgeResult] = await Promise.all([
          fetchAdminAppointments(),
          fetchKnowledgeChunks(),
        ]);
        setBusinessName(agendaResult.businessName);
        setBusinessTimeZone(agendaResult.timeZone);
        setAppointments(agendaResult.appointments);
        setChunks(knowledgeResult);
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

  const handleLogin = async () => {
    const trimmed = password.trim();
    if (!trimmed || loginLoading) return;

    setLoginLoading(true);
    setErrorText(null);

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
    setChunks([]);
    setNewChunkText("");
    setSearchQuery("");
    setErrorText(null);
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

  const handleAddChunk = async () => {
    const trimmed = newChunkText.trim();
    if (!trimmed || savingChunk) return;

    setSavingChunk(true);
    setErrorText(null);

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

  const todayDate = useMemo(
    () => getTodayDateString(businessTimeZone),
    [businessTimeZone],
  );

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
                  Introduce la contraseña de administración para gestionar citas
                  y Conocimiento IA. La sesión se guarda de forma segura en este
                  dispositivo.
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
            <View className="flex-row gap-2 border-b border-slate-200 bg-white px-4 py-2.5">
              <Pressable
                onPress={() => setActiveTab("agenda")}
                className={
                  activeTab === "agenda"
                    ? "flex-1 items-center rounded-xl bg-slate-900 py-2"
                    : "flex-1 items-center rounded-xl border border-slate-200 bg-slate-50 py-2"
                }
              >
                <Text
                  className={
                    activeTab === "agenda"
                      ? "text-xs font-semibold text-white"
                      : "text-xs font-medium text-slate-700"
                  }
                >
                  {`Agenda (${counts.confirmed})`}
                </Text>
              </Pressable>

              <Pressable
                onPress={() => setActiveTab("knowledge")}
                className={
                  activeTab === "knowledge"
                    ? "flex-1 items-center rounded-xl bg-slate-900 py-2"
                    : "flex-1 items-center rounded-xl border border-slate-200 bg-slate-50 py-2"
                }
              >
                <Text
                  className={
                    activeTab === "knowledge"
                      ? "text-xs font-semibold text-white"
                      : "text-xs font-medium text-slate-700"
                  }
                >
                  {`Conocimiento IA (${chunks.length})`}
                </Text>
              </Pressable>
            </View>

            {errorText ? (
              <View className="border-b border-red-200 bg-red-50 px-4 py-2.5">
                <Text className="text-xs text-red-700">{errorText}</Text>
              </View>
            ) : null}

            <ScrollView
              className="flex-1"
              contentContainerStyle={{ padding: 16, paddingBottom: 32, gap: 12 }}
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
                                    disabled={isBusy}
                                    className="rounded-lg border border-red-200 bg-red-50 px-3 py-1.5"
                                  >
                                    <Text className="text-xs font-medium text-red-700">
                                      {isBusy
                                        ? "Cancelando..."
                                        : "Cancelar cita"}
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
              ) : (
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
              )}
            </ScrollView>
          </View>
        )}
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}