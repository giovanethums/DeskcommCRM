/**
 * Blocos de efeito do construtor (fork do Giovane): Distribuidor, Notificar
 * equipe, Venda aprovada, Pixel e Conexão de fluxo.
 *
 * Nenhum deles inventa régua própria — cada um chama a porta que o produto já
 * usa para o mesmo gesto:
 *  - Distribuidor → ação `assign_owner` da automação (dono do negócio, carteira
 *    e conversas) ou `fn_conversation_assign` quando o contato não tem negócio;
 *  - Notificar equipe → ação `notify_team` (o número da equipe de Avisos);
 *  - Venda aprovada → `updateLeadHandler` (valor) + `moveLeadHandler` (etapa de
 *    ganho). O ganho dispara o que já existe: conversão de compra, automações;
 *  - Pixel → evento `followup.pixel` no `event_log`, consumido por
 *    `lib/conversoes/pixel-do-fluxo.handler.ts`, que usa o envio da Meta de sempre
 *    (com nova tentativa quando a Meta não responde);
 *  - Conexão de fluxo → `enrollFollowupFlow`, a mesma inscrição do botão.
 *
 * Quem chama é o engine, só no passo novo (fora do replay) — a trava contra
 * repetir é o evento do passo. Falha aqui não reverte o avanço: o engine registra.
 */
import type { SupabaseClient } from "@supabase/supabase-js";

import { moveLeadHandler, updateLeadHandler } from "@/app/api/v1/leads/_handler";
import type { HandlerCtx } from "@/lib/api/handlers/types";
import { getAction } from "@/lib/automation/actions";
// Efeito de import: registram as ações no MESMO mapa que o motor de automação usa.
import "@/lib/automation/actions/assign-owner";
import "@/lib/automation/actions/notify-team";
import { renderTemplate } from "@/lib/automation/template";
import { enviarInterativoPelaApi, type MensagemInterativa } from "@/lib/channels/numero-api/interativo";
import { conferirVinculoDoDestino } from "@/lib/automation/vinculo-do-destino";
import type { EventRow } from "@/lib/event-log/dispatcher";
import { logger } from "@/lib/logger";
import { inicioDoDia } from "@/lib/notifications/push-de-venda";

import { enrollFollowupFlow } from "./enroll";
import type { FlowNode } from "./graph-schema";

export const EVENTO_DISTRIBUIDO = "distribuido";
export const EVENTO_PIXEL_DO_FLUXO = "followup.pixel";

type NoDeEfeito = Extract<
  FlowNode,
  { type: "distribute" | "notify_team" | "sale_approved" | "pixel" | "menu" | "carousel" | "pix_button" }
>;

export interface ItemDoBloco {
  organization_id: string;
  contact_id: string;
  conversation_id: string | null;
  lead_id: string | null;
  enrollment_id: string;
  /** A chave do passo (`nó:passo`), para o registro do bloco não duplicar. */
  idem_key: string;
  node: NoDeEfeito;
}

// ── puro ─────────────────────────────────────────────────────────────────────

/**
 * Quem recebe o próximo lead: o atendente mais ATRASADO em relação à parte dele
 * no dia (peso / total × leads do dia, contando este). Empate: a ordem da lista.
 * Determinístico — o mesmo dia e as mesmas contagens dão a mesma pessoa.
 */
export function escolherAtendente(
  atendentes: ReadonlyArray<{ user_id: string; peso: number }>,
  contagemDoDia: Readonly<Record<string, number>>,
): string | null {
  const validos = atendentes.filter((a) => a.user_id && a.peso > 0);
  if (validos.length === 0) return null;
  const total = validos.reduce((s, a) => s + a.peso, 0);
  const jaDistribuidos = validos.reduce((s, a) => s + (contagemDoDia[a.user_id] ?? 0), 0);
  let escolhido: string | null = null;
  let maiorAtraso = -Infinity;
  for (const a of validos) {
    const alvo = (a.peso / total) * (jaDistribuidos + 1);
    const atraso = alvo - (contagemDoDia[a.user_id] ?? 0);
    if (atraso > maiorAtraso + 1e-9) {
      maiorAtraso = atraso;
      escolhido = a.user_id;
    }
  }
  return escolhido;
}

/** "197", "197,90", "1.234,56", "1234.56", "R$ 97" → centavos. Vazio ou inválido → null. */
export function valorEmCentavos(texto: string): number | null {
  const limpo = texto.replace(/[^\d,.-]/g, "").trim();
  if (!limpo || limpo.startsWith("-")) return null;
  let normal = limpo;
  if (limpo.includes(",")) normal = limpo.replace(/\./g, "").replace(",", ".");
  else if ((limpo.match(/\./g) ?? []).length > 1) normal = limpo.replace(/\./g, "");
  const n = Number(normal);
  if (!Number.isFinite(n) || n < 0) return null;
  return Math.round(n * 100);
}

// ── leitura comum ────────────────────────────────────────────────────────────

/** O negócio da inscrição; sem vínculo, o mais recente do contato. */
async function negocioDoItem(
  admin: SupabaseClient,
  item: Pick<ItemDoBloco, "organization_id" | "contact_id" | "lead_id">,
): Promise<Record<string, unknown> | null> {
  let q = admin.from("crm_leads").select("*").eq("organization_id", item.organization_id);
  q = item.lead_id ? q.eq("id", item.lead_id) : q.eq("contact_id", item.contact_id);
  const { data, error } = await q.order("updated_at", { ascending: false }).limit(1).maybeSingle();
  if (error) throw new Error(error.message);
  return (data as Record<string, unknown> | null) ?? null;
}

async function contatoDoItem(admin: SupabaseClient, item: Pick<ItemDoBloco, "organization_id" | "contact_id">) {
  const { data } = await admin
    .from("contacts")
    .select("*")
    .eq("organization_id", item.organization_id)
    .eq("id", item.contact_id)
    .maybeSingle();
  return (data as Record<string, unknown> | null) ?? null;
}

function ctxDaAcao(admin: SupabaseClient, item: ItemDoBloco, context: Record<string, unknown>) {
  return {
    admin,
    organizationId: item.organization_id,
    // Fluxo não é regra de automação: sem `ruleId` (o anti-laço do motor olha `caused_by_rule`).
    ruleId: "",
    ruleName: item.node.label,
    event: {} as EventRow,
    context,
    requestId: `followup:${item.enrollment_id}`,
  };
}

function ctxDoHandler(item: Pick<ItemDoBloco, "organization_id" | "enrollment_id">): HandlerCtx {
  return {
    organization_id: item.organization_id,
    actor: { type: "webhook_source", id: `followup:${item.enrollment_id}` },
    requestId: `followup:${item.enrollment_id}`,
  };
}

// ── Distribuidor ─────────────────────────────────────────────────────────────

async function distribuir(admin: SupabaseClient, item: ItemDoBloco & { node: Extract<FlowNode, { type: "distribute" }> }) {
  const { data: org } = await admin.from("organizations").select("timezone").eq("id", item.organization_id).maybeSingle();
  const desde = inicioDoDia(new Date(), (org as { timezone?: string | null } | null)?.timezone).toISOString();

  // Só quem ainda pode atender entra na conta (saiu da empresa ou virou leitor: fora).
  const aptos: Array<{ user_id: string; peso: number }> = [];
  for (const a of item.node.config.atendentes) {
    if (!a.user_id) continue;
    const v = await conferirVinculoDoDestino(admin, item.organization_id, a.user_id);
    if (v.ok) aptos.push(a);
  }

  const { data: eventos, error } = await admin
    .from("followup_enrollment_events")
    .select("payload")
    .eq("organization_id", item.organization_id)
    .eq("event_type", EVENTO_DISTRIBUIDO)
    .eq("node_id", item.node.id)
    .gte("created_at", desde)
    .limit(10_000);
  if (error) throw new Error(error.message);
  const contagem: Record<string, number> = {};
  for (const e of (eventos as Array<{ payload: { user_id?: unknown } }> | null) ?? []) {
    const u = e.payload?.user_id;
    if (typeof u === "string") contagem[u] = (contagem[u] ?? 0) + 1;
  }

  const userId = escolherAtendente(aptos, contagem);
  if (!userId) {
    logger.warn("followup_distribute_sem_atendente", { organization_id: item.organization_id, enrollment_id: item.enrollment_id });
    return;
  }

  const lead = await negocioDoItem(admin, item);
  if (lead) {
    const acao = getAction("assign_owner");
    if (!acao) throw new Error("assign_owner_nao_registrada");
    // contato + conversas: o lead inteiro passa a ser do atendente (carteira e conversas abertas).
    const r = await acao.execute(ctxDaAcao(admin, item, { lead }), { user_id: userId, contato: true, conversas: true });
    if (r.status === "failed") throw new Error(r.error ?? "assign_owner_failed");
  } else if (item.conversation_id) {
    const { error: e2 } = await admin.rpc("fn_conversation_assign", {
      p_organization_id: item.organization_id,
      p_conversation_id: item.conversation_id,
      p_to_user_id: userId,
      p_reason: "routing",
    });
    if (e2) throw new Error(e2.message);
  }

  // O registro é a contagem do dia (e o que a tela de métricas lê por atendente).
  const { error: e3 } = await admin.from("followup_enrollment_events").insert({
    organization_id: item.organization_id,
    enrollment_id: item.enrollment_id,
    node_id: item.node.id,
    event_type: EVENTO_DISTRIBUIDO,
    payload: { user_id: userId },
    idempotency_key: `${item.idem_key}:${EVENTO_DISTRIBUIDO}`,
  });
  if (e3 && e3.code !== "23505") throw new Error(e3.message);
}

// ── Notificar equipe ─────────────────────────────────────────────────────────

async function notificar(admin: SupabaseClient, item: ItemDoBloco) {
  const lead = await negocioDoItem(admin, item);
  if (!lead) return; // sem negócio a ação não tem resumo a mandar
  const contato = await contatoDoItem(admin, item);
  const acao = getAction("notify_team");
  if (!acao) throw new Error("notify_team_nao_registrada");
  const r = await acao.execute(ctxDaAcao(admin, item, { lead, ...(contato ? { contact: contato } : {}) }), {});
  if (r.status === "failed") throw new Error(String(r.error ?? (r.detail as { reason?: string } | undefined)?.reason ?? "notify_team_failed"));
}

// ── Venda aprovada ───────────────────────────────────────────────────────────

async function aprovarVenda(admin: SupabaseClient, item: ItemDoBloco & { node: Extract<FlowNode, { type: "sale_approved" }> }) {
  const lead = await negocioDoItem(admin, item);
  if (!lead) {
    logger.warn("followup_sale_approved_sem_negocio", { organization_id: item.organization_id, enrollment_id: item.enrollment_id });
    return;
  }
  const leadId = lead.id as string;
  const ctx = ctxDoHandler(item);

  if (item.node.config.valor.trim()) {
    const contato = await contatoDoItem(admin, item);
    const cents = valorEmCentavos(renderTemplate(item.node.config.valor, { lead, contact: contato ?? {} }));
    if (cents !== null) await updateLeadHandler(admin, ctx, leadId, { value_cents: cents });
  }

  if (lead.status === "won") return; // já ganho: não move de novo
  const { data: etapa, error } = await admin
    .from("crm_stages")
    .select("id")
    .eq("organization_id", item.organization_id)
    .eq("pipeline_id", lead.pipeline_id as string)
    .eq("is_won", true)
    .eq("is_archived", false)
    .order("position", { ascending: true })
    .limit(1)
    .maybeSingle();
  if (error) throw new Error(error.message);
  if (!etapa) throw new Error("funil_sem_etapa_de_ganho");
  await moveLeadHandler(admin, ctx, leadId, { to_stage_id: (etapa as { id: string }).id });
}

// ── Pixel ────────────────────────────────────────────────────────────────────

async function pixel(admin: SupabaseClient, item: ItemDoBloco & { node: Extract<FlowNode, { type: "pixel" }> }) {
  const lead = await negocioDoItem(admin, item);
  if (!lead) return; // a conversão é do negócio
  const { error } = await admin.from("event_log").insert({
    organization_id: item.organization_id,
    event_type: EVENTO_PIXEL_DO_FLUXO,
    entity_kind: "lead",
    entity_id: lead.id as string,
    payload: { lead_id: lead.id, chave: item.node.config.chave, evento_meta: item.node.config.evento },
  });
  if (error) throw new Error(error.message);
}

// ── Menu, Carrossel, Botão PIX ───────────────────────────────────────────────

/** A mensagem interativa do bloco, com `{{variável}}` resolvida nos textos. Pura. */
export function mensagemDoBloco(
  node: Extract<FlowNode, { type: "menu" | "carousel" | "pix_button" }>,
  contexto: Record<string, unknown>,
): MensagemInterativa {
  const r = (t: string) => renderTemplate(t, contexto);
  switch (node.type) {
    case "menu":
      return {
        tipo: "menu",
        texto: r(node.config.texto),
        botao: node.config.botao,
        ...(node.config.titulo ? { titulo: r(node.config.titulo) } : {}),
        opcoes: node.config.opcoes.map((o) => ({ id: o.id, titulo: o.titulo, ...(o.descricao ? { descricao: o.descricao } : {}) })),
      };
    case "carousel":
      return {
        tipo: "carrossel",
        texto: r(node.config.texto),
        cards: node.config.cards.map((c) => ({
          midia_url: c.midia_url,
          tipo_midia: c.tipo_midia,
          texto: r(c.texto),
          botoes: c.botoes.map((b) => ({ tipo: b.tipo, titulo: b.titulo, ...(b.url ? { url: r(b.url) } : {}) })),
        })),
      };
    case "pix_button": {
      const cents = node.config.valor ? valorEmCentavos(r(node.config.valor)) : null;
      return {
        tipo: "pix",
        texto: r(node.config.texto),
        chave: node.config.chave.trim(),
        ...(cents ? { valor: cents / 100 } : {}),
        ...(node.config.nome_botao ? { nome_botao: node.config.nome_botao } : {}),
      };
    }
  }
}

async function enviarInterativo(admin: SupabaseClient, item: ItemDoBloco & { node: Extract<FlowNode, { type: "menu" | "carousel" | "pix_button" }> }) {
  const contato = await contatoDoItem(admin, item);
  // Contato bloqueado ou anonimizado não recebe nada do fluxo.
  if (!contato || contato.is_blocked === true || contato.is_anonymized === true) return;

  type Conversa = { id: string; channel_session_id: string | null };
  let q = admin.from("conversations").select("id, channel_session_id").eq("organization_id", item.organization_id);
  q = item.conversation_id ? q.eq("id", item.conversation_id) : q.eq("contact_id", item.contact_id).not("status", "in", "(closed,archived)");
  const { data, error } = await q.order("last_message_at", { ascending: false, nullsFirst: false }).limit(1).maybeSingle();
  if (error) throw new Error(error.message);
  const conversa = (data as Conversa | null) ?? null;
  if (!conversa?.channel_session_id) throw new Error("sem_conversa_com_numero");

  const lead = await negocioDoItem(admin, item);
  const r = await enviarInterativoPelaApi(admin, {
    organizationId: item.organization_id,
    channelSessionId: conversa.channel_session_id,
    telefone: String(contato.phone_number ?? ""),
    mensagem: mensagemDoBloco(item.node, { lead: lead ?? {}, contact: contato }),
  });
  if (!r.enviado) throw new Error(r.motivo);
}

// ── despacho ─────────────────────────────────────────────────────────────────

export async function executarBlocoDeEfeito(admin: SupabaseClient, item: ItemDoBloco): Promise<void> {
  const node = item.node;
  switch (node.type) {
    case "distribute":
      return distribuir(admin, { ...item, node });
    case "notify_team":
      return notificar(admin, item);
    case "sale_approved":
      return aprovarVenda(admin, { ...item, node });
    case "pixel":
      return pixel(admin, { ...item, node });
    case "menu":
    case "carousel":
    case "pix_button":
      return enviarInterativo(admin, { ...item, node });
  }
}

/**
 * Conexão de fluxo: inscreve o contato no outro fluxo. Roda DEPOIS de o engine
 * gravar o fim desta inscrição — o contato só pode ter uma inscrição viva.
 */
export async function saltarParaOutroFluxo(
  admin: SupabaseClient,
  item: { organization_id: string; contact_id: string; enrollment_id: string; config: Extract<FlowNode, { type: "flow_jump" }>["config"] },
): Promise<void> {
  if (!item.config.flow_pointer_id) return;
  const r = await enrollFollowupFlow(admin, {
    organizationId: item.organization_id,
    pointerId: item.config.flow_pointer_id,
    contactId: item.contact_id,
    actorUserId: null,
    requestId: `followup:${item.enrollment_id}`,
  });
  if (!r.ok) throw new Error(`${r.code}: ${r.message}`);
}
