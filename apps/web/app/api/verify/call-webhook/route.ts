import {
  markPhoneVerifiedByWebhook,
  verifyTwilioSignature,
  verifyWebhookSecret,
} from "@/lib/phone-verification";
import { createAdminClient } from "@/lib/supabase";

export const runtime = "nodejs";

function twimlRejectResponse(status = 200): Response {
  return new Response(
    '<?xml version="1.0" encoding="UTF-8"?><Response><Reject reason="busy"/></Response>',
    {
      status,
      headers: {
        "Content-Type": "text/xml; charset=utf-8",
        "Cache-Control": "no-store",
      },
    },
  );
}

function resolveWebhookPublicUrl(request: Request): string {
  const configured = process.env.VERIFY_WEBHOOK_PUBLIC_URL?.trim();
  if (configured) return configured;

  const parsed = new URL(request.url);
  const proto =
    request.headers.get("x-forwarded-proto")?.split(",")[0]?.trim() ||
    parsed.protocol.replace(":", "");
  const host =
    request.headers.get("x-forwarded-host")?.split(",")[0]?.trim() ||
    request.headers.get("host")?.trim() ||
    parsed.host;

  return `${proto}://${host}${parsed.pathname}${parsed.search}`;
}

function readBearerSecret(header: string | null): string | null {
  if (!header) return null;
  const match = header.match(/^Bearer\s+(.+)$/i);
  return match?.[1]?.trim() ?? null;
}

export async function POST(request: Request) {
  const twilioToken = process.env.TWILIO_AUTH_TOKEN?.trim() ?? "";
  const webhookSecret = process.env.VERIFY_WEBHOOK_SECRET?.trim() ?? "";

  if (!twilioToken && !webhookSecret) {
    return Response.json(
      { ok: false, error: "Webhook de verificaci\u00f3n no configurado." },
      { status: 503 },
    );
  }

  const contentType = request.headers.get("content-type")?.toLowerCase() ?? "";
  const rawBody = await request.text();

  let callerPhone = "";
  let callSid: string | null = null;
  const formParams: Record<string, string> = {};

  if (contentType.includes("application/json")) {
    try {
      const json = JSON.parse(rawBody) as Record<string, unknown>;
      const rawFrom = json.From ?? json.from ?? json.caller_id ?? json.callerId;
      const rawSid = json.CallSid ?? json.callSid ?? json.call_sid ?? json.id;
      callerPhone = typeof rawFrom === "string" ? rawFrom : "";
      callSid = typeof rawSid === "string" ? rawSid : null;
    } catch {
      return Response.json({ ok: false, error: "JSON inv\u00e1lido." }, { status: 400 });
    }
  } else {
    const searchParams = new URLSearchParams(rawBody);
    for (const [key, value] of searchParams.entries()) {
      formParams[key] = value;
    }
    callerPhone = formParams.From ?? formParams.from ?? formParams.caller_id ?? "";
    callSid = formParams.CallSid ?? formParams.call_sid ?? null;
  }

  let authorized = false;

  if (webhookSecret) {
    const headerSecret =
      request.headers.get("x-verify-webhook-secret") ??
      readBearerSecret(request.headers.get("authorization"));
    if (verifyWebhookSecret(headerSecret, webhookSecret)) {
      authorized = true;
    }
  }

  if (!authorized && twilioToken) {
    const twilioSig = request.headers.get("x-twilio-signature") ?? "";
    if (twilioSig) {
      const publicUrl = resolveWebhookPublicUrl(request);
      authorized = verifyTwilioSignature({
        authToken: twilioToken,
        signature: twilioSig,
        url: publicUrl,
        params: formParams,
      });
    }
  }

  if (!authorized) {
    return Response.json({ ok: false, error: "Firma inv\u00e1lida." }, { status: 403 });
  }

  try {
    const supabase = createAdminClient();
    const result = await markPhoneVerifiedByWebhook(supabase, {
      callerPhone,
      callSid,
    });

    if (!result.matched) {
      console.info("[/api/verify/call-webhook] unmatched call:", {
        reason: result.reason,
        callSid,
      });
    }
  } catch (error) {
    console.error("[/api/verify/call-webhook] unexpected error:", error);
  }

  // Always reject before answering so neither client nor business pays call minutes
  return twimlRejectResponse(200);
}