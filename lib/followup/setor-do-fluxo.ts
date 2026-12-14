/**
 * Bloco Departamento do construtor (fork do Giovane): põe a conversa no setor.
 *
 * Não faz `update` em `conversations`: chama `definirSetorDaConversa`, a MESMA
 * régua da rota humana, da IA e da automação (organização, conversa encerrada,
 * precedência do setor escolhido à mão, auditoria e pedido de distribuição).
 *
 * A conversa é a da inscrição; sem ela, a aberta mais recente do contato.
 */
import type { SupabaseClient } from "@supabase/supabase-js";

import { definirSetorDaConversa } from "@/lib/atendimento/setor-da-conversa";
import { logger } from "@/lib/logger";

import type { FlowNode } from "./graph-schema";

export async function definirSetorDoFluxo(
  admin: SupabaseClient,
  item: {
    organization_id: string;
    contact_id: string;
    conversation_id: string | null;
    enrollment_id: string;
    config: Extract<FlowNode, { type: "set_sector" }>["config"];
  },
): Promise<void> {
  if (!item.config.sector_id) return;
  let conversaId = item.conversation_id;
  if (!conversaId) {
    const { data, error } = await admin
      .from("conversations")
      .select("id")
      .eq("organization_id", item.organization_id)
      .eq("contact_id", item.contact_id)
      .not("status", "in", "(closed,archived)")
      .order("last_message_at", { ascending: false, nullsFirst: false })
      .limit(1)
      .maybeSingle();
    if (error) throw new Error(error.message);
    conversaId = (data as { id: string } | null)?.id ?? null;
  }
  if (!conversaId) return; // sem conversa aberta não há o que mandar ao setor

  const r = await definirSetorDaConversa({
    db: admin,
    organizationId: item.organization_id,
    conversationId: conversaId,
    sectorId: item.config.sector_id,
    origem: "automacao",
    sobrescreverSetorManual: item.config.sobrescrever_setor_manual === true,
    ator: { tipo: "automacao", id: `followup:${item.enrollment_id}` },
    requestId: `followup:${item.enrollment_id}`,
  });
  if (!r.ok) {
    logger.warn("followup_set_sector_recusado", {
      organization_id: item.organization_id,
      enrollment_id: item.enrollment_id,
      motivo: r.motivo,
    });
  }
}
