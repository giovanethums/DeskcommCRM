/**
 * Bloco API do construtor de fluxos (fork do Giovane): a chamada a outro sistema.
 *
 * - `{{variável}}` na URL, nos cabeçalhos e no corpo, pelo mesmo resolvedor da
 *   automação (`renderTemplate`), com o negócio e o contato do lead no contexto.
 *   Na URL o valor vai codificado; no corpo, escapado como string JSON.
 * - Anti-SSRF: as mesmas duas guardas do webhook de saída da automação (texto
 *   e IP resolvido) antes de qualquer `fetch`.
 * - `salvar`: valores da resposta JSON gravados em `crm_leads.custom_fields`
 *   pela função do banco (`fn_lead_anotar_campos`), que faz o merge atômico.
 */
import type { SupabaseClient } from "@supabase/supabase-js";

import { assertDestinoResolvidoSeguro } from "@/lib/automation/outbound-ip";
import { assertSafeOutboundUrl } from "@/lib/automation/outbound-url";
import { renderTemplate } from "@/lib/automation/template";

import type { FlowNode } from "./graph-schema";

const TIMEOUT_MS = 10_000;

type Config = Extract<FlowNode, { type: "http_request" }>["config"];

/** Valor de `obj` no caminho com ponto (`pedido.itens.0.nome`); `undefined` se não houver. */
export function valorNoCaminho(obj: unknown, caminho: string): unknown {
  let atual: unknown = obj;
  for (const parte of caminho.split(".")) {
    if (atual === null || typeof atual !== "object") return undefined;
    atual = (atual as Record<string, unknown>)[parte];
  }
  return atual;
}

/** A requisição pronta, com as variáveis resolvidas. Puro: é o que o teste confere. */
export function montarRequisicao(config: Config, contexto: Record<string, unknown>) {
  const url = renderTemplate(config.url, contexto, (v) => encodeURIComponent(v));
  const headers: Record<string, string> = {};
  for (const c of config.cabecalhos) headers[c.nome] = renderTemplate(c.valor, contexto);
  const temCorpo = config.metodo !== "GET" && config.metodo !== "DELETE" && !!config.corpo?.trim();
  // No corpo, cada valor entra como conteúdo de string JSON (aspas e quebras escapadas).
  const corpo = temCorpo ? renderTemplate(config.corpo ?? "", contexto, (v) => JSON.stringify(v).slice(1, -1)) : undefined;
  if (corpo !== undefined && !Object.keys(headers).some((h) => h.toLowerCase() === "content-type")) {
    headers["Content-Type"] = "application/json";
  }
  return { url, method: config.metodo, headers, corpo };
}

export async function chamarApiDoFluxo(
  admin: SupabaseClient,
  item: { organization_id: string; contact_id: string; enrollment_id: string; config: Config },
): Promise<{ ok: boolean; status: number | null }> {
  const { data: lead, error } = await admin
    .from("crm_leads")
    .select("*")
    .eq("organization_id", item.organization_id)
    .eq("contact_id", item.contact_id)
    .order("updated_at", { ascending: false })
    .limit(1)
    .maybeSingle();
  if (error) throw new Error(error.message);
  const { data: contato, error: erroContato } = await admin
    .from("contacts")
    .select("*")
    .eq("organization_id", item.organization_id)
    .eq("id", item.contact_id)
    .maybeSingle();
  if (erroContato) throw new Error(erroContato.message);

  const req = montarRequisicao(item.config, { lead: lead ?? {}, contact: contato ?? {} });
  assertSafeOutboundUrl(req.url);
  await assertDestinoResolvidoSeguro(new URL(req.url).hostname);

  const res = await fetch(req.url, {
    method: req.method,
    headers: req.headers,
    body: req.corpo,
    redirect: "error", // redirecionamento poderia levar a um destino que a guarda não viu
    signal: AbortSignal.timeout(TIMEOUT_MS),
  });
  if (!res.ok) return { ok: false, status: res.status };

  if (item.config.salvar.length > 0 && lead) {
    const json: unknown = await res.json().catch(() => null);
    const campos: Record<string, unknown> = {};
    for (const s of item.config.salvar) {
      const v = valorNoCaminho(json, s.caminho);
      if (v !== undefined) campos[s.campo] = v;
    }
    if (Object.keys(campos).length > 0) {
      const { error: erroGravar } = await admin.rpc("fn_lead_anotar_campos", {
        p_org: item.organization_id,
        p_lead: (lead as { id: string }).id,
        p_campos: campos,
      });
      if (erroGravar) throw new Error(`gravar_campos_falhou: ${erroGravar.message}`);
    }
  }
  return { ok: true, status: res.status };
}
