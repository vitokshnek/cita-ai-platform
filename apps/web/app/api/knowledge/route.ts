import { knowledgeInputSchema, type Database } from "@cita/shared";
import type { SupabaseClient } from "@supabase/supabase-js";
import { z } from "zod";
import { requireAdmin } from "@/lib/admin-auth";
import { embedText } from "@/lib/embeddings";
import { createAdminClient } from "@/lib/supabase";

export const runtime = "nodejs";
export const maxDuration = 60;

const businessIdSchema = z.string().uuid();
const chunkIdSchema = z.string().trim().min(1);
const updateKnowledgeSchema = z
  .object({
    businessId: businessIdSchema,
    id: chunkIdSchema,
    content: z.string().trim().min(1).max(8000),
  })
  .strict();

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

  let supabase: SupabaseClient<Database>;
  try {
    supabase = createAdminClient();
  } catch (error) {
    console.error("[/api/knowledge] Supabase config error:", error);
    return Response.json(
      { ok: false, error: "Error de configuración de Supabase." },
      { status: 500 },
    );
  }

  const { data, error } = await supabase
    .from("knowledge_chunks")
    .select("id, content, created_at")
    .eq("business_id", parsedId.data)
    .order("created_at", { ascending: false })
    .limit(100);

  if (error) {
    console.error("[/api/knowledge] GET error:", error);
    return Response.json(
      { ok: false, error: "No se pudo cargar la base de conocimiento." },
      { status: 500 },
    );
  }

  return Response.json({
    ok: true,
    chunks: data ?? [],
  });
}

export async function POST(request: Request) {
  const unauthorized = requireAdmin(request);
  if (unauthorized) return unauthorized;

  const body = await request.json().catch(() => null);
  const parsed = knowledgeInputSchema.safeParse(body);

  if (!parsed.success) {
    return Response.json(
      {
        ok: false,
        error:
          "La petición debe incluir businessId (UUID) y content (1 a 8000 caracteres).",
        details: parsed.error.flatten(),
      },
      { status: 400 },
    );
  }

  let supabase: SupabaseClient<Database>;
  try {
    supabase = createAdminClient();
  } catch (error) {
    console.error("[/api/knowledge] Supabase config error:", error);
    const message =
      error instanceof Error ? error.message : "Error de configuración";
    return Response.json({ ok: false, error: message }, { status: 500 });
  }

  const { businessId, content } = parsed.data;

  let embedding: number[];
  try {
    embedding = await embedText(content);
  } catch (error) {
    console.error("[/api/knowledge] Embedding error:", error);
    return Response.json(
      { ok: false, error: "No se ha podido generar el embedding con OpenAI." },
      { status: 502 },
    );
  }

  const { data, error } = await supabase
    .from("knowledge_chunks")
    .insert({
      business_id: businessId,
      content,
      embedding,
    })
    .select("id, business_id, content, created_at")
    .single();

  if (error?.code === "23503") {
    return Response.json(
      { ok: false, error: "No existe ningún negocio con ese businessId." },
      { status: 404 },
    );
  }

  if (error || !data) {
    console.error("[/api/knowledge] Supabase insert error:", error);
    return Response.json(
      {
        ok: false,
        error: "No se ha podido guardar el bloque de conocimiento en Supabase.",
      },
      { status: 500 },
    );
  }

  return Response.json({ ok: true, chunk: data }, { status: 201 });
}

export async function PATCH(request: Request) {
  const unauthorized = requireAdmin(request);
  if (unauthorized) return unauthorized;

  const body = await request.json().catch(() => null);
  const parsed = updateKnowledgeSchema.safeParse(body);

  if (!parsed.success) {
    return Response.json(
      {
        ok: false,
        error:
          "Debes indicar businessId (UUID), id y content (1 a 8000 caracteres).",
        details: parsed.error.flatten(),
      },
      { status: 400 },
    );
  }

  let supabase: SupabaseClient<Database>;
  try {
    supabase = createAdminClient();
  } catch (error) {
    console.error("[/api/knowledge] Supabase config error:", error);
    return Response.json(
      { ok: false, error: "Error de configuraci\u00f3n de Supabase." },
      { status: 500 },
    );
  }

  const { businessId, id, content } = parsed.data;

  const { data: existing, error: selectError } = await supabase
    .from("knowledge_chunks")
    .select("id, business_id, content, created_at")
    .eq("id", id)
    .eq("business_id", businessId)
    .maybeSingle();

  if (selectError) {
    console.error("[/api/knowledge] PATCH select error:", selectError);
    return Response.json(
      { ok: false, error: "No se pudo consultar el bloque de conocimiento." },
      { status: 500 },
    );
  }

  if (!existing) {
    return Response.json(
      { ok: false, error: "El bloque de conocimiento no existe." },
      { status: 404 },
    );
  }

  if (existing.content.trim() === content) {
    return Response.json({ ok: true, chunk: existing, unchanged: true });
  }

  let embedding: number[];
  try {
    embedding = await embedText(content);
  } catch (error) {
    console.error("[/api/knowledge] PATCH embedding error:", error);
    return Response.json(
      { ok: false, error: "No se ha podido generar el embedding con OpenAI." },
      { status: 502 },
    );
  }

  const { data, error } = await supabase
    .from("knowledge_chunks")
    .update({
      content,
      embedding,
    })
    .eq("id", id)
    .eq("business_id", businessId)
    .select("id, business_id, content, created_at")
    .maybeSingle();

  if (error) {
    console.error("[/api/knowledge] PATCH update error:", error);
    return Response.json(
      {
        ok: false,
        error: "No se ha podido actualizar el bloque de conocimiento en Supabase.",
      },
      { status: 500 },
    );
  }

  if (!data) {
    return Response.json(
      { ok: false, error: "El bloque de conocimiento no existe." },
      { status: 404 },
    );
  }

  return Response.json({ ok: true, chunk: data });
}

export async function DELETE(request: Request) {
  const unauthorized = requireAdmin(request);
  if (unauthorized) return unauthorized;

  const { searchParams } = new URL(request.url);
  const parsedBusinessId = businessIdSchema.safeParse(
    searchParams.get("businessId"),
  );
  const parsedChunkId = chunkIdSchema.safeParse(searchParams.get("id"));

  if (!parsedBusinessId.success || !parsedChunkId.success) {
    return Response.json(
      { ok: false, error: "Debes indicar businessId e id válidos." },
      { status: 400 },
    );
  }

  let supabase: SupabaseClient<Database>;
  try {
    supabase = createAdminClient();
  } catch (error) {
    console.error("[/api/knowledge] Supabase config error:", error);
    return Response.json(
      { ok: false, error: "Error de configuración de Supabase." },
      { status: 500 },
    );
  }

  const { data, error } = await supabase
    .from("knowledge_chunks")
    .delete()
    .eq("id", parsedChunkId.data)
    .eq("business_id", parsedBusinessId.data)
    .select("id")
    .maybeSingle();

  if (error) {
    console.error("[/api/knowledge] DELETE error:", error);
    return Response.json(
      { ok: false, error: "No se pudo eliminar el bloque de conocimiento." },
      { status: 500 },
    );
  }

  if (!data) {
    return Response.json(
      { ok: false, error: "El bloque de conocimiento no existe." },
      { status: 404 },
    );
  }

  return Response.json({ ok: true, deletedId: data.id });
}