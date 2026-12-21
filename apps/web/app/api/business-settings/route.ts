import {
  updateWorkingHoursInputSchema,
  WEEKDAYS,
  workingHoursSchema,
  type Json,
  type Weekday,
} from "@cita/shared";
import { z } from "zod";
import { requireAdmin } from "@/lib/admin-auth";
import { createAdminClient } from "@/lib/supabase";

export const runtime = "nodejs";

const businessIdSchema = z.string().uuid();

type NormalizedDay =
  | { closed: true }
  | { closed: false; open: string; close: string };

type NormalizedWeek = Record<Weekday, NormalizedDay>;

function normalizeWorkingHours(raw: unknown): NormalizedWeek {
  const parsed = workingHoursSchema.safeParse(raw);
  const data = parsed.success ? parsed.data : {};

  const result = {} as NormalizedWeek;
  for (const day of WEEKDAYS) {
    const entry = data[day];
    if (
      entry &&
      !entry.closed &&
      entry.open &&
      entry.close &&
      entry.close > entry.open
    ) {
      result[day] = {
        closed: false,
        open: entry.open,
        close: entry.close,
      };
    } else {
      result[day] = { closed: true };
    }
  }
  return result;
}

export async function GET(request: Request) {
  const unauthorized = requireAdmin(request);
  if (unauthorized) return unauthorized;

  const { searchParams } = new URL(request.url);
  const parsedId = businessIdSchema.safeParse(searchParams.get("businessId"));
  if (!parsedId.success) {
    return Response.json(
      { ok: false, error: "Debes indicar un businessId UUID válido." },
      { status: 400 },
    );
  }

  let supabase;
  try {
    supabase = createAdminClient();
  } catch (error) {
    console.error("[/api/business-settings] createAdminClient error:", error);
    return Response.json(
      { ok: false, error: "Error de configuración de Supabase." },
      { status: 500 },
    );
  }

  const { data: business, error } = await supabase
    .from("businesses")
    .select("id, name, timezone, working_hours")
    .eq("id", parsedId.data)
    .maybeSingle();

  if (error) {
    console.error("[/api/business-settings] GET error:", error);
    return Response.json(
      { ok: false, error: "No se pudo cargar la configuración del negocio." },
      { status: 500 },
    );
  }

  if (!business) {
    return Response.json(
      { ok: false, error: "No encuentro ese negocio." },
      { status: 404 },
    );
  }

  return Response.json({
    ok: true,
    businessName: business.name,
    timeZone: business.timezone || "Europe/Madrid",
    workingHours: normalizeWorkingHours(business.working_hours),
  });
}

export async function PATCH(request: Request) {
  const unauthorized = requireAdmin(request);
  if (unauthorized) return unauthorized;

  const parsed = updateWorkingHoursInputSchema.safeParse(
    await request.json().catch(() => null),
  );
  if (!parsed.success) {
    const firstIssue = parsed.error.issues[0]?.message;
    return Response.json(
      {
        ok: false,
        error: firstIssue ?? "Horario no válido. Revisa los días abiertos.",
      },
      { status: 400 },
    );
  }

  const normalized = {} as NormalizedWeek;
  for (const day of WEEKDAYS) {
    const entry = parsed.data.workingHours[day];
    if (entry.closed) {
      normalized[day] = { closed: true };
    } else {
      normalized[day] = {
        closed: false,
        open: entry.open!,
        close: entry.close!,
      };
    }
  }

  let supabase;
  try {
    supabase = createAdminClient();
  } catch (error) {
    console.error("[/api/business-settings] createAdminClient error:", error);
    return Response.json(
      { ok: false, error: "Error de configuración de Supabase." },
      { status: 500 },
    );
  }

  const { data: updated, error } = await supabase
    .from("businesses")
    .update({ working_hours: normalized as unknown as Json })
    .eq("id", parsed.data.businessId)
    .select("id, name, timezone, working_hours")
    .maybeSingle();

  if (error) {
    console.error("[/api/business-settings] PATCH error:", error);
    return Response.json(
      { ok: false, error: "No se pudo guardar el horario." },
      { status: 500 },
    );
  }

  if (!updated) {
    return Response.json(
      { ok: false, error: "No encuentro ese negocio." },
      { status: 404 },
    );
  }

  return Response.json({
    ok: true,
    businessName: updated.name,
    timeZone: updated.timezone || "Europe/Madrid",
    workingHours: normalizeWorkingHours(updated.working_hours),
  });
}