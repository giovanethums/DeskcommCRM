import { beforeAll, describe, expect, it } from "vitest";

import { GOV_ADMIN, GOV_AGENT_A, GOV_AGENT_B, GOV_MANAGER, GOV_VIEWER, countAs, seedGov, sql, writeCountAs } from "./gov-helpers";

/**
 * Acesso por oferta (migration 9719, fork do Giovane). Org dedicada em 'all'
 * (todo atendente veria tudo) para provar que a restrição vem da OFERTA:
 *
 *   - oferta A com membro só o agent A; oferta B com membro só o agent B;
 *   - oferta Aberta sem membro nenhum (comportamento de antes: todos veem);
 *   - número 1 entra na oferta A, número 2 na B.
 */
const ORG = "a9719000-0000-4000-8000-000000000001";
const P_A = "a9719000-0000-4000-8000-0000000000a1";
const P_B = "a9719000-0000-4000-8000-0000000000b1";
const P_ABERTA = "a9719000-0000-4000-8000-0000000000c1";
const S_A = "a9719000-0000-4000-8000-0000000000a2";
const S_B = "a9719000-0000-4000-8000-0000000000b2";
const S_ABERTA = "a9719000-0000-4000-8000-0000000000c2";
const L_A = "a9719000-0000-4000-8000-0000000000a3";
const L_B = "a9719000-0000-4000-8000-0000000000b3";
const L_ABERTA = "a9719000-0000-4000-8000-0000000000c3";
const N1 = "a9719000-0000-4000-8000-0000000000a4";
const N2 = "a9719000-0000-4000-8000-0000000000b4";
const C1 = "a9719000-0000-4000-8000-0000000000a5";
const C2 = "a9719000-0000-4000-8000-0000000000b5";
const CONV_A = "a9719000-0000-4000-8000-0000000000a6";
const CONV_B = "a9719000-0000-4000-8000-0000000000b6";

beforeAll(() => {
  seedGov();
  sql(`
    insert into public.organizations (id, slug, legal_name, display_name, settings)
      values ('${ORG}', 'inv-9719', 'Inv 9719', 'Inv 9719', jsonb_build_object('visibility_mode', 'all'))
      on conflict do nothing;
    insert into public.user_organizations (user_id, organization_id, role, accepted_at)
      values ('${GOV_AGENT_A}', '${ORG}', 'agent', now()),
             ('${GOV_AGENT_B}', '${ORG}', 'agent', now()),
             ('${GOV_MANAGER}', '${ORG}', 'manager', now()),
             ('${GOV_ADMIN}', '${ORG}', 'admin', now())
      on conflict do nothing;
    insert into public.crm_pipelines (id, organization_id, name, slug) values
      ('${P_A}', '${ORG}', 'Oferta A', 'oferta-a'),
      ('${P_B}', '${ORG}', 'Oferta B', 'oferta-b'),
      ('${P_ABERTA}', '${ORG}', 'Aberta', 'aberta')
      on conflict do nothing;
    insert into public.crm_stages (id, organization_id, pipeline_id, name, slug, position) values
      ('${S_A}', '${ORG}', '${P_A}', 'Novo', 'novo', 1000),
      ('${S_B}', '${ORG}', '${P_B}', 'Novo', 'novo', 1000),
      ('${S_ABERTA}', '${ORG}', '${P_ABERTA}', 'Novo', 'novo', 1000)
      on conflict do nothing;
    insert into public.crm_leads (id, organization_id, pipeline_id, stage_id, title) values
      ('${L_A}', '${ORG}', '${P_A}', '${S_A}', 'Lead A'),
      ('${L_B}', '${ORG}', '${P_B}', '${S_B}', 'Lead B'),
      ('${L_ABERTA}', '${ORG}', '${P_ABERTA}', '${S_ABERTA}', 'Lead aberto')
      on conflict do nothing;
    insert into public.pipeline_members (organization_id, pipeline_id, user_id) values
      ('${ORG}', '${P_A}', '${GOV_AGENT_A}'),
      ('${ORG}', '${P_B}', '${GOV_AGENT_B}')
      on conflict do nothing;
    do $s$ begin
      insert into public.channel_sessions (id, organization_id, waha_session_name, webhook_secret_encrypted, entry_pipeline_id, entry_stage_id) values
        ('${N1}', '${ORG}', 'inv-9719-1', '\\x00'::bytea, '${P_A}', '${S_A}'),
        ('${N2}', '${ORG}', 'inv-9719-2', '\\x00'::bytea, '${P_B}', '${S_B}');
    exception when unique_violation then null; end $s$;
    insert into public.contacts (id, organization_id, display_name) values
      ('${C1}', '${ORG}', 'Contato A'), ('${C2}', '${ORG}', 'Contato B')
      on conflict do nothing;
    insert into public.conversations (id, organization_id, contact_id, channel_session_id, status) values
      ('${CONV_A}', '${ORG}', '${C1}', '${N1}', 'open'),
      ('${CONV_B}', '${ORG}', '${C2}', '${N2}', 'open')
      on conflict do nothing;
  `);
});

const leadsVistos = (user: string) =>
  countAs(user, `select count(*) from public.crm_leads where organization_id = '${ORG}';`);
const ve = (user: string, tabela: string, id: string) =>
  countAs(user, `select count(*) from public.${tabela} where id = '${id}';`);

describe("acesso por oferta (9719)", () => {
  it("o atendente vê a oferta dele e a aberta, nunca a do colega", () => {
    expect(ve(GOV_AGENT_A, "crm_leads", L_A)).toBe(1);
    expect(ve(GOV_AGENT_A, "crm_leads", L_ABERTA)).toBe(1);
    expect(ve(GOV_AGENT_A, "crm_leads", L_B)).toBe(0);
    expect(ve(GOV_AGENT_B, "crm_leads", L_A)).toBe(0);
    expect(leadsVistos(GOV_AGENT_B)).toBe(2);
  });

  it("o funil da oferta do colega nem aparece no seletor", () => {
    expect(ve(GOV_AGENT_A, "crm_pipelines", P_B)).toBe(0);
    expect(ve(GOV_AGENT_A, "crm_pipelines", P_A)).toBe(1);
    expect(ve(GOV_MANAGER, "crm_pipelines", P_B)).toBe(1);
  });

  it("gerente e admin veem todas as ofertas", () => {
    expect(leadsVistos(GOV_MANAGER)).toBe(3);
    expect(leadsVistos(GOV_ADMIN)).toBe(3);
  });

  it("a conversa segue a oferta do número por onde entrou", () => {
    expect(ve(GOV_AGENT_A, "conversations", CONV_A)).toBe(1);
    expect(ve(GOV_AGENT_A, "conversations", CONV_B)).toBe(0);
    expect(ve(GOV_AGENT_B, "conversations", CONV_A)).toBe(0);
    expect(ve(GOV_MANAGER, "conversations", CONV_B)).toBe(1);
  });

  it("o atendente não escreve na oferta do colega nem cria negócio nela", () => {
    expect(writeCountAs(GOV_AGENT_A, `update public.crm_leads set title = 'invadido' where id = '${L_B}'`)).toBe(0);
    expect(
      writeCountAs(
        GOV_AGENT_A,
        `insert into public.crm_leads (organization_id, pipeline_id, stage_id, title, owner_user_id)
           values ('${ORG}', '${P_B}', '${S_B}', 'Na oferta B', '${GOV_AGENT_A}')`,
      ),
    ).toBe(0);
  });

  it("a lista de membros é da organização: de fora lê zero, e authenticated não escreve", () => {
    const membros = (u: string) => countAs(u, `select count(*) from public.pipeline_members where organization_id = '${ORG}';`);
    expect(membros(GOV_AGENT_A)).toBeGreaterThan(0);
    expect(membros(GOV_VIEWER)).toBe(0); // viewer só do GOV_ORG
    let recusa = "";
    try {
      writeCountAs(GOV_ADMIN, `insert into public.pipeline_members (organization_id, pipeline_id, user_id) values ('${ORG}', '${P_A}', '${GOV_AGENT_B}')`);
    } catch (err) {
      recusa = String((err as { stderr?: string }).stderr ?? err);
    }
    expect(recusa).toMatch(/permission denied/);
  });

  it("o que pertence ao negócio ou à conversa herda a oferta (9720)", () => {
    sql(`
      insert into public.vendas_registradas (organization_id, lead_id, valor_cents, data)
        values ('${ORG}', '${L_A}', 100, current_date), ('${ORG}', '${L_B}', 200, current_date);
      insert into public.crm_tasks (organization_id, lead_id, title)
        values ('${ORG}', '${L_A}', 'Tarefa A'), ('${ORG}', '${L_B}', 'Tarefa B');
      insert into public.crm_proposals (organization_id, lead_id, contact_id, titulo)
        values ('${ORG}', '${L_A}', '${C1}', 'Proposta A'), ('${ORG}', '${L_B}', '${C2}', 'Proposta B');
      insert into public.conversation_notes (organization_id, conversation_id, body)
        values ('${ORG}', '${CONV_A}', 'nota A'), ('${ORG}', '${CONV_B}', 'nota B');
      insert into public.mensagens_agendadas (organization_id, conversation_id, contact_id, channel_session_id, body, scheduled_at)
        values ('${ORG}', '${CONV_A}', '${C1}', '${N1}', 'oi A', now() + interval '1 day'),
               ('${ORG}', '${CONV_B}', '${C2}', '${N2}', 'oi B', now() + interval '1 day');
    `);
    const conta = (u: string, tabela: string) =>
      countAs(u, `select count(*) from public.${tabela} where organization_id = '${ORG}';`);
    for (const tabela of ["vendas_registradas", "crm_tasks", "crm_proposals", "conversation_notes", "mensagens_agendadas"]) {
      expect({ tabela, agenteA: conta(GOV_AGENT_A, tabela) }).toEqual({ tabela, agenteA: 1 });
      expect({ tabela, gerente: conta(GOV_MANAGER, tabela) }).toEqual({ tabela, gerente: 2 });
    }
  });

  it("oferta sem membros continua aberta (comportamento de antes)", () => {
    sql(`delete from public.pipeline_members where organization_id = '${ORG}' and pipeline_id = '${P_B}';`);
    expect(ve(GOV_AGENT_A, "crm_leads", L_B)).toBe(1);
    expect(ve(GOV_AGENT_A, "conversations", CONV_B)).toBe(1);
  });
});
