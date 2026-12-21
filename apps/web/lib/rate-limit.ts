import "server-only";
import { createHash } from "node:crypto";
import type { Database } from "@cita/shared";
import type { SupabaseClient } from "@supabase/supabase-js";

export type RateLimitResult = {
  allowed: boolean;
  currentCount: number;
  retryAfterSeconds: number;
  degraded: boolean;
};

export function getClientIpHash(request: Request): string {
  const vercelIp = request.headers.get("x-vercel-forwarded-for")?.split(",")[0]?.trim();
  const realIp = request.headers.get("x-real-ip")?.trim();
  const forwardedIp = request.headers.get("x-forwarded-for")?.split(",")[0]?.trim();
  const rawIp = (vercelIp || realIp || forwardedIp || "unknown").slice(0, 64);

  return createHash("sha256")
    .update(`cita-rl-v1:${rawIp}`, "utf8")
    .digest("hex")
    .slice(0, 24);
}

export async function consumeRateLimit(
  supabase: SupabaseClient<Database>,
  input: {
    key: string;
    limit: number;
    windowSeconds: number;
  },
): Promise<RateLimitResult> {
  try {
    const { data, error } = await supabase.rpc("consume_rate_limit", {
      p_key: input.key,
      p_limit: input.limit,
      p_window_seconds: input.windowSeconds,
    });

    const row = Array.isArray(data) ? data[0] : null;
    if (error || !row) {
      console.error("[rate-limit] consume_rate_limit fallback:", {
        key: input.key,
        error,
      });
      return {
        allowed: true,
        currentCount: 0,
        retryAfterSeconds: 0,
        degraded: true,
      };
    }

    const resetMs = new Date(row.reset_at).getTime();
    const retryAfterSeconds = Number.isNaN(resetMs)
      ? input.windowSeconds
      : Math.max(1, Math.ceil((resetMs - Date.now()) / 1000));

    return {
      allowed: Boolean(row.allowed),
      currentCount: Number(row.current_count ?? 0),
      retryAfterSeconds: row.allowed ? 0 : retryAfterSeconds,
      degraded: false,
    };
  } catch (err) {
    console.error("[rate-limit] consume_rate_limit exception:", err);
    return {
      allowed: true,
      currentCount: 0,
      retryAfterSeconds: 0,
      degraded: true,
    };
  }
}

export async function resetRateLimit(
  supabase: SupabaseClient<Database>,
  key: string,
): Promise<void> {
  try {
    await supabase.from("rate_limits").delete().eq("bucket_key", key);
  } catch (err) {
    console.error("[rate-limit] resetRateLimit exception:", err);
  }
}