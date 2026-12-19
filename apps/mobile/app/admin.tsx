import { useRouter } from "expo-router";
import { StatusBar } from "expo-status-bar";
import { useCallback, useEffect, useMemo, useState } from "react";
import {
  ActivityIndicator,
  Alert,
  KeyboardAvoidingView,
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
  type AdminAppointment,
  type KnowledgeChunk,
} from "../lib/adminApi";

type AdminTab = "agenda" | "knowledge";
type AgendaFilter = "all" | "confirmed";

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

export default function AdminScreen() {
  const router = useRouter();

  const [authenticated, setAuthenticated] = useState(hasAdminToken());
  const [password, setPassword] = useState("");
  const [loginLoading, setLoginLoading] = useState(false);

  const [activeTab, setActiveTab] = useState<AdminTab>("agenda");
  const [agendaFilter, setAgendaFilter] = useState<AgendaFilter>("all");

  const [businessName, setBusinessName] = useState("Clínica Dental Velázquez");
  const [appointments, setAppointments] = useState<AdminAppointment[]>([]);
  const [chunks, setChunks] = useState<KnowledgeChunk[]>([]);

  const [loadingData, setLoadingData] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);

  const [newChunkText, setNewChunkText] = useState("");
  const [savingChunk, setSavingChunk] = useState(false);

  const [errorText, setErrorText] = useState<string | null>(null);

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
    setErrorText(null);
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

  const confirmedCount = useMemo(
    () => appointments.filter((item) => item.status === "confirmed").length,
    [appointments],
  );

  const visibleAppointments = useMemo(() => {
    if (agendaFilter === "confirmed") {
      return appointments.filter((item) => item.status === "confirmed");
    }
    return appointments;
  }, [appointments, agendaFilter]);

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

        {!authenticated ? (
          <View className="flex-1 justify-center px-5">
            <View className="rounded-2xl border border-slate-200 bg-white p-5 gap-4">
              <View>
                <Text className="text-lg font-semibold text-slate-900">
                  Acceso administrador
                </Text>
                <Text className="mt-1 text-xs text-slate-500">
                  Introduce la contraseña de administración para gestionar citas
                  y Conocimiento IA.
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
                  {`Agenda (${confirmedCount})`}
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
                  <View className="flex-row items-center justify-between">
                    <View className="flex-row gap-2">
                      <Pressable
                        onPress={() => setAgendaFilter("all")}
                        className={
                          agendaFilter === "all"
                            ? "rounded-full bg-slate-900 px-3 py-1.5"
                            : "rounded-full border border-slate-300 bg-white px-3 py-1.5"
                        }
                      >
                        <Text
                          className={
                            agendaFilter === "all"
                              ? "text-xs font-medium text-white"
                              : "text-xs font-medium text-slate-700"
                          }
                        >
                          {`Todas (${appointments.length})`}
                        </Text>
                      </Pressable>

                      <Pressable
                        onPress={() => setAgendaFilter("confirmed")}
                        className={
                          agendaFilter === "confirmed"
                            ? "rounded-full bg-slate-900 px-3 py-1.5"
                            : "rounded-full border border-slate-300 bg-white px-3 py-1.5"
                        }
                      >
                        <Text
                          className={
                            agendaFilter === "confirmed"
                              ? "text-xs font-medium text-white"
                              : "text-xs font-medium text-slate-700"
                          }
                        >
                          {`Activas (${confirmedCount})`}
                        </Text>
                      </Pressable>
                    </View>

                    <Pressable
                      onPress={() => void loadAdminData(true)}
                      className="rounded-lg border border-slate-200 bg-white px-3 py-1.5"
                    >
                      <Text className="text-xs font-medium text-slate-700">
                        Actualizar
                      </Text>
                    </Pressable>
                  </View>

                  {visibleAppointments.length === 0 ? (
                    <View className="rounded-2xl border border-slate-200 bg-white p-5 items-center">
                      <Text className="text-sm text-slate-500">
                        No hay citas en esta vista.
                      </Text>
                    </View>
                  ) : (
                    visibleAppointments.map((item) => {
                      const isConfirmed = item.status === "confirmed";
                      const isBusy = busyId === item.id;

                      return (
                        <View
                          key={item.id}
                          className="rounded-2xl border border-slate-200 bg-white p-4 gap-2"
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
                            {item.customerPhone ? ` · ${item.customerPhone}` : ""}
                          </Text>

                          {item.notes ? (
                            <Text className="text-xs text-slate-500">
                              {`Nota: ${item.notes}`}
                            </Text>
                          ) : null}

                          {isConfirmed ? (
                            <View className="pt-1">
                              <Pressable
                                onPress={() => confirmCancelAppointment(item)}
                                disabled={isBusy}
                                className="self-start rounded-lg border border-red-200 bg-red-50 px-3 py-1.5"
                              >
                                <Text className="text-xs font-medium text-red-700">
                                  {isBusy ? "Cancelando..." : "Cancelar cita"}
                                </Text>
                              </Pressable>
                            </View>
                          ) : null}
                        </View>
                      );
                    })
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