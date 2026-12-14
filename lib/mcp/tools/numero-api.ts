/**
 * crm_connect_api_number — conectar um número pela API do fornecedor por comando (fork do Giovane).
 *
 * É o mesmo gesto da tela Conexões › Números pela API (`conectarNumeroApi`), agora
 * alcançável por quem tem a chave de integração: o comando único que leva o número
 * do aquecimento para a venda ("conecta, já na oferta certa"). Sem QR Code: o número
 * já está pareado no painel do fornecedor.
 *
 * Só administrador, só fora do turno do agente (`apenasHumano` no catálogo): conectar
 * tira o número de quem o recebia antes. A chave e o segredo nunca vão para a
 * auditoria (`redigirParaAuditoria`) nem voltam na resposta.
 */
import { z } from "zod";

import { ApiError } from "@/lib/api/types";
import { audit } from "@/lib/audit";
import { conectarNumeroApi } from "@/lib/channels/numero-api/connect";
import { basePublicaConfiguradaDaInstalacao } from "@/lib/webhooks/url-publica";

import type { McpToolDefinition } from "../types";

const conectarShape = {
  session_id: z.string().trim().min(1).max(200),
  api_key: z.string().trim().min(10).max(500),
  signing_secret: z.string().trim().min(16).max(500),
  assumir_entrega: z.literal(true),
  pipeline_id: z.string().uuid().nullish(),
};

/** Chave e segredo saem do registro: o log guarda o que foi feito, nunca a credencial. */
function semCredenciais(args: Record<string, unknown>): Record<string, unknown> {
  const { api_key: _chave, signing_secret: _segredo, ...resto } = args;
  return resto;
}

export const crmConnectApiNumber: McpToolDefinition<typeof conectarShape> = {
  name: "crm_connect_api_number",
  description:
    "Conecta um número de WhatsApp já pareado no painel do fornecedor da API (sem QR Code). Recebe `session_id`, " +
    "`api_key` (a chave secreta da conta), `signing_secret` (whsec_ das assinaturas) e, opcional, `pipeline_id`: a oferta " +
    "em que as conversas do número vão cair. `assumir_entrega: true` é obrigatório: o número deixa de entregar as mensagens " +
    "para o sistema que as recebia antes. Devolve o `channel_session_id` criado ou reativado.",
  inputSchema: conectarShape,
  category: "write",
  requiresRole: "admin",
  requiresScope: "mcp:write",
  redigirParaAuditoria: semCredenciais,
  handler: async (input, ctx) => {
    // Sem requisição para olhar o Origin: só a base configurada da instalação serve de endereço de entrega.
    const base = basePublicaConfiguradaDaInstalacao({ aceitarMaquinaLocal: false });
    if (!base) {
      throw new ApiError(
        422,
        "validation_failed",
        undefined,
        ctx.requestId,
        "A instalação não tem endereço público configurado (NEXT_PUBLIC_APP_URL); o fornecedor não teria para onde entregar.",
      );
    }
    const resultado = await conectarNumeroApi(ctx.supabase, {
      organizationId: ctx.organizationId,
      sessionId: input.session_id,
      apiKey: input.api_key,
      segredoDeAssinatura: input.signing_secret,
      assumirEntrega: input.assumir_entrega,
      webhookUrlBase: base,
      userId: ctx.actor.type === "user" ? ctx.actor.id : null,
      requestId: ctx.requestId,
      pipelineId: input.pipeline_id ?? null,
    });
    if (!resultado.ok) {
      const codigo = resultado.status === 409 ? "state_conflict" : resultado.status >= 500 ? "internal_error" : "validation_failed";
      throw new ApiError(resultado.status, codigo, undefined, ctx.requestId, resultado.reason);
    }
    void audit({
      action: "channel.connected",
      actorUserId: ctx.actor.type === "user" ? ctx.actor.id : null,
      actorApiTokenId: ctx.apiTokenId,
      organizationId: ctx.organizationId,
      resourceType: "channel_session",
      resourceId: resultado.channelSessionId,
      requestId: ctx.requestId,
      metadata: { canal: "numero_api", session_id: input.session_id, entry_pipeline_id: input.pipeline_id ?? null, via: "mcp" },
    });
    return {
      connected: true,
      channel_session_id: resultado.channelSessionId,
      phone_number: resultado.phoneNumber,
      pipeline_id: input.pipeline_id ?? null,
    };
  },
};
