export type ChatRole = "user" | "assistant";

export interface ChatMessage {
  id: string;
  role: ChatRole;
  text: string;
  isGreeting?: boolean;
}

const DEFAULT_API_URL = "https://cita-ai-platform.vercel.app";
const DEFAULT_BUSINESS_ID = "c2765808-2911-4615-a6d9-85e8db1401d8";
const REQUEST_TIMEOUT_MS = 45000;

export function getApiBaseUrl(): string {
  const raw = process.env.EXPO_PUBLIC_API_URL?.trim() || DEFAULT_API_URL;
  return raw.replace(/\/+$/, "");
}

export function getBusinessId(): string {
  return process.env.EXPO_PUBLIC_BUSINESS_ID?.trim() || DEFAULT_BUSINESS_ID;
}

function parseStreamResponse(rawText: string): string {
  const trimmed = rawText.trim();
  if (!trimmed) return "";

  if (trimmed.startsWith("{")) {
    try {
      const parsed = JSON.parse(trimmed) as {
        error?: string;
        text?: string;
        message?: string;
      };
      if (typeof parsed.error === "string" && parsed.error.trim()) {
        throw new Error(parsed.error.trim());
      }
      if (typeof parsed.text === "string") return parsed.text.trim();
      if (typeof parsed.message === "string") return parsed.message.trim();
    } catch (err) {
      if (err instanceof Error && !err.message.includes("JSON")) {
        throw err;
      }
    }
  }

  const lines = rawText.split(/\r?\n/);
  let output = "";
  let streamError = "";

  for (const line of lines) {
    const cleanLine = line.trim();
    if (!cleanLine) continue;

    if (cleanLine.startsWith("data:")) {
      const payload = cleanLine.slice(5).trim();
      if (!payload || payload === "[DONE]") continue;

      try {
        const event = JSON.parse(payload) as {
          type?: string;
          delta?: unknown;
          textDelta?: unknown;
          errorText?: unknown;
          message?: unknown;
        };

        if (event.type === "text-start") {
          if (output.length > 0 && !/\s$/.test(output)) {
            output += "\n\n";
          }
        } else if (event.type === "text-delta") {
          if (typeof event.delta === "string") {
            output += event.delta;
          } else if (typeof event.textDelta === "string") {
            output += event.textDelta;
          }
        } else if (event.type === "error") {
          if (typeof event.errorText === "string") {
            streamError = event.errorText;
          } else if (typeof event.message === "string") {
            streamError = event.message;
          }
        }
      } catch {
        // Ignore malformed SSE lines
      }
      continue;
    }

    if (cleanLine.startsWith("0:")) {
      try {
        const chunk = JSON.parse(cleanLine.slice(2)) as unknown;
        if (typeof chunk === "string") {
          output += chunk;
        }
      } catch {
        // Ignore malformed data-stream chunk
      }
    }
  }

  if (!output.trim() && streamError) {
    throw new Error(streamError);
  }

  return output.trim();
}

export async function sendChatMessage(history: ChatMessage[]): Promise<string> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);

  const payloadMessages = history
    .filter((msg) => !msg.isGreeting && msg.text.trim().length > 0)
    .map((msg) => ({
      id: msg.id,
      role: msg.role,
      parts: [{ type: "text" as const, text: msg.text }],
    }));

  try {
    const response = await fetch(`${getApiBaseUrl()}/api/chat`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Accept: "text/event-stream, application/json, text/plain",
      },
      body: JSON.stringify({
        businessId: getBusinessId(),
        messages: payloadMessages,
      }),
      signal: controller.signal,
    });

    const rawText = await response.text();

    if (!response.ok) {
      let serverMessage = `Error del servidor (${response.status}).`;
      try {
        const errJson = JSON.parse(rawText) as { error?: string };
        if (typeof errJson.error === "string" && errJson.error.trim()) {
          serverMessage = errJson.error.trim();
        }
      } catch {
        // Keep default HTTP error message
      }
      throw new Error(serverMessage);
    }

    const reply = parseStreamResponse(rawText);
    if (!reply) {
      throw new Error("No se recibi\u00f3 respuesta del asistente.");
    }

    return reply;
  } catch (error) {
    if (error instanceof Error && error.name === "AbortError") {
      throw new Error("La respuesta tard\u00f3 demasiado. Int\u00e9ntalo de nuevo.");
    }
    if (error instanceof Error) {
      throw error;
    }
    throw new Error("Error de conexi\u00f3n con el servidor.");
  } finally {
    clearTimeout(timer);
  }
}