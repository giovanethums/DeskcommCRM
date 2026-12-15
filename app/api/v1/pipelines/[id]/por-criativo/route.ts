/**
 * GET /api/v1/pipelines/:id/por-criativo — o funil separado por criativo (fork do Giovane).
 *
 * No x1 o criativo é identificado pela mensagem de entrada (o texto pronto do
 * anúncio). Para cada mensagem de entrada: quantos negócios há em cada etapa
 * deste funil. É o kanban "por criativo" — o quadro de sempre mostra só o total.
 *
 * Gerente para cima: a conta olha o funil inteiro, de todos os atendentes. A
 * conta é `fn_funil_por_criativo` (migration 9723), só da service role, com a
 * organização da sessão. Leitura: não audita.
 *
 * Query: `desde`/`ate` (ISO; padrão os últimos 30 dias), pela data em que o
 * negócio nasceu.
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
});

type RouteCtx = { params: Promise<{ id: string }> };

export async function GET(req: NextRequest, ctx: RouteCtx): Promise<Response> {
  const requestId = randomUUID();
  const authz = await requireRole("manager", { requestId, resource: "pipelines" });
  if (!authz.ok) return authz.response;
  const { id } = await ctx.params;
  if (!z.uuid().safeParse(id).success) return fail("validation_failed", "Funil inválido.", 422, { requestId });
  const url = new URL(req.url);
  const q = querySchema.safeParse({ desde: url.searchParams.get("desde") ?? undefined, ate: url.searchParams.get("ate") ?? undefined });
  if (!q.success) return fail("validation_failed", "Período inválido.", 422, { requestId });
  const ate = q.data.ate ? new Date(q.data.ate) : new Date();
  const desde = q.data.desde ? new Date(q.data.desde) : new Date(ate.getTime() - TRINTA_DIAS_MS);
  if (desde.getTime() >= ate.getTime()) return fail("validation_failed", "O início precisa ser antes do fim.", 422, { requestId });

  const admin = createAdminClient();
  const orgId = authz.org.orgId;
  const { data: etapas, error: erroEtapas } = await admin
    .from("crm_stages")
    .select("id, name, position, is_won, is_lost")
    .eq("organization_id", orgId)
    .eq("pipeline_id", id)
    .eq("is_archived", false)
    .order("position", { ascending: true });
  if (erroEtapas) return fail("internal_error", "Não foi possível ler as etapas.", 500, { requestId });
  if (!etapas || etapas.length === 0) return fail("not_found", "Funil não encontrado.", 404, { requestId });

  const { data, error } = await admin.rpc("fn_funil_por_criativo", {
    p_org: orgId,
    p_pipeline: id,
    p_desde: desde.toISOString(),
    p_ate: ate.toISOString(),
  });
  if (error) return fail("internal_error", "Não foi possível montar o funil por criativo. Verifique se o banco está atualizado.", 500, { requestId });

  return ok({ janela: { desde: desde.toISOString(), ate: ate.toISOString() }, etapas, ...(data as Record<string, unknown>) }, { requestId });
}
