"use client";

import type { Weekday } from "@cita/shared";
import Link from "next/link";
import { useEffect, useRef, useState, type FormEvent } from "react";

type TextPart = {
  type: "text";
  text: string;
};

type ChatMessage = {
  id: string;
  role: "user" | "assistant";
  parts: TextPart[];
};

export type PublicServiceItem = {
  id: string;
  name: string;
  durationMinutes: number;
  priceEur: number;
  description: string | null;
};

export type PublicDaySchedule =
  | { closed: true }
  | { closed: false; open: string; close: string };

export type PublicWeekSchedule = Record<Weekday, PublicDaySchedule>;

type PublicChatProps = {
  businessId: string;
  businessName: string;
  timeZone: string;
  workingHours: PublicWeekSchedule;
  services: PublicServiceItem[];
};

const WEEKDAY_LABELS: ReadonlyArray<{ key: Weekday; label: string }> = [
  { key: "monday", label: "Lunes" },
  { key: "tuesday", label: "Martes" },
  { key: "wednesday", label: "Miércoles" },
  { key: "thursday", label: "Jueves" },
  { key: "friday", label: "Viernes" },
  { key: "saturday", label: "Sábado" },
  { key: "sunday", label: "Domingo" },
];

function formatPriceEur(value: number): string {
  return `${Number(value).toFixed(2).replace(".", ",")} €`;
}

function getMessageText(message: ChatMessage): string {
  return message.parts
    .filter((part) => part.type === "text")
    .map((part) => part.text)
    .join("");
}

export default function PublicChat({
  businessId,
  businessName,
  timeZone,
  workingHours,
  services,
}: PublicChatProps) {
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [input, setInput] = useState("");
  const [isLoading, setIsLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const bottomRef = useRef<HTMLDivElement | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages, isLoading]);

  async function sendMessage(textToSend: string) {
    const trimmedText = textToSend.trim();
    if (!trimmedText || isLoading) return;

    setErrorMsg(null);
    const userMessage: ChatMessage = {
      id: `user-${Date.now()}`,
      role: "user",
      parts: [{ type: "text", text: trimmedText }],
    };

    const nextMessages = [...messages, userMessage];
    const assistantId = `assistant-${Date.now() + 1}`;

    setMessages([
      ...nextMessages,
      { id: assistantId, role: "assistant", parts: [{ type: "text", text: "" }] },
    ]);
    setInput("");
    setIsLoading(true);

    try {
      const response = await fetch("/api/chat", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          businessId,
          messages: nextMessages,
        }),
      });

      if (!response.ok) {
        const errData = (await response.json().catch(() => null)) as {
          error?: string;
        } | null;
        throw new Error(
          errData?.error || `Error del servidor (${response.status})`,
        );
      }

      if (!response.body) {
        throw new Error("El servidor no devolvió flujo de respuesta.");
      }

      const reader = response.body.getReader();
      const decoder = new TextDecoder();
      let buffer = "";
      let accumulatedText = "";

      while (true) {
        const { done, value } = await reader.read();
        if (done) break;

        buffer += decoder.decode(value, { stream: true });
        const events = buffer.split("\n\n");
        buffer = events.pop() ?? "";

        for (const event of events) {
          for (const line of event.split("\n")) {
            if (!line.startsWith("data: ")) continue;
            const raw = line.slice(6).trim();
            if (!raw || raw === "[DONE]") continue;

            try {
              const parsed = JSON.parse(raw) as {
                type?: string;
                delta?: string;
                errorText?: string;
              };

              if (
                parsed.type === "text-delta" &&
                typeof parsed.delta === "string"
              ) {
                accumulatedText += parsed.delta;
                setMessages((prev) =>
                  prev.map((msg) =>
                    msg.id === assistantId
                      ? {
                          ...msg,
                          parts: [{ type: "text", text: accumulatedText }],
                        }
                      : msg,
                  ),
                );
              } else if (parsed.type === "error" && parsed.errorText) {
                throw new Error(parsed.errorText);
              }
            } catch (parseErr) {
              if (parseErr instanceof Error && parseErr.message !== raw) {
                throw parseErr;
              }
            }
          }
        }
      }
    } catch (err) {
      const message =
        err instanceof Error ? err.message : "Error inesperado al conectar.";
      setErrorMsg(message);
      setMessages((prev) =>
        prev.filter(
          (msg) => msg.id !== assistantId || getMessageText(msg) !== "",
        ),
      );
    } finally {
      setIsLoading(false);
    }
  }

  function handleSubmit(e: FormEvent) {
    e.preventDefault();
    void sendMessage(input);
  }

  function handleSelectService(serviceName: string) {
    setInput(`Quiero reservar una cita de ${serviceName}`);
    inputRef.current?.focus();
  }

  return (
    <main
      style={{
        minHeight: "100vh",
        padding: "20px",
        boxSizing: "border-box",
        display: "flex",
        justifyContent: "center",
        alignItems: "center",
      }}
    >
      <style>{`
        .public-layout {
          width: 100%;
          max-width: 1120px;
          display: grid;
          grid-template-columns: minmax(0, 1.35fr) minmax(280px, 0.85fr);
          gap: 18px;
          align-items: start;
        }
        .public-chat-card {
          height: 86vh;
          min-height: 520px;
        }
        .public-info-column {
          max-height: 86vh;
          overflow-y: auto;
        }
        @media (max-width: 900px) {
          .public-layout {
            grid-template-columns: 1fr;
          }
          .public-chat-card {
            height: 82vh;
            min-height: 460px;
          }
          .public-info-column {
            max-height: none;
            overflow-y: visible;
          }
        }
      `}</style>

      <div className="public-layout">
        <div
          className="public-chat-card"
          style={{
            backgroundColor: "#ffffff",
            border: "1px solid #e2e8f0",
            borderRadius: "14px",
            boxShadow: "0 1px 3px rgba(15, 23, 42, 0.06)",
            display: "flex",
            flexDirection: "column",
            overflow: "hidden",
          }}
        >
          <header
            style={{
              padding: "16px 18px",
              borderBottom: "1px solid #e2e8f0",
              backgroundColor: "#ffffff",
              display: "flex",
              alignItems: "center",
              justifyContent: "space-between",
              gap: "12px",
            }}
          >
            <div>
              <h1 style={{ margin: 0, fontSize: "18px", fontWeight: 700 }}>
                {businessName}
              </h1>
              <p style={{ margin: "2px 0 0", fontSize: "12px", color: "#64748b" }}>
                Asistente de reservas IA · Respuesta inmediata
              </p>
            </div>

            <button
              type="button"
              onClick={() => {
                setMessages([]);
                setErrorMsg(null);
              }}
              style={{
                fontSize: "12px",
                padding: "6px 10px",
                borderRadius: "8px",
                border: "1px solid #cbd5e1",
                backgroundColor: "#ffffff",
                cursor: "pointer",
                whiteSpace: "nowrap",
              }}
            >
              Limpiar chat
            </button>
          </header>

          <section
            style={{
              flex: 1,
              overflowY: "auto",
              padding: "16px",
              display: "flex",
              flexDirection: "column",
              gap: "12px",
            }}
          >
            {messages.length === 0 && (
              <div style={{ fontSize: "14px", color: "#475569" }}>
                <p style={{ marginTop: 0 }}>
                  ¿En qué podemos ayudarte hoy? Escribe tu consulta o elige una
                  opción:
                </p>
                <div style={{ display: "flex", flexWrap: "wrap", gap: "8px" }}>
                  {[
                    "¿Qué servicios ofrecéis y cuáles son los precios?",
                    "¿Dónde estáis ubicados y con qué mutuas trabajáis?",
                    "Quiero reservar una cita",
                    "Quiero cambiar o cancelar mi cita",
                  ].map((sample) => (
                    <button
                      key={sample}
                      type="button"
                      onClick={() => void sendMessage(sample)}
                      style={{
                        fontSize: "12px",
                        backgroundColor: "#f8fafc",
                        color: "#334155",
                        padding: "7px 12px",
                        borderRadius: "999px",
                        border: "1px solid #cbd5e1",
                        cursor: "pointer",
                        textAlign: "left",
                      }}
                    >
                      {sample}
                    </button>
                  ))}
                </div>
              </div>
            )}

            {messages.map((msg) => {
              const content = getMessageText(msg);
              const isUser = msg.role === "user";
              return (
                <div
                  key={msg.id}
                  style={{
                    display: "flex",
                    justifyContent: isUser ? "flex-end" : "flex-start",
                  }}
                >
                  <div
                    style={{
                      maxWidth: "82%",
                      borderRadius: "14px",
                      padding: "10px 14px",
                      fontSize: "14px",
                      lineHeight: 1.45,
                      whiteSpace: "pre-wrap",
                      backgroundColor: isUser ? "#2563eb" : "#f1f5f9",
                      color: isUser ? "#ffffff" : "#0f172a",
                      border: isUser ? "none" : "1px solid #e2e8f0",
                    }}
                  >
                    {content ? (isUser ? content : content.split(/(\*\*[^*\n]+\*\*)/g).map((part, idx) => (part.startsWith("**") && part.endsWith("**") && part.length > 4 ? <strong key={idx}>{part.slice(2, -2)}</strong> : part))) : (isLoading ? "Consultando agenda..." : "")}
                  </div>
                </div>
              );
            })}

            {errorMsg && (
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
                {errorMsg}
              </div>
            )}

            <div ref={bottomRef} />
          </section>

          <form
            onSubmit={handleSubmit}
            style={{
              padding: "12px 16px",
              borderTop: "1px solid #e2e8f0",
              display: "flex",
              gap: "8px",
              backgroundColor: "#ffffff",
            }}
          >
            <input
              ref={inputRef}
              type="text"
              value={input}
              onChange={(e) => setInput(e.target.value)}
              placeholder="Escribe tu mensaje aquí..."
              maxLength={2000}
              disabled={isLoading}
              style={{
                flex: 1,
                fontSize: "14px",
                padding: "9px 12px",
                border: "1px solid #cbd5e1",
                borderRadius: "8px",
                outline: "none",
              }}
            />
            <button
              type="submit"
              disabled={isLoading || !input.trim()}
              style={{
                padding: "9px 16px",
                fontSize: "14px",
                fontWeight: 600,
                borderRadius: "8px",
                border: "none",
                backgroundColor:
                  isLoading || !input.trim() ? "#93c5fd" : "#2563eb",
                color: "#ffffff",
                cursor: isLoading || !input.trim() ? "not-allowed" : "pointer",
              }}
            >
              Enviar
            </button>
          </form>

          <div
            style={{
              padding: "8px 14px",
              borderTop: "1px solid #f1f5f9",
              backgroundColor: "#f8fafc",
              display: "flex",
              flexWrap: "wrap",
              alignItems: "center",
              justifyContent: "center",
              gap: "4px",
              fontSize: "11px",
              color: "#64748b",
              textAlign: "center",
            }}
          >
            <span>Nombre y teléfono solo para gestionar tu cita.</span>
            <Link
              href="/privacidad"
              style={{
                color: "#334155",
                fontWeight: 600,
                textDecoration: "underline",
              }}
            >
              Privacidad (RGPD)
            </Link>
          </div>
        </div>

        <aside
          className="public-info-column"
          style={{
            display: "flex",
            flexDirection: "column",
            gap: "14px",
          }}
        >
          <section
            style={{
              backgroundColor: "#ffffff",
              border: "1px solid #e2e8f0",
              borderRadius: "14px",
              padding: "16px",
              boxShadow: "0 1px 3px rgba(15, 23, 42, 0.06)",
            }}
          >
            <h2
              style={{
                margin: "0 0 4px",
                fontSize: "15px",
                fontWeight: 700,
                color: "#0f172a",
              }}
            >
              Servicios disponibles
            </h2>
            <p style={{ margin: "0 0 12px", fontSize: "12px", color: "#64748b" }}>
              Pulsa un servicio para preparar la reserva en el chat.
            </p>

            {services.length === 0 ? (
              <p style={{ margin: 0, fontSize: "13px", color: "#64748b" }}>
                No hay servicios publicados actualmente.
              </p>
            ) : (
              <div style={{ display: "flex", flexDirection: "column", gap: "8px" }}>
                {services.map((svc) => (
                  <button
                    key={svc.id}
                    type="button"
                    onClick={() => handleSelectService(svc.name)}
                    style={{
                      width: "100%",
                      textAlign: "left",
                      padding: "10px 12px",
                      borderRadius: "10px",
                      border: "1px solid #e2e8f0",
                      backgroundColor: "#f8fafc",
                      cursor: "pointer",
                      display: "flex",
                      flexDirection: "column",
                      gap: "3px",
                    }}
                  >
                    <div
                      style={{
                        display: "flex",
                        justifyContent: "space-between",
                        alignItems: "baseline",
                        gap: "8px",
                      }}
                    >
                      <span
                        style={{
                          fontSize: "13px",
                          fontWeight: 600,
                          color: "#0f172a",
                        }}
                      >
                        {svc.name}
                      </span>
                      <span
                        style={{
                          fontSize: "13px",
                          fontWeight: 700,
                          color: "#2563eb",
                          whiteSpace: "nowrap",
                        }}
                      >
                        {formatPriceEur(svc.priceEur)}
                      </span>
                    </div>
                    <span style={{ fontSize: "11px", color: "#64748b" }}>
                      {svc.durationMinutes} min
                    </span>
                    {svc.description ? (
                      <span
                        style={{
                          fontSize: "12px",
                          color: "#475569",
                          lineHeight: 1.35,
                        }}
                      >
                        {svc.description}
                      </span>
                    ) : null}
                  </button>
                ))}
              </div>
            )}
          </section>

          <section
            style={{
              backgroundColor: "#ffffff",
              border: "1px solid #e2e8f0",
              borderRadius: "14px",
              padding: "16px",
              boxShadow: "0 1px 3px rgba(15, 23, 42, 0.06)",
            }}
          >
            <h2
              style={{
                margin: "0 0 4px",
                fontSize: "15px",
                fontWeight: 700,
                color: "#0f172a",
              }}
            >
              Horario habitual
            </h2>
            <p style={{ margin: "0 0 10px", fontSize: "11px", color: "#64748b" }}>
              Zona horaria: {timeZone}
            </p>

            <div style={{ display: "flex", flexDirection: "column", gap: "6px" }}>
              {WEEKDAY_LABELS.map(({ key, label }) => {
                const day = workingHours[key];
                return (
                  <div
                    key={key}
                    style={{
                      display: "flex",
                      justifyContent: "space-between",
                      alignItems: "center",
                      fontSize: "13px",
                      paddingBottom: "5px",
                      borderBottom: "1px solid #f1f5f9",
                    }}
                  >
                    <span style={{ color: "#334155", fontWeight: 500 }}>
                      {label}
                    </span>
                    <span
                      style={{
                        color: day.closed ? "#94a3b8" : "#0f172a",
                        fontVariantNumeric: "tabular-nums",
                        fontWeight: day.closed ? 400 : 600,
                      }}
                    >
                      {day.closed ? "Cerrado" : `${day.open} – ${day.close}`}
                    </span>
                  </div>
                );
              })}
            </div>

            <p
              style={{
                margin: "12px 0 0",
                fontSize: "11px",
                color: "#64748b",
                lineHeight: 1.4,
              }}
            >
              Festivos y pausas puntuales se aplican automáticamente en los
              huecos ofrecidos por el chat. El email al reservar es opcional.
            </p>
          </section>
        </aside>
      </div>
    </main>
  );
}