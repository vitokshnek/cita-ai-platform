"use client";

import Link from "next/link";
import { useCallback, useEffect, useState, type FormEvent } from "react";

type AppointmentItem = {
  id: string;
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

const UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export default function AdminPage() {
  const [authState, setAuthState] = useState<AuthState>("checking");
  const [password, setPassword] = useState("");
  const [authLoading, setAuthLoading] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);

  const [businessId, setBusinessId] = useState(DEFAULT_BUSINESS_ID);
  const [showConfig, setShowConfig] = useState(false);
  const [businessName, setBusinessName] = useState("Clínica Dental");

  const [appointments, setAppointments] = useState<AppointmentItem[]>([]);
  const [agendaLoading, setAgendaLoading] = useState(false);
  const [agendaError, setAgendaError] = useState<string | null>(null);
  const [showCancelled, setShowCancelled] = useState(false);
  const [cancellingId, setCancellingId] = useState<string | null>(null);
  const [anonymizingId, setAnonymizingId] = useState<string | null>(null);

  const [chunks, setChunks] = useState<KnowledgeChunk[]>([]);
  const [knowledgeLoading, setKnowledgeLoading] = useState(false);
  const [knowledgeError, setKnowledgeError] = useState<string | null>(null);
  const [newChunkText, setNewChunkText] = useState("");
  const [savingChunk, setSavingChunk] = useState(false);
  const [deletingChunkId, setDeletingChunkId] = useState<string | null>(null);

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
    setAppointments([]);
    setChunks([]);
    setAuthState("unauthenticated");
    setAuthError("Sesión caducada. Inicia sesión de nuevo.");
  }, []);

  const loadAppointments = useCallback(
    async (idToLoad: string) => {
      const trimmed = idToLoad.trim();
      if (!UUID_REGEX.test(trimmed)) return;

      setAgendaLoading(true);
      setAgendaError(null);
      try {
        const res = await fetch(
          `/api/appointments?businessId=${encodeURIComponent(trimmed)}`,
          { cache: "no-store" },
        );

        if (res.status === 401) {
          handleUnauthorized();
          return;
        }

        const data = (await res.json().catch(() => null)) as {
          ok?: boolean;
          businessName?: string;
          appointments?: AppointmentItem[];
          error?: string;
        } | null;

        if (!res.ok || !data?.ok) {
          throw new Error(
            data?.error || `Error al cargar agenda (${res.status})`,
          );
        }

        if (data.businessName) setBusinessName(data.businessName);
        setAppointments(data.appointments ?? []);
      } catch (err) {
        setAgendaError(
          err instanceof Error ? err.message : "No se pudo cargar la agenda.",
        );
      } finally {
        setAgendaLoading(false);
      }
    },
    [handleUnauthorized],
  );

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
    if (authState !== "authenticated") return;
    void loadAppointments(businessId);
    void loadKnowledge(businessId);
  }, [authState, businessId, loadAppointments, loadKnowledge]);

  function handleBusinessIdChange(value: string) {
    setBusinessId(value);
    window.localStorage.setItem("cita_business_id", value.trim());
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
      setChunks([]);
      setPassword("");
      setAuthError(null);
      setAuthState("unauthenticated");
      setAuthLoading(false);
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
      `¿Anonimizar los datos personales de "${appt.customerName}"? Esta acción elimina nombre, teléfono y notas de forma irreversible (y cancela la cita si sigue confirmada y es futura).`,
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

  async function handleDeleteKnowledge(chunkId: string) {
    const trimmedBusinessId = businessId.trim();
    if (!UUID_REGEX.test(trimmedBusinessId) || deletingChunkId) return;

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
            href="/"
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
          minHeight: "100vh",
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
          padding: "20px",
          boxSizing: "border-box",
        }}
      >
        <div
          style={{
            width: "100%",
            maxWidth: "400px",
            backgroundColor: "#ffffff",
            border: "1px solid #e2e8f0",
            borderRadius: "14px",
            padding: "24px",
            boxShadow: "0 1px 3px rgba(15, 23, 42, 0.06)",
          }}
        >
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
              href="/"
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

  const confirmedCount = appointments.filter(
    (a) => a.status === "confirmed",
  ).length;
  const visibleAppointments = showCancelled
    ? appointments
    : appointments.filter((a) => a.status === "confirmed");

  return (
    <main style={{ minHeight: "100vh", padding: "20px", boxSizing: "border-box" }}>
      <style>{`
        .admin-shell {
          max-width: 1240px;
          margin: 0 auto;
          display: flex;
          flex-direction: column;
          gap: 16px;
        }
        .admin-grid {
          display: grid;
          grid-template-columns: 1.15fr 1fr;
          gap: 20px;
          align-items: start;
        }
        @media (max-width: 900px) {
          .admin-grid {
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
                Gestión privada de agenda y base de conocimiento IA
              </p>
            </div>

            <div style={{ display: "flex", gap: "8px", alignItems: "center" }}>
              <Link
                href="/"
                style={{
                  fontSize: "12px",
                  padding: "6px 10px",
                  borderRadius: "8px",
                  border: "1px solid #cbd5e1",
                  backgroundColor: "#ffffff",
                  color: "#0f172a",
                  textDecoration: "none",
                }}
              >
                Abrir chat público
              </Link>
              <button
                type="button"
                onClick={() => setShowConfig((prev) => !prev)}
                style={{
                  fontSize: "12px",
                  padding: "6px 10px",
                  borderRadius: "8px",
                  border: "1px solid #cbd5e1",
                  backgroundColor: showConfig ? "#e2e8f0" : "#ffffff",
                  cursor: "pointer",
                }}
              >
                {showConfig ? "Ocultar ID" : "Configuración"}
              </button>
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

          {showConfig && (
            <div style={{ marginTop: "12px" }}>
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
          )}
        </header>

        <div className="admin-grid">
          <section
            style={{
              backgroundColor: "#ffffff",
              border: "1px solid #e2e8f0",
              borderRadius: "14px",
              boxShadow: "0 1px 3px rgba(15, 23, 42, 0.06)",
              display: "flex",
              flexDirection: "column",
              height: "78vh",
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
                  Agenda ({confirmedCount})
                </h2>
                <p style={{ margin: "2px 0 0", fontSize: "12px", color: "#64748b" }}>
                  Citas confirmadas y canceladas
                </p>
              </div>
              <div style={{ display: "flex", gap: "6px" }}>
                <button
                  type="button"
                  onClick={() => setShowCancelled((prev) => !prev)}
                  style={{
                    fontSize: "12px",
                    padding: "6px 10px",
                    borderRadius: "8px",
                    border: "1px solid #cbd5e1",
                    backgroundColor: showCancelled ? "#e2e8f0" : "#ffffff",
                    cursor: "pointer",
                  }}
                >
                  {showCancelled ? "Solo activas" : "Ver canceladas"}
                </button>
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
                  No hay citas en esta vista.
                </p>
              )}

              {visibleAppointments.map((appt) => {
                const isConfirmed = appt.status === "confirmed";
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
                      alignItems: "center",
                      gap: "10px",
                    }}
                  >
                    <div>
                      <div
                        style={{
                          display: "flex",
                          alignItems: "center",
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
                      <div style={{ fontSize: "13px", color: "#1e293b" }}>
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
                    </div>

                    <div
                      style={{
                        display: "flex",
                        gap: "6px",
                        flexWrap: "wrap",
                        justifyContent: "flex-end",
                      }}
                    >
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

          <section
            style={{
              backgroundColor: "#ffffff",
              border: "1px solid #e2e8f0",
              borderRadius: "14px",
              boxShadow: "0 1px 3px rgba(15, 23, 42, 0.06)",
              display: "flex",
              flexDirection: "column",
              height: "78vh",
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
                onClick={() => void loadKnowledge(businessId)}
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

              {chunks.map((chunk) => (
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
                      fontSize: "13px",
                      lineHeight: 1.45,
                      color: "#1e293b",
                      whiteSpace: "pre-wrap",
                    }}
                  >
                    {chunk.content}
                  </p>
                  <button
                    type="button"
                    onClick={() => void handleDeleteKnowledge(chunk.id)}
                    disabled={deletingChunkId === chunk.id}
                    style={{
                      fontSize: "12px",
                      padding: "5px 9px",
                      borderRadius: "8px",
                      border: "1px solid #fecaca",
                      backgroundColor: "#fef2f2",
                      color: "#b91c1c",
                      cursor:
                        deletingChunkId === chunk.id ? "wait" : "pointer",
                      whiteSpace: "nowrap",
                    }}
                  >
                    {deletingChunkId === chunk.id ? "..." : "Borrar"}
                  </button>
                </div>
              ))}
            </div>
          </section>
        </div>
      </div>
    </main>
  );
}