/**
 * Entrada da D-API — módulo PURO: assinatura e tradução do envelope.
 *
 * A D-API manda o próprio formato (`event`, `sessionId`, `data`). Em vez de uma
 * ingestão nova, o evento é TRADUZIDO para os eventos que a ingestão do canal
 * oficial já grava (`../meta/webhook.ts`): contato, conversa, mensagem, mídia,
 * atribuição de anúncio e despacho do agente saem do mesmo caminho testado.
 *
 * Formato documentado em `docs/giovane/d-api-referencia.md`.
 */
import { createHmac, timingSafeEqual } from "node:crypto";

import type { InboundMessageEvent, MessageStatusEvent, OutboundEchoEvent } from "../meta/webhook";

export const HEADER_ASSINATURA_DAPI = "x-dapi-signature";

/** HMAC-SHA256 do corpo CRU, em hex (painel da D-API › Integrações › Webhooks). */
export function verifyDapiSignature(rawBody: string, header: string | null, secret: string): boolean {
  if (!header) return false;
  const esperado = createHmac("sha256", secret).update(rawBody, "utf8").digest("hex");
  const recebido = header.trim().toLowerCase();
  return recebido.length === esperado.length && timingSafeEqual(Buffer.from(recebido), Buffer.from(esperado));
}

type DapiEvento = InboundMessageEvent | OutboundEchoEvent | MessageStatusEvent;

const TIPOS_DO_CRM = new Set(["text", "image", "video", "audio", "document", "sticker", "location", "contact", "reaction"]);

const obj = (v: unknown): Record<string, unknown> | null =>
  v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : null;
const str = (v: unknown): string | null => (typeof v === "string" && v.length > 0 ? v : null);
/** Telefone do JID. `@lid` (identidade sem número) não vira telefone: devolve vazio. */
const digitos = (jid: unknown): string => {
  const j = str(jid) ?? "";
  return /@(s\.whatsapp\.net|c\.us)$/.test(j) ? (j.split("@")[0] ?? "").replace(/\D/g, "") : "";
};

/** Respostas a lista/botão chegam como texto, como no canal oficial; o resto fora do vocabulário também. */
function tipoNoCrm(tipo: string): { type: string; rawType?: string } {
  return TIPOS_DO_CRM.has(tipo) ? { type: tipo } : { type: "text", rawType: tipo };
}

/** O anúncio de origem (CTWA), no formato que `extrairAtribuicaoMeta` lê. */
function referralDoAnuncio(contexto: Record<string, unknown> | null): unknown {
  const anuncio = obj(contexto?.external_ad_reply);
  if (!anuncio) return undefined;
  return { source_type: "ad", ...anuncio, headline: anuncio.headline ?? anuncio.title };
}

/**
 * A ingestão grava `media_url = "meta-media:<id>"`; aqui o `id` é o link estável
 * `media_url` da D-API, que o `fetchInboundMedia` do adapter baixa. Sem esse link
 * não há como baixar (a URL do WhatsApp em `media_data.url` vem cifrada).
 */
function midia(data: Record<string, unknown>) {
  const m = obj(data.media_data);
  const url = str(data.media_url);
  if (!url) return null;
  return {
    id: url,
    url,
    mime: str(m?.mimetype),
    voice: m?.is_ptt === true,
    filename: str(m?.filename),
  };
}

/**
 * Envelope → eventos que a ingestão grava. Lista vazia = evento que o CRM não
 * usa (presença, grupo, etiqueta...), respondido 200 para a D-API não reentregar.
 * Grupos ficam fora da v1 (`groups: "none"`).
 */
export function parseDapiWebhook(envelope: unknown): DapiEvento[] {
  const e = obj(envelope);
  const sessionId = str(e?.sessionId);
  const data = obj(e?.data);
  if (!e || !sessionId || !data) return [];
  const evento = str(e.event);

  if (evento === "message.delivered" || evento === "message.read") {
    const id = str(data.message_id);
    if (!id) return [];
    return [{
      kind: "message_status",
      wabaId: sessionId,
      phoneNumberId: sessionId,
      externalId: id,
      status: evento === "message.read" ? "read" : "delivered",
      recipient: digitos(data.remote_jid) || null,
      errorCode: null,
      errorTitle: null,
    }];
  }

  if (evento !== "messages.received" && evento !== "messages.sent") return [];
  if (data.is_group === true) return [];
  const id = str(data.id);
  const tipo = str(data.type);
  // Edição chega como mensagem nova com outro tipo; a v1 não reescreve a mensagem antiga.
  if (!id || !tipo || tipo === "edited_message") return [];

  const { type, rawType } = tipoNoCrm(tipo);
  const sentAt = new Date(typeof data.timestamp === "number" ? data.timestamp : Date.now());
  const legenda = str(obj(data.media_data)?.caption);
  const texto = str(data.message) ?? legenda;
  const comum = { wabaId: sessionId, phoneNumberId: sessionId, externalId: id, sentAt, type, ...(rawType ? { rawType } : {}), text: texto, media: midia(data) };

  // `fromMe`: saiu do nosso número (pelo CRM ou pelo celular). O eco do que o
  // CRM enviou é reconhecido pelo id e não duplica (unique de external_id).
  if (data.fromMe === true) {
    const para = digitos(obj(data.to)?.jid);
    return para ? [{ kind: "outbound_echo", ...comum, to: para }] : [];
  }

  const de = digitos(obj(data.from)?.jid);
  if (!de) return [];
  return [{
    kind: "inbound_message",
    ...comum,
    from: de,
    profileName: str(data.from_name) ?? str(obj(data.from)?.name),
    referral: referralDoAnuncio(obj(data.context_info)),
  }];
}
