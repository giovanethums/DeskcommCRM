/**
 * GET /api/v1/ai/followup-flows/:id/metricas — métricas por bloco do fluxo (fork do Giovane).
 *
 * Por bloco: quantos entraram, avançaram, estão parados nele agora, saíram do
 * fluxo ali (cancelado/erro) ou terminaram ali. Por caminho do randomizador:
 * quantos entraram e quantos PAGARAM (negócio ganho), com o valor. E a lista de
 * criativos (anúncio de origem do contato) para filtrar tudo por criativo.
 *
 * Gerente para cima: as métricas olham o fluxo inteiro, de todas as ofertas.
 * A conta é `fn_metricas_do_fluxo` (migration 9722), só da service role, com a
 * organização da sessão — nunca da query. Leitura: não audita.
 *
 * Query: `desde`/`ate` (ISO; padrão os últimos 30 dias), `criativo` (o id do
 * anúncio; `__sem_criativo__` = quem não veio de anúncio).
 */
import { randomUUID } from "node:crypto";
import type { NextRequest } from "next/server";
import { z } from "zod";

import { fail, ok } from "@/lib/api/wrappers";
import { requireRole } from "@/lib/auth/require-role";
import { createAdminClient } from "@/lib/supabase/admin";

export const dynamic = "force-dynamic";

const TRINTA_DIAS_MS = 30 * 24 * 60 * 60 * 1000;

const querySchema = z.object({
  desde: z.iso.datetime({ offset: true }).optional(),
  ate: z.iso.datetime({ offset: true }).optional(),
  criativo: z.string().trim().min(1).max(200).optional(),
});

type RouteCtx = { params: Promise<{ id: string }> };

export async function GET(req: NextRequest, ctx: RouteCtx): Promise<Response> {
  const requestId = randomUUID();
  const authz = await requireRole("manager", { requestId, resource: "followup_flows" });
  if (!authz.ok) return authz.response;
  const { id } = await ctx.params;
  if (!z.uuid().safeParse(id).success) return fail("validation_failed", "Fluxo inválido.", 422, { requestId });

  const url = new URL(req.url);
  const q = querySchema.safeParse({
    desde: url.searchParams.get("desde") ?? undefined,
    ate: url.searchParams.get("ate") ?? undefined,
    criativo: url.searchParams.get("criativo") ?? undefined,
  });
  if (!q.success) return fail("validation_failed", "Período ou criativo inválido.", 422, { requestId });
  const ate = q.data.ate ? new Date(q.data.ate) : new Date();
  const desde = q.data.desde ? new Date(q.data.desde) : new Date(ate.getTime() - TRINTA_DIAS_MS);
  if (desde.getTime() >= ate.getTime()) return fail("validation_failed", "O início precisa ser antes do fim.", 422, { requestId });

  const admin = createAdminClient();
  const orgId = authz.org.orgId;
  const { data: fluxo, error: erroFluxo } = await admin
    .from("followup_flow_pointers")
    .select("id")
    .eq("organization_id", orgId)
    .eq("id", id)
    .maybeSingle();
  if (erroFluxo) return fail("internal_error", "Não foi possível ler o fluxo.", 500, { requestId });
  if (!fluxo) return fail("not_found", "Fluxo não encontrado.", 404, { requestId });

  const { data, error } = await admin.rpc("fn_metricas_do_fluxo", {
    p_org: orgId,
    p_pointer: id,
    p_desde: desde.toISOString(),
    p_ate: ate.toISOString(),
    p_criativo: q.data.criativo ?? null,
  });
  if (error) return fail("internal_error", "Não foi possível calcular as métricas. Verifique se o banco está atualizado.", 500, { requestId });

  return ok({ janela: { desde: desde.toISOString(), ate: ate.toISOString() }, criativo: q.data.criativo ?? null, ...(data as Record<string, unknown>) }, { requestId });
}
