/**
 * O EVENTO "NÚMERO CONECTADO" (fork do Giovane) — a ponte entre a conexão do
 * número pela API do fornecedor e o motor de automação.
 *
 * Existe para o comando único do número: quando o número passa a entregar para
 * o CRM (pela tela ou pelo comando MCP), uma regra com webhook de saída avisa a
 * Dashfull, que liga a presell daquele número. Sem o evento, a Dashfull só
 * saberia perguntando.
 *
 * INSERT direto em `event_log`, como `lib/voip/evento-de-ligacao-perdida.ts`:
 * status `pending` (o default), que é o que o dreno do motor enxerga.
 *
 * NUNCA lança: o número já está conectado quando isto roda; perder o aviso é
 * ruim, devolver erro de uma conexão que deu certo é pior.
 */
import type { SupabaseClient } from "@supabase/supabase-js";

import { logger } from "@/lib/logger";
import type { GatilhoDeAutomacao } from "@/lib/schemas/webhooks";

export const EVENTO_NUMERO_CONECTADO = "channel.connected" satisfies GatilhoDeAutomacao;

export interface NumeroConectado {
  organizationId: string;
  channelSessionId: string;
  sessionId: string;
  phoneNumber: string | null;
  /** A oferta (funil de entrada) escolhida nesta conexão; `null` = nenhuma escolhida agora. */
  pipelineId: string | null;
  /** Já estava conectado antes e voltou (linha reaproveitada). */
  reconectado: boolean;
}

/** Publica `channel.connected`. Devolve `true` quando a linha foi gravada. */
export async function publicarNumeroConectado(admin: SupabaseClient, n: NumeroConectado): Promise<boolean> {
  try {
    const { error } = await admin.from("event_log").insert({
      organization_id: n.organizationId,
      event_type: EVENTO_NUMERO_CONECTADO,
      entity_kind: "channel_session",
      entity_id: n.channelSessionId,
      payload: {
        channel_session_id: n.channelSessionId,
        canal: "numero_api",
        session_id: n.sessionId,
        phone_number: n.phoneNumber,
        pipeline_id: n.pipelineId,
        reconectado: n.reconectado,
      },
    });
    if (error) {
      logger.warn("[numero-api] número conectado, mas o aviso não foi publicado", {
        organization_id: n.organizationId,
        channel_session_id: n.channelSessionId,
        error: error.message,
      });
      return false;
    }
    return true;
  } catch (err) {
    logger.warn("[numero-api] número conectado, mas o aviso não foi publicado", {
      organization_id: n.organizationId,
      channel_session_id: n.channelSessionId,
      error: err instanceof Error ? err.message : String(err),
    });
    return false;
  }
}
