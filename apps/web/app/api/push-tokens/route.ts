import { pushTokenInputSchema, type Database } from "@cita/shared";
import type { SupabaseClient } from "@supabase/supabase-js";
import { z } from "zod";
import { requireAdmin } from "@/lib/admin-auth";
import { createAdminClient } from "@/lib/supabase";

export const runtime = "nodejs";

const deleteTokenSchema = z.object({
  businessId: z.string().uuid(),
  expoPushToken: z.string().trim().min(1),
});

export async function POST(request: Request) {
  const unauthorized = requireAdmin(request);
  if (unauthorized) return unauthorized;

  const body = await request.json().catch(() => null);
  const parsed = pushTokenInputSchema.safeParse(body);

  if (!parsed.success) {
    return Response.json(
      {
        ok: false,
        error: "Datos inválidos para registrar el token de notificaciones.",
        details: parsed.error.flatten(),
      },
      { status: 400 },
    );
  }

  let supabase: SupabaseClient<Database>;
  try {
    supabase = createAdminClient();
  } catch (error) {
    console.error("[/api/push-tokens] Supabase config error:", error);
    return Response.json(
      { ok: false, error: "Error de configuración de Supabase." },
      { status: 500 },
    );
  }

  const { businessId, expoPushToken, platform } = parsed.data;

  const { data, error } = await supabase
    .from("admin_push_tokens")
    .upsert(
      {
        business_id: businessId,
        expo_push_token: expoPushToken,
        platform: platform ?? "android",
        updated_at: new Date().toISOString(),
      },
      { onConflict: "business_id,expo_push_token" },
    )
    .select("id, business_id, expo_push_token, platform, updated_at")
    .single();

  if (error?.code === "23503") {
    return Response.json(
      { ok: false, error: "No existe ningún negocio con ese businessId." },
      { status: 404 },
    );
  }

  if (error || !data) {
    console.error("[/api/push-tokens] POST error:", error);
    return Response.json(
      { ok: false, error: "No se pudo registrar el dispositivo." },
      { status: 500 },
    );
  }

  return Response.json({ ok: true, token: data });
}

export async function DELETE(request: Request) {
  const unauthorized = requireAdmin(request);
  if (unauthorized) return unauthorized;

  const { searchParams } = new URL(request.url);
  const queryPayload = {
    businessId: searchParams.get("businessId"),
    expoPushToken: searchParams.get("expoPushToken"),
  };

  let parsed = deleteTokenSchema.safeParse(queryPayload);
  if (!parsed.success) {
    const body = await request.json().catch(() => null);
    parsed = deleteTokenSchema.safeParse(body);
  }

  if (!parsed.success) {
    return Response.json(
      { ok: false, error: "Debes indicar businessId y expoPushToken válidos." },
      { status: 400 },
    );
  }

  let supabase: SupabaseClient<Database>;
  try {
    supabase = createAdminClient();
  } catch (error) {
    console.error("[/api/push-tokens] Supabase config error:", error);
    return Response.json(
      { ok: false, error: "Error de configuración de Supabase." },
      { status: 500 },
    );
  }

  const { businessId, expoPushToken } = parsed.data;

  const { error } = await supabase
    .from("admin_push_tokens")
    .delete()
    .eq("business_id", businessId)
    .eq("expo_push_token", expoPushToken);

  if (error) {
    console.error("[/api/push-tokens] DELETE error:", error);
    return Response.json(
      { ok: false, error: "No se pudo eliminar el token de notificaciones." },
      { status: 500 },
    );
  }

  return Response.json({ ok: true });
}
