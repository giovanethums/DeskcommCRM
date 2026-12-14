/**
 * Bloco Operações de campos (fork do Giovane): altera `crm_leads.custom_fields`
 * do negócio do contato, na ordem das operações. O cálculo é puro
 * (`calcularCampos`); a gravação é a função do banco, que faz o merge atômico.
 */
import type { SupabaseClient } from "@supabase/supabase-js";

import { renderTemplate } from "@/lib/automation/template";

import type { FlowNode } from "./graph-schema";

type Config = Extract<FlowNode, { type: "field_ops" }>["config"];

const numero = (v: unknown): number => {
  const n = typeof v === "number" ? v : Number(String(v ?? "").replace(",", "."));
  return Number.isFinite(n) ? n : 0;
};

/**
 * Os campos que mudam. Cada operação enxerga o resultado das anteriores
 * (somar duas vezes o mesmo campo acumula). Operação sem campo é ignorada.
 */
export function calcularCampos(
  atuais: Record<string, unknown>,
  config: Config,
  contexto: Record<string, unknown>,
): Record<string, unknown> {
  const estado: Record<string, unknown> = { ...atuais };
  const mudou: Record<string, unknown> = {};
  for (const o of config.operacoes) {
    if (!o.campo) continue;
    const valor = renderTemplate(o.valor ?? "", contexto);
    let novo: unknown;
    switch (o.op) {
      case "definir":
        novo = valor;
        break;
      case "somar":
        novo = numero(estado[o.campo]) + numero(valor);
        break;
      case "subtrair":
        novo = numero(estado[o.campo]) - numero(valor);
        break;
      case "copiar":
        novo = o.de ? (estado[o.de] ?? null) : null;
        break;
      case "limpar":
        novo = null;
        break;
    }
    estado[o.campo] = novo;
    mudou[o.campo] = novo;
  }
  return mudou;
}

export async function operarCamposDoLead(
  admin: SupabaseClient,
  item: { organization_id: string; contact_id: string; enrollment_id: string; config: Config },
): Promise<void> {
  const { data: lead, error } = await admin
    .from("crm_leads")
    .select("*")
    .eq("organization_id", item.organization_id)
    .eq("contact_id", item.contact_id)
    .order("updated_at", { ascending: false })
    .limit(1)
    .maybeSingle();
  if (error) throw new Error(error.message);
  if (!lead) return; // sem negócio não há onde gravar; o fluxo segue
  const { data: contato } = await admin
    .from("contacts")
    .select("*")
    .eq("organization_id", item.organization_id)
    .eq("id", item.contact_id)
    .maybeSingle();

  const atuais = ((lead as { custom_fields?: Record<string, unknown> | null }).custom_fields ?? {}) as Record<string, unknown>;
  const campos = calcularCampos(atuais, item.config, { lead, contact: contato ?? {} });
  if (Object.keys(campos).length === 0) return;
  const { error: erroGravar } = await admin.rpc("fn_lead_anotar_campos", {
    p_org: item.organization_id,
    p_lead: (lead as { id: string }).id,
    p_campos: campos,
  });
  if (erroGravar) throw new Error(`gravar_campos_falhou: ${erroGravar.message}`);
}
