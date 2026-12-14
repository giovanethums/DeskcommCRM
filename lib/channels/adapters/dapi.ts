/**
 * Adapter do canal D-API — WhatsApp não oficial hospedado (fork do Giovane).
 *
 * Burro de propósito, como os irmãos: traduz formato e nada mais. Janela, limite
 * e horário vivem na cadeia `before_send` (`docs/doctrine/restricao-de-canal.md`).
 *
 * O `sessionRef` é o `sessionId` da D-API; a chave vem cifrada da sessão
 * (`../dapi/credentials.ts`). Referência das rotas: `docs/giovane/d-api-referencia.md`.
 */
import { createAdminClient } from "@/lib/supabase/admin";
import { MAX_MEDIA_BYTES, MediaTooLargeError, type FetchedMedia } from "@/lib/messaging/media/types";

import { dapiCredsForSession, dapiRequest } from "../dapi/credentials";
import type { ChannelAdapter, ChannelHealth, ChannelTenantScope, OutboundEnvelope, RecipientInput } from "../types";

const NAO_CONFIGURADO = "dapi_not_configured";

/** Rota e corpo de cada tipo de envio. `null` = tipo que este canal ainda não envia. */
export function dapiSendPlan(envelope: OutboundEnvelope): { path: string; body: Record<string, unknown> } | null {
  const m = envelope.media;
  const legenda = m?.caption ? { caption: m.caption } : {};
  switch (envelope.kind) {
    case "text":
      if (!envelope.body?.trim()) return null;
      return { path: "/api/v1/messages/send/text", body: { text: envelope.body } };
    case "image":
      return m ? { path: "/api/v1/messages/send/image", body: { image: m.url, ...legenda } } : null;
    case "video":
      return m ? { path: "/api/v1/messages/send/video", body: { video: m.url, ...legenda } } : null;
    case "audio":
      // Áudio que sai do CRM é nota de voz (bolha de microfone), como no canal por QR.
      return m ? { path: "/api/v1/messages/send/audio", body: { audio: m.url, ptt: true } } : null;
    case "document":
      return m
        ? {
            path: "/api/v1/messages/send/document",
            body: { document: m.url, mimetype: m.mime, ...(m.filename ? { fileName: m.filename } : {}), ...legenda },
          }
        : null;
    case "sticker":
      return m ? { path: "/api/v1/messages/send/sticker", body: { sticker: m.url } } : null;
    default:
      return null;
  }
}

/**
 * O id da mensagem na resposta do envio. A doc da D-API diz que o envio devolve
 * `messageId`, sem mostrar o nível.
 * shortcut: aceita os dois níveis até medir a resposta real no primeiro número de teste.
 */
export function dapiMessageId(resposta: unknown): string | null {
  const r = resposta as { messageId?: unknown; data?: { messageId?: unknown } } | null;
  const id = r?.messageId ?? r?.data?.messageId;
  return typeof id === "string" && id.length > 0 ? id : null;
}

export const dapiAdapter: ChannelAdapter = {
  provider: "dapi",

  resolveRecipient(input: RecipientInput): string | null {
    // Grupos fora da v1 (`groups: "none"`).
    if (input.isGroup) return null;
    const digits = (input.phoneNumber ?? "").replace(/\D/g, "");
    return digits.length > 0 ? digits : null;
  },

  /** `true` sempre: a credencial vive na SESSÃO e este método é síncrono. Quem desiste é `send`. */
  isConfigured(): boolean {
    return true;
  },

  async send(envelope: OutboundEnvelope): Promise<{ externalId: string | null }> {
    const plano = dapiSendPlan(envelope);
    if (!plano) {
      throw new Error(`dapi_kind_not_supported: este canal ainda não envia ${envelope.kind}.`);
    }

    const creds = await dapiCredsForSession(createAdminClient(), {
      organizationId: envelope.organizationId,
      sessionId: envelope.sessionRef,
    });
    if (!creds) {
      throw new Error(`${NAO_CONFIGURADO}: nenhuma chave da D-API para esta conexão. Reconecte em Conexões.`);
    }

    const body: Record<string, unknown> = { sessionId: creds.sessionId, to: envelope.to, ...plano.body };
    if (envelope.replyToExternalId) body.contextInfo = { stanzaId: envelope.replyToExternalId };

    await envelope.beforeSend?.();
    const resposta = await dapiRequest<unknown>(creds.apiKey, "POST", plano.path, body);

    // Visto azul nas mensagens que esta resposta lê. Enfeite: falhar aqui não desfaz o envio.
    if (envelope.readExternalIds?.length) {
      await dapiRequest(creds.apiKey, "POST", "/api/v1/chats/read", {
        sessionId: creds.sessionId,
        to: envelope.to,
        messageIds: envelope.readExternalIds,
      }).catch(() => undefined);
    }

    const externalId = dapiMessageId(resposta);
    if (!externalId) {
      throw new Error("dapi_send_without_id: a D-API aceitou o envio sem devolver messageId.");
    }
    return { externalId };
  },

  /**
   * O anexo recebido. `media_url` da D-API responde 302 para uma URL temporária
   * (15 min); o `fetch` segue o redirecionamento.
   */
  async fetchInboundMedia(input: ChannelTenantScope & { sessionRef: string; url: string; hintMime?: string | null }): Promise<FetchedMedia> {
    // A ingestão grava `meta-media:<link da D-API>` (ver `../dapi/webhook.ts`).
    const link = input.url.startsWith("meta-media:") ? input.url.slice("meta-media:".length) : input.url;
    // Só o host de mídia da D-API: o link vem do webhook, e baixar qualquer URL seria SSRF.
    if (!link.startsWith("https://media.d-api.cloud/")) throw new Error("dapi_media_url_invalida");
    const res = await fetch(link, { signal: AbortSignal.timeout(60_000) });
    if (!res.ok) throw new Error(`dapi_media_download_failed: ${res.status}`);
    const tamanho = Number(res.headers.get("content-length") ?? 0);
    if (tamanho > MAX_MEDIA_BYTES) throw new MediaTooLargeError();
    const buffer = Buffer.from(await res.arrayBuffer());
    if (buffer.byteLength > MAX_MEDIA_BYTES) throw new MediaTooLargeError();
    const mime = res.headers.get("content-type")?.split(";")[0]?.trim() || input.hintMime || "application/octet-stream";
    return { buffer, mime };
  },

  /** A sessão está de pé? `GET /sessions/{id}`; 401/404 = chave ou sessão inválida. */
  async checkHealth(input: ChannelTenantScope & { sessionRef: string }): Promise<ChannelHealth> {
    let creds: Awaited<ReturnType<typeof dapiCredsForSession>>;
    try {
      creds = await dapiCredsForSession(createAdminClient(), {
        organizationId: input.organizationId,
        sessionId: input.sessionRef,
      });
    } catch {
      return { reachable: false, status: null, detail: "credencial_ilegivel" };
    }
    if (!creds) return { reachable: false, status: null, detail: "sem_credencial_para_a_sessao" };

    try {
      const r = await dapiRequest<{ session?: { status?: string } }>(
        creds.apiKey,
        "GET",
        `/api/v1/sessions/${encodeURIComponent(creds.sessionId)}`,
      );
      const estado = String(r?.session?.status ?? "").toLowerCase();
      return { reachable: true, status: estado === "connected" ? "WORKING" : "FAILED", detail: estado || null };
    } catch (err) {
      const detalhe = err instanceof Error ? err.message.slice(0, 200) : "erro_desconhecido";
      if (/\b(401|404)\b/.test(detalhe)) return { reachable: true, status: "FAILED", detail: detalhe };
      return { reachable: false, status: null, detail: detalhe };
    }
  },

  codes: {
    notConfigured: NAO_CONFIGURADO,
    sendFailed: "dapi_error",
    unknownError: "dapi_unknown",
    throttled: "dapi_throttled",
  },
};
