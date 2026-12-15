/**
 * O consumidor do bloco Pixel do construtor (fork do Giovane).
 *
 * O bloco grava `followup.pixel` no `event_log` (`lib/followup/blocos-de-efeito.ts`);
 * aqui o evento padrão escolhido vai à Meta pelo MESMO envio das regras de etapa
 * (`processarConversao`): só para quem veio de anúncio da Meta, uma vez por lead e
 * por bloco (a chave `MetaEtapa:<chave do bloco>` no livro-razão), e com nova
 * tentativa quando a Meta não responde.
 *
 * O reenvio pela tela (`ad_conversion.retry_requested`) cai no consumidor das
 * etapas, que lê o retrato gravado no primeiro envio.
 */
import { z } from "zod";

import type { EventHandler, EventRow, HandlerResult } from "@/lib/event-log/dispatcher";
import { EVENTOS_DO_PIXEL } from "@/lib/followup/vocabulario";

import { processarConversao } from "./envio.handler";

const KEY = "conversoes.pixel_do_fluxo";

const payloadSchema = z.object({
  chave: z.uuid(),
  evento_meta: z.enum(EVENTOS_DO_PIXEL as [string, ...string[]]),
});

async function handle(row: EventRow): Promise<HandlerResult> {
  const p = payloadSchema.safeParse(row.payload);
  if (!row.entity_id || !p.success || !row.created_at) {
    return { consumer_key: KEY, status: "skipped", detail: "evento_do_pixel_invalido" };
  }
  try {
    const r = await processarConversao(row, {
      ocorridoEm: row.created_at,
      evento: `MetaEtapa:${p.data.chave}`,
      eventoMeta: p.data.evento_meta,
    });
    return { ...r, consumer_key: KEY };
  } catch {
    return {
      consumer_key: KEY,
      status: "retry",
      retry_at: new Date(Date.now() + 300_000).toISOString(),
      detail: "Não foi possível enviar o evento do Pixel à Meta. Nova tentativa agendada.",
    };
  }
}

export const pixelDoFluxoHandler: EventHandler = {
  key: KEY,
  naOrgParada: "pula",
  events: ["followup.pixel"],
  handle,
};
