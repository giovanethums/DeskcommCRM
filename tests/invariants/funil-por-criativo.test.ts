import { beforeAll, describe, expect, it } from "vitest";

import { seedGov, sql } from "./gov-helpers";

/**
 * Fork do Giovane — funil por criativo (migration 9723). O criativo do x1 é a
 * mensagem de entrada: o negócio guarda a mensagem que o criou, e o funil conta
 * os negócios de cada mensagem em cada etapa.
 */
const ORG = "a9723000-0000-4000-8000-000000000001";
const P = "a9723000-0000-4000-8000-000000000010";
const S1 = "a9723000-0000-4000-8000-000000000011";
const S2 = "a9723000-0000-4000-8000-000000000012";
const N = "a9723000-0000-4000-8000-000000000015";
const C = ["a9723000-0000-4000-8000-000000000021", "a9723000-0000-4000-8000-000000000022", "a9723000-0000-4000-8000-000000000023", "a9723000-0000-4000-8000-000000000024"];
const CONV = ["a9723000-0000-4000-8000-000000000031", "a9723000-0000-4000-8000-000000000032", "a9723000-0000-4000-8000-000000000033", "a9723000-0000-4000-8000-000000000034"];
const M = ["a9723000-0000-4000-8000-000000000041", "a9723000-0000-4000-8000-000000000042", "a9723000-0000-4000-8000-000000000043", "a9723000-0000-4000-8000-000000000044"];
const L = ["a9723000-0000-4000-8000-000000000051", "a9723000-0000-4000-8000-000000000052", "a9723000-0000-4000-8000-000000000053", "a9723000-0000-4000-8000-000000000054"];
const TEXTOS = ["OLA GOSTARIA DE MAIS INFORMACOES", "Olá, gostaria de mais informações!", "Quero o kit com desconto", "Quero o kit com desconto"];
const ETAPA = [S1, S2, S1, S1];

const json = (out: string) => JSON.parse(out.trim().split("\n").filter((l) => l.trim().startsWith("{")).pop() ?? "{}");

beforeAll(() => {
  seedGov();
  sql(`
    insert into public.organizations (id, slug, legal_name, display_name) values ('${ORG}', 'inv-9723', 'Inv 9723', 'Inv 9723') on conflict do nothing;
    insert into public.crm_pipelines (id, organization_id, name, slug) values ('${P}', '${ORG}', 'Funil', 'funil') on conflict do nothing;
    insert into public.crm_stages (id, organization_id, pipeline_id, name, slug, position) values
      ('${S1}', '${ORG}', '${P}', 'Novo', 'novo', 1000), ('${S2}', '${ORG}', '${P}', 'Negociando', 'negociando', 2000) on conflict do nothing;
    do $s$ begin
      insert into public.channel_sessions (id, organization_id, waha_session_name, webhook_secret_encrypted) values ('${N}', '${ORG}', 'inv-9723', '\\x00'::bytea);
    exception when unique_violation then null; end $s$;
    ${C.map((c, i) => `
      insert into public.contacts (id, organization_id, display_name) values ('${c}', '${ORG}', 'Lead ${i}') on conflict do nothing;
      insert into public.conversations (id, organization_id, contact_id, channel_session_id, status) values ('${CONV[i]}', '${ORG}', '${c}', '${N}', 'open') on conflict do nothing;
      insert into public.messages (id, organization_id, conversation_id, contact_id, channel_session_id, direction, body, type) values ('${M[i]}', '${ORG}', '${CONV[i]}', '${c}', '${N}', 'inbound', '${TEXTOS[i]}', 'text');
      insert into public.crm_leads (id, organization_id, pipeline_id, stage_id, title, contact_id) values ('${L[i]}', '${ORG}', '${P}', '${ETAPA[i]}', 'Lead ${i}', '${c}') on conflict do nothing;
    `).join("\n")}
  `);
});

describe("funil por criativo (fork do Giovane)", () => {
  it("o negócio guarda a mensagem que o criou, uma vez só", () => {
    for (let i = 0; i < 4; i++) sql(`select public.fn_lead_mensagem_de_entrada('${ORG}', '${L[i]}', '${M[i]}');`);
    // Chamar de novo com outra mensagem não troca a primeira.
    sql(`select public.fn_lead_mensagem_de_entrada('${ORG}', '${L[0]}', '${M[2]}');`);
    const t = sql(`select source_metadata->>'mensagem_de_entrada' from public.crm_leads where id = '${L[0]}';`);
    expect(t).toContain("OLA GOSTARIA DE MAIS INFORMACOES");
  });

  it("conta por mensagem (sem acento, caixa e pontuação) e por etapa", () => {
    const r = json(sql(`select public.fn_funil_por_criativo('${ORG}', '${P}', now() - interval '1 day', now() + interval '1 day')::text;`));
    expect(r.total).toBe(4);
    const ola = r.criativos.find((c: { chave: string }) => c.chave === "ola gostaria de mais informacoes");
    expect(ola).toMatchObject({ total: 2 });
    expect(ola.etapas).toEqual({ [S1]: 1, [S2]: 1 });
    const kit = r.criativos.find((c: { chave: string }) => c.chave === "quero o kit com desconto");
    expect(kit).toMatchObject({ total: 2, texto: "Quero o kit com desconto" });
    expect(kit.etapas).toEqual({ [S1]: 2 });
  });

  it("só a service role executa as funções que leem tudo", () => {
    const acl = sql(`select has_function_privilege('authenticated', 'public.fn_funil_por_criativo(uuid,uuid,timestamptz,timestamptz)', 'execute')::text || ',' || has_function_privilege('authenticated', 'public.fn_lead_mensagem_de_entrada(uuid,uuid,uuid)', 'execute')::text;`);
    expect(acl).toContain("false,false");
  });
});
