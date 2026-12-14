/**
 * Conexão de um número pela D-API — do lado de dentro do seam.
 *
 * A rota e a tela não nomeiam o provider (`lint:channels`); falam em "número
 * pela API". Leitura, escrita e configuração do webhook moram aqui.
 *
 * O número já está pareado no painel da D-API: aqui NÃO existe QR Code. O gesto
 * é colar `sessionId` + chave + segredo de assinatura (`whsec_`, da conta).
 *
 * ─── Apontar o webhook é tirar o número de outro sistema ───────────────────
 *
 * A D-API entrega cada evento a UM endereço. Configurar o webhook da sessão para
 * o CRM faz o número parar de entregar a quem recebia antes (ex.: Datacrazy). Por
 * isso o passo exige `assumirEntrega: true`, confirmado na tela.
 */
import { randomBytes } from "node:crypto";
import type { SupabaseClient } from "@supabase/supabase-js";

import { metadataInicialDoCanal } from "@/lib/ai/elegibilidade/pre-go-live";
import { encryptWebhookSecret } from "@/lib/webhooks/secrets";

import { CHANNEL_PROVIDER_DAPI } from "../capabilities";
import { reactivateChannelSession } from "../reactivate";
import { dapiRequest } from "../dapi/credentials";
import { publicarNumeroConectado } from "./evento-de-conexao";

/** Nome comercial do serviço, mostrado pela tela (que não pode nomeá-lo). */
export const ROTULO_DO_CANAL = "D-API";
/** O provider com nome neutro, para quem mora fora de `lib/channels/`. */
export const NUMERO_API_PROVIDER = CHANNEL_PROVIDER_DAPI;

/** Os eventos que o CRM consome (`dapi/webhook.ts`). */
export const EVENTOS_DO_CRM = ["messages.received", "messages.sent", "message.delivered", "message.read", "connection.status"] as const;

export interface SessaoNumeroApi {
  id: string;
  sessionId: string;
  displayName: string | null;
  phoneNumber: string | null;
  status: string | null;
  webhookPathToken: string | null;
  archivedAt: string | null;
}

const COLUNAS = "id, dapi_session_id, display_name, phone_number, status, webhook_path_token, archived_at";

function toSessao(r: Record<string, unknown>): SessaoNumeroApi {
  return {
    id: r.id as string,
    sessionId: r.dapi_session_id as string,
    displayName: (r.display_name as string) ?? null,
    phoneNumber: (r.phone_number as string) ?? null,
    status: (r.status as string) ?? null,
    webhookPathToken: (r.webhook_path_token as string) ?? null,
    archivedAt: (r.archived_at as string) ?? null,
  };
}

/** Os números D-API ativos da organização. LANÇA se a consulta falhar. */
export async function listarNumerosApi(admin: SupabaseClient, organizationId: string): Promise<SessaoNumeroApi[]> {
  const { data, error } = await admin
    .from("channel_sessions")
    .select(COLUNAS)
    .eq("organization_id", organizationId)
    .eq("provider", CHANNEL_PROVIDER_DAPI)
    .is("archived_at", null)
    .order("created_at", { ascending: true });
  if (error) throw new Error(`dapi_session_list_failed: ${error.message}`);
  return ((data as Record<string, unknown>[] | null) ?? []).map(toSessao);
}

/** Corpo do `webhook-config`: um endereço por evento, só os que o CRM lê. */
export function configDoWebhook(url: string): Record<string, unknown> {
  return {
    enabled: true,
    type: "per_event",
    events: Object.fromEntries(EVENTOS_DO_CRM.map((ev) => [ev, { enabled: true, webhookUrl: url }])),
  };
}

export type DesfechoDaConexao =
  | { ok: true; channelSessionId: string; webhookUrl: string; phoneNumber: string | null }
  | { ok: false; reason: string; status: number };

/**
 * O gesto inteiro: confere a sessão na D-API, recusa sessão já ligada em outra
 * conexão, aponta o webhook para o CRM e só então grava. Mesma ordem do canal do
 * robô: se a D-API recusar, nada fica gravado e o operador vê o erro real.
 */
export async function conectarNumeroApi(
  admin: SupabaseClient,
  input: {
    organizationId: string;
    sessionId: string;
    apiKey: string;
    segredoDeAssinatura: string;
    assumirEntrega: boolean;
    webhookUrlBase: string;
    /** Quem conectou; `null` quando foi um token de integração (MCP), que não é pessoa. */
    userId: string | null;
    requestId: string;
    /** A oferta (funil de entrada) em que o número entra. Ausente = mantém a atual. */
    pipelineId?: string | null;
  },
): Promise<DesfechoDaConexao> {
  const sessionId = input.sessionId.trim();
  const apiKey = input.apiKey.trim();
  const segredo = input.segredoDeAssinatura.trim();
  if (!input.assumirEntrega) {
    return { ok: false, reason: "Confirme que este número vai passar a entregar as mensagens para o CRM.", status: 422 };
  }

  let info: { session?: Record<string, unknown>; profile?: Record<string, unknown> | null };
  try {
    info = await dapiRequest(apiKey, "GET", `/api/v1/sessions/${encodeURIComponent(sessionId)}`);
  } catch (err) {
    const d = err instanceof Error ? err.message : "";
    if (/\b(401|403)\b/.test(d)) return { ok: false, reason: "A D-API recusou esta chave. Use a chave secreta da conta (não a pk_live_).", status: 422 };
    if (/\b404\b/.test(d)) return { ok: false, reason: "Sessão não encontrada na D-API. Confira o ID da sessão no painel.", status: 422 };
    return { ok: false, reason: "Não foi possível falar com a D-API. Tente de novo.", status: 502 };
  }
  // shortcut: o nome exato do campo de telefone na resposta não está documentado; telefone é só exibição.
  const fone = [info.profile?.phone, info.profile?.phoneNumber, info.session?.phone, info.session?.phoneNumber]
    .find((v): v is string => typeof v === "string" && v.length > 0) ?? null;
  const telefone = fone ? fone.replace(/\D/g, "") || null : null;

  // A oferta é conferida antes de qualquer efeito: funil de outra organização ou arquivado não entra.
  const pipelineId = input.pipelineId ?? null;
  if (pipelineId) {
    const { data: funil, error: erroFunil } = await admin
      .from("crm_pipelines")
      .select("id")
      .eq("organization_id", input.organizationId)
      .eq("id", pipelineId)
      .eq("is_archived", false)
      .maybeSingle();
    if (erroFunil) return { ok: false, reason: "Não foi possível conferir a oferta agora. Tente de novo.", status: 503 };
    if (!funil) return { ok: false, reason: "Oferta (funil) não encontrada ou arquivada.", status: 422 };
  }

  // A sessão já atende por outra conexão ativa (desta ou de outra organização)?
  const emUso = await sessaoDaApiEmOutraConexao(admin, sessionId);
  if (emUso === "erro") return { ok: false, reason: "Não foi possível conferir a sessão agora. Tente de novo.", status: 503 };
  if (emUso && emUso !== input.organizationId) {
    return { ok: false, reason: "Esta sessão já está conectada em outra conta.", status: 409 };
  }

  // Linha anterior desta organização com a mesma sessão (ativa ou arquivada) é reaproveitada.
  // Lê as conexões D-API da organização e escolhe aqui: a ativa antes da arquivada.
  const { data: anteriores, error: erroAnterior } = await admin
    .from("channel_sessions")
    .select("id, archived_at, webhook_path_token, dapi_session_id")
    .eq("organization_id", input.organizationId)
    .eq("provider", CHANNEL_PROVIDER_DAPI)
    .order("archived_at", { ascending: true, nullsFirst: true });
  if (erroAnterior) return { ok: false, reason: "Não foi possível conferir a sessão agora. Tente de novo.", status: 503 };
  type Anterior = { id: string; archived_at: string | null; webhook_path_token: string | null; dapi_session_id: string | null };
  const existente = ((anteriores as Anterior[] | null) ?? []).find((r) => r.dapi_session_id === sessionId) ?? null;

  const chaveCifrada = await encryptWebhookSecret(admin, apiKey);
  const segredoCifrado = await encryptWebhookSecret(admin, segredo);
  if (!chaveCifrada || !segredoCifrado) {
    return { ok: false, reason: "Cifra indisponível nesta instalação — a chave não foi gravada.", status: 422 };
  }

  const webhookPathToken = existente?.webhook_path_token ?? randomBytes(24).toString("hex");
  const webhookUrl = `${input.webhookUrlBase}/api/v1/webhooks/channel/${webhookPathToken}`;
  try {
    await dapiRequest(apiKey, "POST", `/api/v1/sessions/${encodeURIComponent(sessionId)}/webhook-config`, configDoWebhook(webhookUrl));
  } catch {
    return { ok: false, reason: "A D-API não aceitou o endereço de entrega. Nada foi gravado.", status: 502 };
  }

  const linha = {
    organization_id: input.organizationId,
    provider: CHANNEL_PROVIDER_DAPI,
    dapi_session_id: sessionId,
    dapi_api_key_encrypted: chaveCifrada,
    webhook_secret_encrypted: segredoCifrado,
    webhook_path_token: webhookPathToken,
    display_name: telefone ?? sessionId,
    phone_number: telefone,
    status: "WORKING",
    // Só com oferta escolhida: reconectar sem escolher não apaga a oferta que o número já tinha.
    ...(pipelineId ? { entry_pipeline_id: pipelineId, entry_stage_id: null } : {}),
  };

  if (existente) {
    const r = await reactivateChannelSession(
      admin,
      { organizationId: input.organizationId, channelSessionId: existente.id, archivedAt: existente.archived_at },
      linha,
      { userId: input.userId, requestId: input.requestId, metadata: { provider: CHANNEL_PROVIDER_DAPI, dapi_session_id: sessionId } },
    );
    if (r.error) return { ok: false, reason: r.error.message ?? "Falha ao gravar a conexão.", status: 500 };
    await publicarNumeroConectado(admin, {
      organizationId: input.organizationId, channelSessionId: existente.id, sessionId, phoneNumber: telefone, pipelineId, reconectado: true,
    });
    return { ok: true, channelSessionId: existente.id, webhookUrl, phoneNumber: telefone };
  }

  const { data, error } = await admin
    .from("channel_sessions")
    .insert({ ...linha, metadata: metadataInicialDoCanal() })
    .select("id")
    .maybeSingle();
  const id = (data as { id: string } | null)?.id ?? null;
  if (error || !id) return { ok: false, reason: error?.message ?? "Falha ao gravar a conexão.", status: 500 };
  await publicarNumeroConectado(admin, {
    organizationId: input.organizationId, channelSessionId: id, sessionId, phoneNumber: telefone, pipelineId, reconectado: false,
  });
  return { ok: true, channelSessionId: id, webhookUrl, phoneNumber: telefone };
}

/**
 * A sessão da D-API já entrega para uma conexão ATIVA? Devolve a organização dona
 * (desta ou de outra conta), `null` se livre, ou "erro". Atravessa organizações de
 * propósito: sem isso, conectar aqui trocaria o endereço de entrega de quem já atende.
 */
export async function sessaoDaApiEmOutraConexao(
  admin: SupabaseClient,
  sessionId: string,
): Promise<string | null | "erro"> {
  const { data, error } = await admin
    .from("channel_sessions")
    .select("organization_id")
    .eq("provider", CHANNEL_PROVIDER_DAPI)
    .eq("dapi_session_id", sessionId)
    .is("archived_at", null)
    .limit(1);
  if (error) return "erro";
  return (data as { organization_id: string }[] | null)?.[0]?.organization_id ?? null;
}
