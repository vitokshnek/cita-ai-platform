import "server-only";
import { createHash, createHmac, randomUUID, timingSafeEqual } from "node:crypto";
import type { Database } from "@cita/shared";
import type { SupabaseClient } from "@supabase/supabase-js";
import QRCode from "qrcode";

export const VERIFICATION_PENDING_TTL_MS = 5 * 60 * 1000;
export const VERIFICATION_TRUST_TTL_MS = 30 * 60 * 1000;
const REUSE_PENDING_MIN_REMAINING_MS = 60 * 1000;
const TEST_PLACEHOLDER_DISPLAY_NUMBER = "+34 910 000 000";
const TEST_PLACEHOLDER_DIAL_NUMBER = "+34910000000";

export type VerificationNumberConfig =
  | {
      ok: true;
      displayNumber: string;
      dialNumber: string;
      isTestNumber: boolean;
    }
  | {
      ok: false;
      error: string;
    };

export type ActivePhoneVerificationResult =
  | {
      verified: true;
      verificationId: string;
      verifiedUntil: string;
      phoneNormalized: string;
    }
  | {
      verified: false;
    };

export type StartPhoneVerificationResult =
  | {
      ok: true;
      status: "already_verified";
      verificationId: string;
      verifiedUntil: string;
      phoneNormalized: string;
    }
  | {
      ok: true;
      status: "pending";
      verificationId: string;
      expiresAt: string;
      phoneNormalized: string;
      displayNumber: string;
      dialNumber: string;
      telUri: string;
      qrDataUrl: string;
      isTestNumber: boolean;
    }
  | {
      ok: false;
      code: "not_configured" | "db_error";
      message: string;
    };

export function isPhoneVerificationRequired(): boolean {
  return process.env.REQUIRE_PHONE_VERIFICATION?.trim().toLowerCase() !== "false";
}

export function isCallSimulatorEnabled(): boolean {
  return process.env.VERIFY_CALL_SIMULATOR_ENABLED?.trim().toLowerCase() === "true";
}

export function getVerificationCallNumber(): VerificationNumberConfig {
  const raw = process.env.VERIFY_CALL_NUMBER?.trim() ?? "";
  if (raw) {
    const digits = raw.replace(/\D/g, "");
    if (digits.length < 9 || digits.length > 15) {
      return {
        ok: false,
        error: "VERIFY_CALL_NUMBER no tiene un formato v\u00e1lido.",
      };
    }
    const dialNumber = raw.startsWith("+") ? `+${digits}` : `+${digits}`;
    return {
      ok: true,
      displayNumber: raw,
      dialNumber,
      isTestNumber: false,
    };
  }

  if (isCallSimulatorEnabled()) {
    return {
      ok: true,
      displayNumber: TEST_PLACEHOLDER_DISPLAY_NUMBER,
      dialNumber: TEST_PLACEHOLDER_DIAL_NUMBER,
      isTestNumber: true,
    };
  }

  return {
    ok: false,
    error: "La verificaci\u00f3n por llamada no est\u00e1 configurada en el servidor.",
  };
}

export function normalizeSessionId(raw: string | null | undefined): string | null {
  if (typeof raw !== "string") return null;
  const trimmed = raw.trim();
  if (trimmed.length < 16 || trimmed.length > 128) return null;
  if (!/^[A-Za-z0-9_-]+$/.test(trimmed)) return null;
  return trimmed;
}

export function extractPhoneDigits(raw: string): string {
  const trimmed = raw.trim();
  const hasPlus = trimmed.startsWith("+");
  let digits = trimmed.replace(/\D/g, "");
  if (!hasPlus && digits.startsWith("00")) {
    digits = digits.slice(2);
  }
  return digits;
}

export function toPhoneMatchKey(raw: string): string {
  const digits = extractPhoneDigits(raw);
  if (!digits) return "";
  if (digits.length === 9 && /^[6789]/.test(digits)) {
    return `34${digits}`;
  }
  return digits;
}

export function phoneKeysMatch(a: string, b: string): boolean {
  const ka = toPhoneMatchKey(a);
  const kb = toPhoneMatchKey(b);
  return Boolean(ka && kb && ka === kb);
}

export function normalizeAndValidatePhone(
  raw: string | null | undefined,
): string | null {
  if (typeof raw !== "string") return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;

  if (/[a-zA-Z]/.test(trimmed)) return null;

  const hasLeadingPlus = trimmed.startsWith("+");
  let digits = trimmed.replace(/\D/g, "");

  const hasDoubleZeroPrefix = !hasLeadingPlus && digits.startsWith("00");
  if (hasDoubleZeroPrefix) {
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

  return hasLeadingPlus || hasDoubleZeroPrefix ? `+${digits}` : digits;
}

export async function generateTelQrDataUrl(dialNumber: string): Promise<string> {
  const svg = await QRCode.toString(`tel:${dialNumber}`, {
    type: "svg",
    errorCorrectionLevel: "M",
    margin: 2,
    width: 176,
  });
  return `data:image/svg+xml;base64,${Buffer.from(svg, "utf8").toString("base64")}`;
}

export async function hasActivePhoneVerification(
  supabase: SupabaseClient<Database>,
  input: {
    businessId: string;
    sessionId: string;
    phone: string;
  },
): Promise<ActivePhoneVerificationResult> {
  const matchKey = toPhoneMatchKey(input.phone);
  if (!matchKey) return { verified: false };

  const nowIso = new Date().toISOString();
  const { data, error } = await supabase
    .from("booking_verifications")
    .select("id, verified_until, phone_normalized")
    .eq("business_id", input.businessId)
    .eq("session_id", input.sessionId)
    .eq("phone_match_key", matchKey)
    .eq("status", "verified")
    .gt("verified_until", nowIso)
    .order("verified_until", { ascending: false })
    .limit(1)
    .maybeSingle();

  if (error || !data || !data.verified_until) {
    if (error) {
      console.error("[phone-verification] hasActivePhoneVerification error:", error);
    }
    return { verified: false };
  }

  return {
    verified: true,
    verificationId: data.id,
    verifiedUntil: data.verified_until,
    phoneNormalized: data.phone_normalized,
  };
}

export async function createOrReusePendingVerification(
  supabase: SupabaseClient<Database>,
  input: {
    businessId: string;
    sessionId: string;
    phoneNormalized: string;
    ipHash: string;
  },
): Promise<StartPhoneVerificationResult> {
  const active = await hasActivePhoneVerification(supabase, {
    businessId: input.businessId,
    sessionId: input.sessionId,
    phone: input.phoneNormalized,
  });

  if (active.verified) {
    return {
      ok: true,
      status: "already_verified",
      verificationId: active.verificationId,
      verifiedUntil: active.verifiedUntil,
      phoneNormalized: active.phoneNormalized,
    };
  }

  const numberConfig = getVerificationCallNumber();
  if (!numberConfig.ok) {
    return {
      ok: false,
      code: "not_configured",
      message: numberConfig.error,
    };
  }

  const matchKey = toPhoneMatchKey(input.phoneNormalized);
  const nowMs = Date.now();
  const reuseCutoffIso = new Date(nowMs + REUSE_PENDING_MIN_REMAINING_MS).toISOString();

  const { data: existingPending } = await supabase
    .from("booking_verifications")
    .select("id, expires_at")
    .eq("business_id", input.businessId)
    .eq("session_id", input.sessionId)
    .eq("phone_match_key", matchKey)
    .eq("status", "pending")
    .gt("expires_at", reuseCutoffIso)
    .order("created_at", { ascending: false })
    .limit(1)
    .maybeSingle();

  const qrDataUrl = await generateTelQrDataUrl(numberConfig.dialNumber);

  if (existingPending) {
    return {
      ok: true,
      status: "pending",
      verificationId: existingPending.id,
      expiresAt: existingPending.expires_at,
      phoneNormalized: input.phoneNormalized,
      displayNumber: numberConfig.displayNumber,
      dialNumber: numberConfig.dialNumber,
      telUri: `tel:${numberConfig.dialNumber}`,
      qrDataUrl,
      isTestNumber: numberConfig.isTestNumber,
    };
  }

  await supabase
    .from("booking_verifications")
    .update({ status: "expired" })
    .eq("business_id", input.businessId)
    .eq("session_id", input.sessionId)
    .eq("phone_match_key", matchKey)
    .eq("status", "pending");

  const expiresAt = new Date(nowMs + VERIFICATION_PENDING_TTL_MS).toISOString();
  const { data: inserted, error: insertError } = await supabase
    .from("booking_verifications")
    .insert({
      business_id: input.businessId,
      session_id: input.sessionId,
      channel: "call",
      phone_normalized: input.phoneNormalized,
      phone_match_key: matchKey,
      ip_hash: input.ipHash,
      status: "pending",
      expires_at: expiresAt,
    })
    .select("id, expires_at")
    .single();

  if (insertError || !inserted) {
    console.error("[phone-verification] insert error:", insertError);
    return {
      ok: false,
      code: "db_error",
      message: "No he podido iniciar la verificaci\u00f3n telef\u00f3nica.",
    };
  }

  return {
    ok: true,
    status: "pending",
    verificationId: inserted.id,
    expiresAt: inserted.expires_at,
    phoneNormalized: input.phoneNormalized,
    displayNumber: numberConfig.displayNumber,
    dialNumber: numberConfig.dialNumber,
    telUri: `tel:${numberConfig.dialNumber}`,
    qrDataUrl,
    isTestNumber: numberConfig.isTestNumber,
  };
}

export async function markPhoneVerifiedByWebhook(
  supabase: SupabaseClient<Database>,
  input: {
    callerPhone: string;
    callSid: string | null;
  },
): Promise<
  | { matched: true; verificationId: string; verifiedUntil: string }
  | { matched: false; reason: "invalid_caller" | "no_pending" | "db_error" }
> {
  const cleaned = input.callerPhone.trim().toLowerCase();
  if (
    !cleaned ||
    cleaned === "anonymous" ||
    cleaned === "restricted" ||
    cleaned === "private" ||
    cleaned === "unknown"
  ) {
    return { matched: false, reason: "invalid_caller" };
  }

  const matchKey = toPhoneMatchKey(input.callerPhone);
  if (!matchKey || matchKey.length < 9 || matchKey.length > 15) {
    return { matched: false, reason: "invalid_caller" };
  }

  const nowMs = Date.now();
  const nowIso = new Date(nowMs).toISOString();

  const { data: pending, error: findError } = await supabase
    .from("booking_verifications")
    .select("id")
    .eq("phone_match_key", matchKey)
    .eq("status", "pending")
    .gt("expires_at", nowIso)
    .order("created_at", { ascending: false })
    .limit(1)
    .maybeSingle();

  if (findError) {
    console.error("[phone-verification] webhook lookup error:", findError);
    return { matched: false, reason: "db_error" };
  }

  if (!pending) {
    return { matched: false, reason: "no_pending" };
  }

  const verifiedUntil = new Date(nowMs + VERIFICATION_TRUST_TTL_MS).toISOString();
  const { error: updateError } = await supabase
    .from("booking_verifications")
    .update({
      status: "verified",
      verified_at: nowIso,
      verified_until: verifiedUntil,
      provider_call_sid: input.callSid ?? `call:${randomUUID().slice(0, 8)}`,
    })
    .eq("id", pending.id)
    .eq("status", "pending");

  if (updateError) {
    console.error("[phone-verification] webhook update error:", updateError);
    return { matched: false, reason: "db_error" };
  }

  return {
    matched: true,
    verificationId: pending.id,
    verifiedUntil,
  };
}

export function verifyWebhookSecret(
  candidate: string | null | undefined,
  expected: string,
): boolean {
  if (!candidate || !expected) return false;
  const a = createHash("sha256").update(candidate.trim(), "utf8").digest();
  const b = createHash("sha256").update(expected.trim(), "utf8").digest();
  return timingSafeEqual(a, b);
}

export function verifyTwilioSignature(input: {
  authToken: string;
  signature: string;
  url: string;
  params: Record<string, string>;
}): boolean {
  const sortedKeys = Object.keys(input.params).sort();
  let payload = input.url;
  for (const key of sortedKeys) {
    payload += key + (input.params[key] ?? "");
  }

  const expected = createHmac("sha1", input.authToken)
    .update(payload, "utf8")
    .digest("base64");

  const actualBuf = Buffer.from(input.signature.trim(), "utf8");
  const expectedBuf = Buffer.from(expected, "utf8");
  if (actualBuf.length !== expectedBuf.length) return false;
  return timingSafeEqual(actualBuf, expectedBuf);
}