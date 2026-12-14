/**
 * Credencial da D-API — por sessão, cifrada em `channel_sessions.dapi_api_key_encrypted`
 * (migration 9718), pelas mesmas RPCs de cifra do resto do repo.
 *
 * O número é pareado UMA vez no painel da D-API; aqui só existe a ponte por API
 * (`sessionId` + chave). Nada de QR Code: o aparelho pareado em dois lugares cai.
 */
import type { SupabaseClient } from "@supabase/supabase-js";

import { decryptWebhookSecret } from "@/lib/webhooks/secrets";

import { ARCHIVED_AT, queryTolerantToMissingArchived } from "../archived";

export const DAPI_API_BASE = "https://api.d-api.cloud";

export interface DapiCredentials {
  sessionId: string;
  apiKey: string;
}

/**
 * Chama a API da D-API e devolve o JSON. LANÇA com status e motivo quando ela
 * recusa — a chave nunca entra na mensagem, que vai para `messages.error_message`.
 */
export async function dapiRequest<T>(
  apiKey: string,
  method: "GET" | "POST" | "PUT" | "DELETE",
  path: string,
  body?: Record<string, unknown>,
): Promise<T> {
  const res = await fetch(`${DAPI_API_BASE}${path}`, {
    method,
    headers: { Authorization: apiKey, "Content-Type": "application/json" },
    body: body ? JSON.stringify(body) : undefined,
    signal: AbortSignal.timeout(20_000),
  });
  const json = (await res.json().catch(() => null)) as (T & { message?: string; error?: string }) | null;
  if (!res.ok) {
    const motivo = json?.message ?? json?.error ?? res.statusText;
    const espera = res.headers.get("retry-after");
    // 429 sai com o código `throttled` do adapter: o handler reenfileira em vez de falhar.
    const codigo = res.status === 429 ? "dapi_throttled" : "dapi_request_failed";
    throw new Error(`${codigo}: ${res.status} ${motivo}` + (espera ? ` (retry_after=${espera}s)` : ""));
  }
  return json as T;
}

/** A chave gravada nesta sessão, ou `null` quando não há. LANÇA se a leitura falhar. */
export async function dapiCredsForSession(
  admin: SupabaseClient,
  lookup: { organizationId: string; sessionId: string },
): Promise<DapiCredentials | null> {
  const { organizationId, sessionId } = lookup;
  if (!organizationId || !sessionId) return null;

  const base = () =>
    admin
      .from("channel_sessions")
      .select("dapi_session_id, dapi_api_key_encrypted")
      .eq("organization_id", organizationId)
      .eq("dapi_session_id", sessionId);

  const { data, error } = await queryTolerantToMissingArchived(
    () => base().is(ARCHIVED_AT, null).maybeSingle(),
    () => base().maybeSingle(),
  );
  if (error) {
    throw new Error(`dapi_creds_lookup_failed: ${error.code ?? "sem_codigo"} ${error.message ?? ""}`.trim());
  }

  const cifrado = (data as { dapi_api_key_encrypted?: unknown } | null)?.dapi_api_key_encrypted;
  if (!data || !cifrado) return null;

  const apiKey = await decryptWebhookSecret(admin, cifrado as string);
  if (!apiKey) return null;
  return { sessionId, apiKey };
}
