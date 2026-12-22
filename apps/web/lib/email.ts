import "server-only";
import { CUSTOMER_EMAIL_REGEX } from "@cita/shared";

export type AppointmentEmailKind =
  | "created"
  | "cancelled"
  | "rescheduled"
  | "reminder";

export type AppointmentEmailInput = {
  kind: AppointmentEmailKind;
  to: string;
  customerName: string;
  businessName: string;
  serviceName: string;
  date: string;
  time: string;
  timeZone: string;
  previousDate?: string;
  previousTime?: string;
};

export type SendEmailResult =
  | { ok: true; id: string | null }
  | { ok: false; skipped: true; reason: "resend_not_configured" }
  | { ok: false; skipped: false; error: string };

const RESEND_TIMEOUT_MS = 10_000;

function getResendConfig(): { apiKey: string; from: string } | null {
  const apiKey = process.env.RESEND_API_KEY?.trim() ?? "";
  const from = process.env.RESEND_FROM_EMAIL?.trim() ?? "";
  if (!apiKey || !from || /[\r\n]/.test(from)) {
    return null;
  }
  return { apiKey, from };
}

export function isEmailConfigured(): boolean {
  return getResendConfig() !== null;
}

export function normalizeAndValidateEmail(
  raw: string | null | undefined,
): string | null {
  if (typeof raw !== "string") return null;
  const trimmed = raw.trim().toLowerCase();
  if (!trimmed || trimmed.length > 254) return null;
  if (!CUSTOMER_EMAIL_REGEX.test(trimmed)) return null;
  return trimmed;
}

function escapeHtml(value: string): string {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

function buildEmailContent(input: AppointmentEmailInput): {
  subject: string;
  text: string;
  html: string;
} {
  const name = input.customerName.trim() || "cliente";
  const business = input.businessName.trim() || "Cita";
  const service = input.serviceName.trim() || "Cita";
  const safeName = escapeHtml(name);
  const safeBusiness = escapeHtml(business);
  const safeService = escapeHtml(service);
  const safeDate = escapeHtml(input.date);
  const safeTime = escapeHtml(input.time);
  const safeTz = escapeHtml(input.timeZone);

  if (input.kind === "created") {
    return {
      subject: `Cita confirmada · ${business} (${input.date} ${input.time})`,
      text: `Hola ${name},\n\nTu cita ha quedado confirmada:\n- Servicio: ${service}\n- Fecha: ${input.date}\n- Hora: ${input.time} (${input.timeZone})\n\nUn saludo,\n${business}`,
      html: `<p>Hola ${safeName},</p><p>Tu cita ha quedado <strong>confirmada</strong>:</p><ul><li><strong>Servicio:</strong> ${safeService}</li><li><strong>Fecha:</strong> ${safeDate}</li><li><strong>Hora:</strong> ${safeTime} (${safeTz})</li></ul><p>Un saludo,<br>${safeBusiness}</p>`,
    };
  }

  if (input.kind === "cancelled") {
    return {
      subject: `Cita cancelada · ${business} (${input.date} ${input.time})`,
      text: `Hola ${name},\n\nTu cita del ${input.date} a las ${input.time} (${service}) ha sido cancelada.\nSi necesitas reservar de nuevo, puedes escribirnos en cualquier momento.\n\nUn saludo,\n${business}`,
      html: `<p>Hola ${safeName},</p><p>Tu cita del <strong>${safeDate}</strong> a las <strong>${safeTime}</strong> (${safeService}) ha sido <strong>cancelada</strong>.</p><p>Si necesitas reservar de nuevo, puedes escribirnos en cualquier momento.</p><p>Un saludo,<br>${safeBusiness}</p>`,
    };
  }

  if (input.kind === "rescheduled") {
    const prevText =
      input.previousDate && input.previousTime
        ? `Anterior: ${input.previousDate} a las ${input.previousTime}\n`
        : "";
    const prevHtml =
      input.previousDate && input.previousTime
        ? `<li><strong>Anterior:</strong> ${escapeHtml(input.previousDate)} a las ${escapeHtml(input.previousTime)}</li>`
        : "";
    return {
      subject: `Cita reprogramada · ${business} (${input.date} ${input.time})`,
      text: `Hola ${name},\n\nTu cita ha sido reprogramada:\n- Servicio: ${service}\n${prevText}- Nueva fecha: ${input.date}\n- Nueva hora: ${input.time} (${input.timeZone})\n\nUn saludo,\n${business}`,
      html: `<p>Hola ${safeName},</p><p>Tu cita ha sido <strong>reprogramada</strong>:</p><ul><li><strong>Servicio:</strong> ${safeService}</li>${prevHtml}<li><strong>Nueva fecha:</strong> ${safeDate}</li><li><strong>Nueva hora:</strong> ${safeTime} (${safeTz})</li></ul><p>Un saludo,<br>${safeBusiness}</p>`,
    };
  }

  return {
    subject: `Recordatorio de cita mañana · ${business} (${input.time})`,
    text: `Hola ${name},\n\nTe recordamos tu cita para mañana:\n- Servicio: ${service}\n- Fecha: ${input.date}\n- Hora: ${input.time} (${input.timeZone})\n\nSi necesitas cambiarla o cancelarla, puedes gestionarlo desde el asistente.\n\nUn saludo,\n${business}`,
    html: `<p>Hola ${safeName},</p><p>Te recordamos tu cita para mañana:</p><ul><li><strong>Servicio:</strong> ${safeService}</li><li><strong>Fecha:</strong> ${safeDate}</li><li><strong>Hora:</strong> ${safeTime} (${safeTz})</li></ul><p>Si necesitas cambiarla o cancelarla, puedes gestionarlo desde el asistente.</p><p>Un saludo,<br>${safeBusiness}</p>`,
  };
}

export async function sendAppointmentEmail(
  input: AppointmentEmailInput,
): Promise<SendEmailResult> {
  const config = getResendConfig();
  if (!config) {
    console.info(
      `[email] fallback activo (sin RESEND_API_KEY/RESEND_FROM_EMAIL); omitido ${input.kind}.`,
    );
    return {
      ok: false,
      skipped: true,
      reason: "resend_not_configured",
    };
  }

  const normalizedTo = normalizeAndValidateEmail(input.to);
  if (!normalizedTo) {
    return { ok: false, skipped: false, error: "Destinatario inválido." };
  }

  const { subject, text, html } = buildEmailContent(input);
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), RESEND_TIMEOUT_MS);

  try {
    const response = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${config.apiKey}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        from: config.from,
        to: [normalizedTo],
        subject,
        text,
        html,
      }),
      signal: controller.signal,
    });

    if (!response.ok) {
      const detail = (await response.text().catch(() => "")).slice(0, 200);
      console.error("[email] resend HTTP error:", {
        kind: input.kind,
        status: response.status,
        detail,
      });
      return {
        ok: false,
        skipped: false,
        error: `Resend devolvió HTTP ${response.status}.`,
      };
    }

    const body = (await response.json().catch(() => null)) as {
      id?: string;
    } | null;
    return { ok: true, id: typeof body?.id === "string" ? body.id : null };
  } catch (error) {
    console.error("[email] send exception:", {
      kind: input.kind,
      error: error instanceof Error ? error.message : String(error),
    });
    return {
      ok: false,
      skipped: false,
      error: "Error de red al enviar correo.",
    };
  } finally {
    clearTimeout(timer);
  }
}