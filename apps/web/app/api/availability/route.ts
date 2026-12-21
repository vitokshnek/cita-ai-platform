import { availabilityQuerySchema } from "@cita/shared";
import { requireAdmin } from "@/lib/admin-auth";
import { loadDayAvailability } from "@/lib/availability";
import { createAdminClient } from "@/lib/supabase";

export const runtime = "nodejs";

export async function GET(request: Request) {
  const unauthorized = requireAdmin(request);
  if (unauthorized) return unauthorized;

  const { searchParams } = new URL(request.url);
  const parsed = availabilityQuerySchema.safeParse({
    businessId: searchParams.get("businessId"),
    serviceId: searchParams.get("serviceId"),
    date: searchParams.get("date"),
  });

  if (!parsed.success) {
    return Response.json(
      { ok: false, error: "Parámetros inválidos (businessId, serviceId, date)." },
      { status: 400 },
    );
  }

  let supabase;
  try {
    supabase = createAdminClient();
  } catch (error) {
    console.error("[/api/availability] createAdminClient error:", error);
    return Response.json(
      { ok: false, error: "Error de configuración de Supabase." },
      { status: 500 },
    );
  }

  const availability = await loadDayAvailability(supabase, {
    ...parsed.data,
    requireActiveService: true,
  });
  if (!availability.ok) {
    return Response.json(
      { ok: false, error: availability.message },
      { status: availability.code === "not_found" ? 404 : 500 },
    );
  }

  return Response.json({
    ok: true,
    date: parsed.data.date,
    timeZone: availability.timeZone,
    durationMinutes: availability.durationMinutes,
    closedReason: availability.closedReason ?? null,
    slots: availability.slots,
  });
}