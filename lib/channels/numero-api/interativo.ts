/**
 * Mensagens interativas pelo número da API do fornecedor (fork do Giovane):
 * menu (lista), carrossel e botão PIX — os blocos do construtor para o x1 de info.
 *
 * Fora do caminho do turno de propósito: o envio do agente só conhece texto e
 * mídia. O eco (`messages.sent`) que o fornecedor devolve é o que grava a
 * mensagem na conversa (`dapi/webhook.ts` → eco de saída), como qualquer envio
 * feito pela API. A resposta do lead a um menu chega como texto com o TÍTULO da
 * opção escolhida — é por ele que o bloco "Resposta (texto)" roteia.
 *
 * Só números conectados pela API do fornecedor; outro canal recusa com motivo.
 */
import type { SupabaseClient } from "@supabase/supabase-js";

import { CHANNEL_PROVIDER_DAPI } from "../capabilities";
import { dapiCredsForSession, dapiRequest } from "../dapi/credentials";

export type MensagemInterativa =
  | {
      tipo: "menu";
      texto: string;
      botao: string;
      titulo?: string;
      rodape?: string;
      opcoes: ReadonlyArray<{ id: string; titulo: string; descricao?: string }>;
    }
  | {
      tipo: "carrossel";
      texto: string;
      cards: ReadonlyArray<{
        midia_url: string;
        tipo_midia: "image" | "video";
        texto: string;
        botoes: ReadonlyArray<{ tipo: "url" | "quick_reply"; titulo: string; url?: string; id?: string }>;
      }>;
    }
  | { tipo: "pix"; texto: string; chave: string; valor?: number; nome_botao?: string };

/** Corpo e rota da chamada. Puro. */
export function planoInterativo(sessionId: string, to: string, m: MensagemInterativa): { path: string; body: Record<string, unknown> } {
  switch (m.tipo) {
    case "menu":
      return {
        path: "/api/v1/interactive/send/list",
        body: {
          sessionId,
          to,
          ...(m.titulo ? { title: m.titulo } : {}),
          description: m.texto,
          buttonText: m.botao,
          ...(m.rodape ? { footerText: m.rodape } : {}),
          sections: [
            {
              title: m.titulo || m.botao,
              rows: m.opcoes.map((o) => ({ rowId: o.id, title: o.titulo, ...(o.descricao ? { description: o.descricao } : {}) })),
            },
          ],
        },
      };
    case "carrossel":
      return {
        path: "/api/v1/interactive/send/carousel",
        body: {
          sessionId,
          to,
          body: m.texto,
          cards: m.cards.map((c, i) => ({
            header: { type: c.tipo_midia, media: c.midia_url },
            body: c.texto,
            buttons: c.botoes.map((b, j) =>
              b.tipo === "url" ? { type: "url", title: b.titulo, url: b.url } : { type: "quick_reply", title: b.titulo, id: b.id || `c${i}b${j}` },
            ),
          })),
        },
      };
    case "pix":
      return {
        path: "/api/v1/interactive/send/pix",
        body: {
          sessionId,
          to,
          ...(m.texto ? { content: m.texto } : {}),
          pixKey: m.chave,
          ...(typeof m.valor === "number" && m.valor > 0 ? { pixAmount: m.valor } : {}),
          ...(m.nome_botao ? { pixName: m.nome_botao } : {}),
        },
      };
  }
}

export type DesfechoDoInterativo = { enviado: true } | { enviado: false; motivo: string };

/** Envia pela conexão da conversa. Recusa (sem lançar) quando o canal não é o da API. LANÇA em falha de rede/fornecedor. */
export async function enviarInterativoPelaApi(
  admin: SupabaseClient,
  input: { organizationId: string; channelSessionId: string; telefone: string; mensagem: MensagemInterativa },
): Promise<DesfechoDoInterativo> {
  const { data: canal, error } = await admin
    .from("channel_sessions")
    .select("provider, dapi_session_id, archived_at")
    .eq("organization_id", input.organizationId)
    .eq("id", input.channelSessionId)
    .maybeSingle();
  if (error) throw new Error(error.message);
  const c = canal as { provider?: string; dapi_session_id?: string | null; archived_at?: string | null } | null;
  if (!c || c.archived_at) return { enviado: false, motivo: "canal_inexistente" };
  if (c.provider !== CHANNEL_PROVIDER_DAPI || !c.dapi_session_id) return { enviado: false, motivo: "canal_sem_mensagem_interativa" };

  const creds = await dapiCredsForSession(admin, { organizationId: input.organizationId, sessionId: c.dapi_session_id });
  if (!creds) return { enviado: false, motivo: "canal_sem_chave" };
  const to = input.telefone.replace(/\D/g, "");
  if (!to) return { enviado: false, motivo: "contato_sem_telefone" };

  const plano = planoInterativo(creds.sessionId, to, input.mensagem);
  await dapiRequest(creds.apiKey, "POST", plano.path, plano.body);
  return { enviado: true };
}
