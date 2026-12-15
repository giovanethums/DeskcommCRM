import { requireSupportWrite } from "@/lib/impersonate/support";
import { randomUUID } from "node:crypto";
import type { NextRequest } from "next/server";
import { generateText } from "ai";
import { z } from "zod";

import { ok, fail } from "@/lib/api/wrappers";
import { audit } from "@/lib/audit";
import { requireRole } from "@/lib/auth/require-role";
import { buildModel } from "@/lib/ai/runtime/agent";
import { flowGraphSchema } from "@/lib/followup/graph-schema";
import { MAX_FOLLOWUP_FLOW_NAME, nomeDaCopia } from "@/lib/followup/nome-da-copia";
import { rascunhoDoFluxo } from "@/lib/followup/rascunho";
import { aplicarTraducao, pendenciasDaTraducao, textosParaTraduzir } from "@/lib/followup/tradutor";
import { NOMES_DOS_IDIOMAS, traduzirTextos } from "@/lib/followup/tradutor-ia";
import { cerebroDoFuncionario } from "@/lib/onboarding/quadro-do-passo";
import { createAdminClient } from "@/lib/supabase/admin";

/**
 * POST /api/v1/ai/followup-flows/:id/traduzir — cópia do fluxo em outro idioma
 * e moeda (fork do Giovane), para rodar o mesmo funil em outro país.
 *
 * Cria um fluxo NOVO, em rascunho, com o nome "<origem> (<idioma>)" — o de
 * origem não muda. Os textos que o cliente lê são traduzidos pela IA do agente
 * padrão da organização (a mesma chave do turno); os preços são trocados pela
 * tabela enviada, não por câmbio. Devolve as pendências (PIX fora do Brasil,
 * modelo aprovado, arquivos) para alguém resolver antes de publicar.
 *
 * Gerente para cima (mesmo papel do duplicar). Audita `followup_flow.translated`.
 */
export const dynamic = "force-dynamic";
export const maxDuration = 120;

const bodySchema = z.object({
  idioma: z.enum(Object.keys(NOMES_DOS_IDIOMAS) as [string, ...string[]]),
  moeda: z.string().trim().regex(/^[A-Za-z]{3}$/, "Moeda em 3 letras (USD, EUR, MXN...)."),
  precos: z
    .array(z.object({ de: z.string().trim().min(1).max(30), para: z.string().trim().min(1).max(30) }))
    .max(30)
    .default([]),
});

type RouteCtx = { params: Promise<{ id: string }> };

export async function POST(req: NextRequest, ctx: RouteCtx): Promise<Response> {
  const supportDenied = await requireSupportWrite();
  if (supportDenied) return supportDenied;

  const requestId = randomUUID();
  const authz = await requireRole("manager", { requestId, resource: "followup_flows" });
  if (!authz.ok) return authz.response;
  const { id } = await ctx.params;
  if (!z.uuid().safeParse(id).success) return fail("validation_failed", "Fluxo inválido.", 422, { requestId });
  const corpo = bodySchema.safeParse(await req.json().catch(() => null));
  if (!corpo.success) return fail("validation_failed", "Escolha o idioma, a moeda e confira os preços.", 422, { requestId });
  const opcoes = { ...corpo.data, moeda: corpo.data.moeda.toUpperCase() };

  const orgId = authz.org.orgId;
  const admin = createAdminClient();
  const { data: origem, error } = await admin
    .from("followup_flow_pointers")
    .select("id, name, draft_graph, trigger_config, handoff_policy, send_when_assigned, surface, active_version_id")
    .eq("organization_id", orgId)
    .eq("id", id)
    .maybeSingle();
  if (error) return fail("internal_error", "Não foi possível ler o fluxo.", 500, { requestId });
  if (!origem) return fail("not_found", "Fluxo não encontrado.", 404, { requestId });

  const bruto = await rascunhoDoFluxo(admin, origem as { draft_graph: unknown; active_version_id: string | null }, orgId);
  const grafo = flowGraphSchema.safeParse(bruto);
  if (!grafo.success) return fail("validation_failed", "O fluxo tem um bloco que não se pode ler; abra e salve antes de traduzir.", 422, { requestId });

  const cerebro = await cerebroDoFuncionario(admin, orgId);
  if ("erro" in cerebro) {
    return fail("validation_failed", `Para traduzir, a IA precisa estar ligada: ${cerebro.erro}.`, 422, { requestId });
  }

  let resultado: Awaited<ReturnType<typeof traduzirTextos>>;
  try {
    resultado = await traduzirTextos(
      async ({ system, prompt, maxOutputTokens }) =>
        (await generateText({ model: buildModel(cerebro.provider, cerebro.apiKey, cerebro.model), system, prompt, maxOutputTokens })).text,
      textosParaTraduzir(grafo.data, opcoes),
      opcoes.idioma,
    );
  } catch {
    return fail("internal_error", "A IA não conseguiu traduzir agora. Tente de novo.", 502, { requestId });
  }

  const traduzido = aplicarTraducao(grafo.data, opcoes, resultado.traducoes);
  const pendencias = [
    ...pendenciasDaTraducao(grafo.data, opcoes),
    ...resultado.mantidos.map((t) => ({ node_id: "", rotulo: "", motivo: `Ficou em português (a tradução estragava uma variável ou link): "${t.slice(0, 80)}"` })),
  ];

  const { data: nomes } = await admin.from("followup_flow_pointers").select("name").eq("organization_id", orgId);
  const ocupados = (nomes ?? []).map((r) => String((r as { name: string }).name));
  const sufixo = ` (${opcoes.idioma})`;
  const base = `${String(origem.name).slice(0, MAX_FOLLOWUP_FLOW_NAME - sufixo.length).trim()}${sufixo}`;
  const nome = ocupados.includes(base) ? nomeDaCopia(base, ocupados) : base;

  const { data: copia, error: erroCopia } = await admin
    .from("followup_flow_pointers")
    .insert({
      organization_id: orgId,
      name: nome,
      status: "draft",
      draft_graph: traduzido,
      trigger_config: origem.trigger_config,
      handoff_policy: origem.handoff_policy,
      send_when_assigned: origem.send_when_assigned === true,
      surface: origem.surface ?? "followup",
    })
    .select("id, name")
    .single();
  if (erroCopia || !copia) {
    if (erroCopia?.code === "23505") return fail("conflict", "Já existe um fluxo com este nome.", 409, { requestId });
    return fail("internal_error", "Não foi possível criar a cópia traduzida.", 500, { requestId });
  }

  void audit({
    action: "followup_flow.translated",
    actorUserId: authz.user.id,
    organizationId: orgId,
    resourceType: "followup_flow_pointer",
    resourceId: copia.id,
    requestId,
    metadata: { source_pointer_id: id, idioma: opcoes.idioma, moeda: opcoes.moeda, textos: resultado.traducoes.size, pendencias: pendencias.length },
  });

  return ok({ id: copia.id, nome: copia.name, textos_traduzidos: resultado.traducoes.size, pendencias }, { requestId, status: 201 });
}
