"use client";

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

type PublicChatProps = {
  businessId: string;
  businessName: string;
};

function getMessageText(message: ChatMessage): string {
  return message.parts
    .filter((part) => part.type === "text")
    .map((part) => part.text)
    .join("");
}

export default function PublicChat({
  businessId,
  businessName,
}: PublicChatProps) {
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [input, setInput] = useState("");
  const [isLoading, setIsLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const bottomRef = useRef<HTMLDivElement | null>(null);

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
      <div
        style={{
          width: "100%",
          maxWidth: "760px",
          backgroundColor: "#ffffff",
          border: "1px solid #e2e8f0",
          borderRadius: "14px",
          boxShadow: "0 1px 3px rgba(15, 23, 42, 0.06)",
          display: "flex",
          flexDirection: "column",
          height: "88vh",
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
              Asistente de reservas IA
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
                  {content || (isLoading ? "Consultando agenda..." : "")}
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
    </main>
  );
}