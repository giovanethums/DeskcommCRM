import { beforeAll, describe, expect, it } from "vitest";

import { seedGov, sql } from "./gov-helpers";

/**
 * Fork do Giovane — `fn_metricas_do_fluxo` (migration 9722): por bloco, quantos
 * entraram/avançaram/estão parados; o randomizador medido até o pagamento
 * (negócio ganho); o filtro por criativo; e que a função não sai da organização
 * nem fica ao alcance de authenticated/anon.
 */
const ORG = "a9722000-0000-4000-8000-000000000001";
const OUTRA = "a9722000-0000-4000-8000-000000000002";
const P = "a9722000-0000-4000-8000-000000000010";
const S = "a9722000-0000-4000-8000-000000000011";
const S_GANHO = "a9722000-0000-4000-8000-000000000012";
const V = "a9722000-0000-4000-8000-000000000020";
const F = "a9722000-0000-4000-8000-000000000021";
const C = ["a9722000-0000-4000-8000-000000000031", "a9722000-0000-4000-8000-000000000032", "a9722000-0000-4000-8000-000000000033"];
const E = ["a9722000-0000-4000-8000-000000000041", "a9722000-0000-4000-8000-000000000042", "a9722000-0000-4000-8000-000000000043"];
const L1 = "a9722000-0000-4000-8000-000000000051";

function metricas(org: string, criativo: string | null = null): Record<string, any> {
  const out = sql(`select public.fn_metricas_do_fluxo('${org}', '${F}', now() - interval '1 day', now() + interval '1 day', ${criativo ? `'${criativo}'` : "null"})::text;`);
  return JSON.parse(out.trim().split("\n").filter((l) => l.trim().startsWith("{")).pop() ?? "{}");
}

beforeAll(() => {
  seedGov();
  sql(`
    insert into public.organizations (id, slug, legal_name, display_name) values
      ('${ORG}', 'inv-9722', 'Inv 9722', 'Inv 9722'), ('${OUTRA}', 'inv-9722-b', 'Inv 9722 B', 'Inv 9722 B')
      on conflict do nothing;
    insert into public.crm_pipelines (id, organization_id, name, slug) values ('${P}', '${ORG}', 'Funil', 'funil') on conflict do nothing;
    insert into public.crm_stages (id, organization_id, pipeline_id, name, slug, position, is_won) values
      ('${S}', '${ORG}', '${P}', 'Novo', 'novo', 1000, false),
      ('${S_GANHO}', '${ORG}', '${P}', 'Pago', 'pago', 2000, true)
      on conflict do nothing;
    insert into public.contacts (id, organization_id, display_name, source_metadata) values
      ('${C[0]}', '${ORG}', 'Ana', '{"ad_platform":"meta_ads","ad_id":"ad-1","ad_title":"Vídeo depoimento"}'),
      ('${C[1]}', '${ORG}', 'Bia', '{"ad_platform":"meta_ads","ad_id":"ad-2"}'),
      ('${C[2]}', '${ORG}', 'Cid', '{}')
      on conflict do nothing;
    insert into public.crm_leads (id, organization_id, pipeline_id, stage_id, title, contact_id, value_cents) values
      ('${L1}', '${ORG}', '${P}', '${S_GANHO}', 'Venda Ana', '${C[0]}', 19700)
      on conflict do nothing;
    insert into public.followup_flow_versions (id, organization_id, graph) values ('${V}', '${ORG}', '{"nodes":[],"edges":[]}') on conflict do nothing;
    insert into public.followup_flow_pointers (id, organization_id, name, active_version_id) values ('${F}', '${ORG}', 'Fluxo 9722', '${V}') on conflict do nothing;
    insert into public.followup_enrollments (id, organization_id, pointer_id, version_id, contact_id, current_node_id, status, next_eval_at, lead_id) values
      ('${E[0]}', '${ORG}', '${F}', '${V}', '${C[0]}', 'fim', 'completed', null, '${L1}'),
      ('${E[1]}', '${ORG}', '${F}', '${V}', '${C[1]}', 'espera', 'active', now() + interval '1 hour', null),
      ('${E[2]}', '${ORG}', '${F}', '${V}', '${C[2]}', 'fim', 'completed', null, null)
      on conflict do nothing;
    insert into public.followup_enrollment_events (organization_id, enrollment_id, node_id, event_type, payload, idempotency_key) values
      ('${ORG}', '${E[0]}', 't', 'node_advanced', '{}', 't:0'),
      ('${ORG}', '${E[0]}', 'r', 'node_advanced', '{"class":"a"}', 'r:1'),
      ('${ORG}', '${E[0]}', 'fim', 'flow_completed', '{}', 'fim:2'),
      ('${ORG}', '${E[1]}', 't', 'node_advanced', '{}', 't:0'),
      ('${ORG}', '${E[1]}', 'r', 'node_advanced', '{"class":"b"}', 'r:1'),
      ('${ORG}', '${E[1]}', 'espera', 'wait_started', '{}', 'espera:2'),
      ('${ORG}', '${E[2]}', 't', 'node_advanced', '{}', 't:0'),
      ('${ORG}', '${E[2]}', 'r', 'node_advanced', '{"class":"a"}', 'r:1'),
      ('${ORG}', '${E[2]}', 'fim', 'flow_completed', '{}', 'fim:2')
      on conflict do nothing;
  `);
});

describe("fn_metricas_do_fluxo (fork do Giovane)", () => {
  it("por bloco: entraram, avançaram e parados", () => {
    const m = metricas(ORG);
    const no = (id: string) => m.nos.find((n: { node_id: string }) => n.node_id === id);
    expect(m.inscricoes).toBe(3);
    expect(no("r")).toMatchObject({ entraram: 3, avancaram: 3, parados: 0 });
    expect(no("espera")).toMatchObject({ entraram: 1, avancaram: 0, parados: 1 });
    expect(no("fim")).toMatchObject({ entraram: 2, concluiram: 2 });
  });

  it("randomizador medido até o pagamento (negócio ganho)", () => {
    const m = metricas(ORG);
    const c = (id: string) => m.caminhos.find((x: { node_id: string; caminho: string }) => x.node_id === "r" && x.caminho === id);
    expect(c("a")).toMatchObject({ entraram: 2, pagaram: 1, valor_cents: 19700 });
    expect(c("b")).toMatchObject({ entraram: 1, pagaram: 0 });
    expect(m).toMatchObject({ pagaram: 1, valor_cents: 19700 });
  });

  it("filtra por criativo e lista os criativos (inclusive quem não veio de anúncio)", () => {
    expect(metricas(ORG, "ad-1")).toMatchObject({ inscricoes: 1, pagaram: 1 });
    expect(metricas(ORG, "ad-2")).toMatchObject({ inscricoes: 1, pagaram: 0 });
    expect(metricas(ORG, "__sem_criativo__")).toMatchObject({ inscricoes: 1 });
    const lista = metricas(ORG).criativos as Array<{ criativo: string | null; titulo: string | null }>;
    expect(lista.map((x) => x.criativo).sort()).toEqual(["ad-1", "ad-2", null].sort());
    expect(lista.find((x) => x.criativo === "ad-1")?.titulo).toBe("Vídeo depoimento");
  });

  it("outra organização não vê nada deste fluxo; só a service role executa", () => {
    expect(metricas(OUTRA)).toMatchObject({ inscricoes: 0, nos: [] });
    const acl = sql(`select has_function_privilege('authenticated', 'public.fn_metricas_do_fluxo(uuid,uuid,timestamptz,timestamptz,text)', 'execute')::text || ',' || has_function_privilege('anon', 'public.fn_metricas_do_fluxo(uuid,uuid,timestamptz,timestamptz,text)', 'execute')::text;`);
    expect(acl).toContain("false,false");
  });
});
