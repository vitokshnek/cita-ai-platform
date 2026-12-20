import "server-only";
import type { Database } from "@cita/shared";
import type { SupabaseClient } from "@supabase/supabase-js";

const EXPO_PUSH_API_URL = "https://exp.host/--/api/v2/push/send";
const PUSH_TIMEOUT_MS = 4500;
const EXPO_TOKEN_REGEX = /^(ExponentPushToken|ExpoPushToken)\[[^\]]+\]$/;

interface AdminPushPayload {
  businessId: string;
  title: string;
  body: string;
  data?: Record<string, unknown>;
}

interface ExpoPushTicket {
  status?: string;
  details?: {
    error?: string;
  };
}

export async function sendAdminPushNotification(
  supabase: SupabaseClient<Database>,
  payload: AdminPushPayload,
): Promise<void> {
  try {
    const { data: rows, error } = await supabase
      .from("admin_push_tokens")
      .select("expo_push_token")
      .eq("business_id", payload.businessId);

    if (error) {
      console.error("[push] Failed to load admin push tokens:", error);
      return;
    }

    const tokens = Array.from(
      new Set(
        (rows ?? [])
          .map((row) => row.expo_push_token.trim())
          .filter((token) => EXPO_TOKEN_REGEX.test(token)),
      ),
    );

    if (tokens.length === 0) return;

    const messages = tokens.map((to) => ({
      to,
      sound: "default",
      title: payload.title,
      body: payload.body,
      channelId: "appointments",
      priority: "high",
      data: payload.data ?? {},
    }));

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), PUSH_TIMEOUT_MS);

    try {
      const headers: Record<string, string> = {
        Accept: "application/json",
        "Accept-Encoding": "gzip, deflate",
        "Content-Type": "application/json",
      };

      const accessToken = process.env.EXPO_ACCESS_TOKEN?.trim();
      if (accessToken) {
        headers.Authorization = "Bearer " + accessToken;
      }

      const response = await fetch(EXPO_PUSH_API_URL, {
        method: "POST",
        headers,
        body: JSON.stringify(messages),
        signal: controller.signal,
      });

      if (!response.ok) {
        const text = await response.text().catch(() => "");
        console.error("[push] Expo Push API HTTP error:", response.status, text);
        return;
      }

      const json = (await response.json().catch(() => null)) as {
        data?: ExpoPushTicket[];
      } | null;

      const tickets = Array.isArray(json?.data) ? json.data : [];
      const invalidTokens: string[] = [];

      tickets.forEach((ticket, index) => {
        if (
          ticket?.status === "error" &&
          ticket?.details?.error === "DeviceNotRegistered"
        ) {
          const token = tokens[index];
          if (token) invalidTokens.push(token);
        }
      });

      if (invalidTokens.length > 0) {
        const { error: cleanupError } = await supabase
          .from("admin_push_tokens")
          .delete()
          .eq("business_id", payload.businessId)
          .in("expo_push_token", invalidTokens);

        if (cleanupError) {
          console.error("[push] Failed to delete stale tokens:", cleanupError);
        }
      }
    } finally {
      clearTimeout(timer);
    }
  } catch (error) {
    console.error("[push] Unexpected push notification error:", error);
  }
}
