import { createHash, timingSafeEqual } from "node:crypto";
import {
  addDaysIso,
  calendarDateInTimeZone,
  dayBounds,
  timeInTimeZone,
} from "@/lib/availability";
import {
  isEmailConfigured,
  normalizeAndValidateEmail,
  sendAppointmentEmail,
} from "@/lib/email";
import { createAdminClient } from "@/lib/supabase";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const MIN_CRON_SECRET_LENGTH = 16;
const RATE_LIMIT_RETENTION_HOURS = 48;

function sha256(value: string): Buffer {
  return createHash("sha256").update(value, "utf8").digest();
}

function authorizeCron(request: Request): Response | null {
  const configured = process.env.CRON_SECRET?.trim() ?? "";
  if (configured.length < MIN_CRON_SECRET_LENGTH) {
    return Response.json(
      {
        ok: false,
        error: "CRON_SECRET no está configurada (mínimo 16 caracteres).",
      },
      { status: 503 },
    );
  }

  const authHeader = request.headers.get("authorization") ?? "";
  const match = authHeader.match(/^Bearer\s+(.+)$/i);
  const candidate = match?.[1]?.trim() ?? "";
  if (
    !candidate ||
    !timingSafeEqual(sha256(candidate), sha256(configured))
  ) {
    return Response.json({ ok: false, error: "No autorizado." }, { status: 401 });
  }

  return null;
}

export async function GET(request: Request) {
  const unauthorized = authorizeCron(request);
  if (unauthorized) return unauthorized;

  let supabase;
  try {
    supabase = createAdminClient();
  } catch (error) {
    console.error("[/api/cron/reminders] createAdminClient error:", error);
    return Response.json(
      { ok: false, error: "Error de configuración de Supabase." },
      { status: 500 },
    );
  }

  // 1) Limpiar entradas antiguas de rate_limits (> 48 h)
  const cutoffIso = new Date(
    Date.now() - RATE_LIMIT_RETENTION_HOURS * 60 * 60 * 1000,
  ).toISOString();

  let rateLimitsDeleted = 0;
  let rateLimitsError: string | null = null;
  const { count: deletedCount, error: deleteError } = await supabase
    .from("rate_limits")
    .delete({ count: "exact" })
    .lt("updated_at", cutoffIso);

  if (deleteError) {
    console.error("[/api/cron/reminders] rate_limits cleanup error:", deleteError);
    rateLimitsError = "cleanup_failed";
  } else {
    rateLimitsDeleted = deletedCount ?? 0;
  }

  // 2) Recordatorios del día siguiente (en modo fallback no marca reminder_sent_at)
  const emailConfigured = isEmailConfigured();
  const [{ data: businesses, error: bizError }, { data: services, error: svcError }] =
    await Promise.all([
      supabase.from("businesses").select("id, name, timezone"),
      supabase.from("services").select("id, business_id, name"),
    ]);

  if (bizError || svcError) {
    console.error("[/api/cron/reminders] metadata load error:", {
      bizError,
      svcError,
    });
    return Response.json(
      {
        ok: false,
        emailConfigured,
        rateLimitsDeleted,
        error: "No se pudo consultar la configuración de negocios.",
      },
      { status: 500 },
    );
  }

  const servicesById = new Map<string, string>();
  for (const svc of services ?? []) {
    servicesById.set(svc.id, svc.name);
  }

  const now = new Date();
  let checked = 0;
  let sent = 0;
  let skipped = 0;
  let failed = 0;

  for (const business of businesses ?? []) {
    const timeZone = business.timezone || "Europe/Madrid";
    const todayLocal = calendarDateInTimeZone(now, timeZone);
    const tomorrowLocal = addDaysIso(todayLocal, 1);
    const bounds = dayBounds(tomorrowLocal, timeZone);

    const { data: rows, error: rowsError } = await supabase
      .from("appointments")
      .select("id, service_id, customer_name, customer_email, starts_at")
      .eq("business_id", business.id)
      .eq("status", "confirmed")
      .not("customer_email", "is", null)
      .is("reminder_sent_at", null)
      .gte("starts_at", bounds.start)
      .lt("starts_at", bounds.end)
      .order("starts_at", { ascending: true });

    if (rowsError) {
      console.error("[/api/cron/reminders] appointments query error:", {
        businessId: business.id,
        error: rowsError,
      });
      failed += 1;
      continue;
    }

    for (const row of rows ?? []) {
      checked += 1;
      if (!emailConfigured) {
        skipped += 1;
        continue;
      }

      const validEmail = normalizeAndValidateEmail(row.customer_email);
      if (!validEmail) {
        failed += 1;
        continue;
      }

      const start = new Date(row.starts_at);
      const date = calendarDateInTimeZone(start, timeZone);
      const time = timeInTimeZone(start, timeZone);

      const result = await sendAppointmentEmail({
        kind: "reminder",
        to: validEmail,
        customerName: row.customer_name,
        businessName: business.name || "Cita",
        serviceName: servicesById.get(row.service_id) ?? "Cita",
        date,
        time,
        timeZone,
      });

      if (result.ok) {
        const { error: markError } = await supabase
          .from("appointments")
          .update({ reminder_sent_at: new Date().toISOString() })
          .eq("id", row.id)
          .is("reminder_sent_at", null);

        if (markError) {
          console.error("[/api/cron/reminders] mark reminder_sent_at error:", {
            appointmentId: row.id,
            error: markError,
          });
          failed += 1;
        } else {
          sent += 1;
        }
      } else if (result.skipped) {
        skipped += 1;
      } else {
        failed += 1;
      }
    }
  }

  return Response.json({
    ok: true,
    emailConfigured,
    rateLimitsDeleted,
    ...(rateLimitsError ? { rateLimitsError } : {}),
    checked,
    sent,
    skipped,
    failed,
  });
}