import {
  createServiceInputSchema,
  updateServiceInputSchema,
} from "@cita/shared";
import { z } from "zod";
import { requireAdmin } from "@/lib/admin-auth";
import { createAdminClient } from "@/lib/supabase";

export const runtime = "nodejs";

const uuidSchema = z.string().uuid();

function formatService(row: {
  id: string;
  name: string;
  duration_minutes: number;
  price_eur: number;
  description: string | null;
  is_active: boolean;
  created_at: string;
}) {
  return {
    id: row.id,
    name: row.name,
    durationMinutes: row.duration_minutes,
    priceEur: Number(row.price_eur),
    description: row.description ?? null,
    isActive: row.is_active,
    createdAt: row.created_at,
  };
}

export async function GET(request: Request) {
  const unauthorized = requireAdmin(request);
  if (unauthorized) return unauthorized;

  const { searchParams } = new URL(request.url);
  const parsedId = uuidSchema.safeParse(searchParams.get("businessId"));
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
    console.error("[/api/services] createAdminClient error:", error);
    return Response.json(
      { ok: false, error: "Error de configuración de Supabase." },
      { status: 500 },
    );
  }

  const { data, error } = await supabase
    .from("services")
    .select("id, name, duration_minutes, price_eur, description, is_active, created_at")
    .eq("business_id", parsedId.data)
    .order("name", { ascending: true });

  if (error) {
    console.error("[/api/services] GET error:", error);
    return Response.json(
      { ok: false, error: "No se pudieron cargar los servicios." },
      { status: 500 },
    );
  }

  return Response.json({
    ok: true,
    services: (data ?? []).map(formatService),
  });
}

export async function POST(request: Request) {
  const unauthorized = requireAdmin(request);
  if (unauthorized) return unauthorized;

  const parsed = createServiceInputSchema.safeParse(
    await request.json().catch(() => null),
  );
  if (!parsed.success) {
    const firstIssue = parsed.error.issues[0]?.message;
    return Response.json(
      { ok: false, error: firstIssue ?? "Datos inválidos para crear el servicio." },
      { status: 400 },
    );
  }

  const { businessId, name, durationMinutes, priceEur, description, isActive } =
    parsed.data;
  const cleanDescription = description?.trim() ? description.trim() : null;
  const roundedPrice = Math.round(priceEur * 100) / 100;

  let supabase;
  try {
    supabase = createAdminClient();
  } catch (error) {
    console.error("[/api/services] createAdminClient error:", error);
    return Response.json(
      { ok: false, error: "Error de configuración de Supabase." },
      { status: 500 },
    );
  }

  const { data: created, error } = await supabase
    .from("services")
    .insert({
      business_id: businessId,
      name: name.trim(),
      duration_minutes: durationMinutes,
      price_eur: roundedPrice,
      description: cleanDescription,
      is_active: isActive,
    })
    .select("id, name, duration_minutes, price_eur, description, is_active, created_at")
    .single();

  if (error || !created) {
    console.error("[/api/services] POST error:", error);
    return Response.json(
      { ok: false, error: "No se pudo crear el servicio." },
      { status: 500 },
    );
  }

  return Response.json(
    { ok: true, service: formatService(created) },
    { status: 201 },
  );
}

export async function PATCH(request: Request) {
  const unauthorized = requireAdmin(request);
  if (unauthorized) return unauthorized;

  const parsed = updateServiceInputSchema.safeParse(
    await request.json().catch(() => null),
  );
  if (!parsed.success) {
    const firstIssue = parsed.error.issues[0]?.message;
    return Response.json(
      { ok: false, error: firstIssue ?? "Datos inválidos para actualizar el servicio." },
      { status: 400 },
    );
  }

  const { businessId, serviceId, name, durationMinutes, priceEur, description, isActive } =
    parsed.data;

  const patch: {
    name?: string;
    duration_minutes?: number;
    price_eur?: number;
    description?: string | null;
    is_active?: boolean;
  } = {};

  if (name !== undefined) patch.name = name.trim();
  if (durationMinutes !== undefined) patch.duration_minutes = durationMinutes;
  if (priceEur !== undefined) patch.price_eur = Math.round(priceEur * 100) / 100;
  if (description !== undefined) {
    patch.description = description?.trim() ? description.trim() : null;
  }
  if (isActive !== undefined) patch.is_active = isActive;

  if (Object.keys(patch).length === 0) {
    return Response.json(
      { ok: false, error: "No se indicó ningún campo para actualizar." },
      { status: 400 },
    );
  }

  let supabase;
  try {
    supabase = createAdminClient();
  } catch (error) {
    console.error("[/api/services] createAdminClient error:", error);
    return Response.json(
      { ok: false, error: "Error de configuración de Supabase." },
      { status: 500 },
    );
  }

  const { data: updated, error } = await supabase
    .from("services")
    .update(patch)
    .eq("id", serviceId)
    .eq("business_id", businessId)
    .select("id, name, duration_minutes, price_eur, description, is_active, created_at")
    .maybeSingle();

  if (error) {
    console.error("[/api/services] PATCH error:", error);
    return Response.json(
      { ok: false, error: "No se pudo actualizar el servicio." },
      { status: 500 },
    );
  }

  if (!updated) {
    return Response.json(
      { ok: false, error: "No encuentro ese servicio en el negocio." },
      { status: 404 },
    );
  }

  return Response.json({
    ok: true,
    service: formatService(updated),
  });
}

export async function DELETE(request: Request) {
  const unauthorized = requireAdmin(request);
  if (unauthorized) return unauthorized;

  const { searchParams } = new URL(request.url);
  const parsedBusinessId = uuidSchema.safeParse(searchParams.get("businessId"));
  const parsedId = uuidSchema.safeParse(searchParams.get("id"));

  if (!parsedBusinessId.success || !parsedId.success) {
    return Response.json(
      { ok: false, error: "Debes indicar businessId e id UUID válidos." },
      { status: 400 },
    );
  }

  let supabase;
  try {
    supabase = createAdminClient();
  } catch (error) {
    console.error("[/api/services] createAdminClient error:", error);
    return Response.json(
      { ok: false, error: "Error de configuración de Supabase." },
      { status: 500 },
    );
  }

  const { count, error: countError } = await supabase
    .from("appointments")
    .select("id", { count: "exact", head: true })
    .eq("business_id", parsedBusinessId.data)
    .eq("service_id", parsedId.data);

  if (countError) {
    console.error("[/api/services] DELETE usage check error:", countError);
    return Response.json(
      { ok: false, error: "No se pudo comprobar si el servicio tiene citas asociadas." },
      { status: 500 },
    );
  }

  if ((count ?? 0) > 0) {
    return Response.json(
      {
        ok: false,
        error: `Este servicio tiene ${count} cita(s) en el historial y no puede borrarse. Desactívalo para ocultarlo en nuevas reservas.`,
      },
      { status: 409 },
    );
  }

  const { data: deleted, error: deleteError } = await supabase
    .from("services")
    .delete()
    .eq("id", parsedId.data)
    .eq("business_id", parsedBusinessId.data)
    .select("id")
    .maybeSingle();

  if (deleteError?.code === "23503") {
    return Response.json(
      {
        ok: false,
        error:
          "Este servicio tiene citas vinculadas y no puede borrarse. Desactívalo en su lugar.",
      },
      { status: 409 },
    );
  }

  if (deleteError) {
    console.error("[/api/services] DELETE error:", deleteError);
    return Response.json(
      { ok: false, error: "No se pudo eliminar el servicio." },
      { status: 500 },
    );
  }

  if (!deleted) {
    return Response.json(
      { ok: false, error: "El servicio no existe." },
      { status: 404 },
    );
  }

  return Response.json({ ok: true });
}