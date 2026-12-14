-- manifest: acesso por oferta, segunda parte (fork do Giovane). As tabelas que pertencem a um negócio ou a uma conversa herdam a oferta deles por políticas RESTRITIVAS de leitura: vendas registradas, propostas e seus itens, tarefas e anexos do negócio, mensagens agendadas e notas da conversa. Dois ajudantes SECURITY DEFINER leem o funil do negócio e o número da conversa sem passar pela RLS deles (que já restringe por dono/setor) e delegam a fn_pode_ver_funil / fn_pode_ver_conversa_da_oferta (9719). Só a oferta entra aqui; a visibilidade por dono/setor de cada tabela continua a das políticas que já existem. Idempotente.

create or replace function public.fn_pode_ver_lead_da_oferta(p_org uuid, p_lead uuid)
returns boolean
language plpgsql stable security definer
set search_path = public
as $$
begin
  return (
    p_lead is null
        or public.fn_pode_ver_funil(
             p_org,
             (select l.pipeline_id from public.crm_leads l where l.organization_id = p_org and l.id = p_lead)
           )
  );
end;
$$;
revoke execute on function public.fn_pode_ver_lead_da_oferta(uuid, uuid) from public, anon;
grant execute on function public.fn_pode_ver_lead_da_oferta(uuid, uuid) to authenticated, service_role;

create or replace function public.fn_pode_ver_conversa_da_oferta_por_id(p_org uuid, p_conversa uuid)
returns boolean
language plpgsql stable security definer
set search_path = public
as $$
begin
  return (
    p_conversa is null
        or public.fn_pode_ver_conversa_da_oferta(
             p_org,
             (select c.channel_session_id from public.conversations c where c.organization_id = p_org and c.id = p_conversa)
           )
  );
end;
$$;
revoke execute on function public.fn_pode_ver_conversa_da_oferta_por_id(uuid, uuid) from public, anon;
grant execute on function public.fn_pode_ver_conversa_da_oferta_por_id(uuid, uuid) to authenticated, service_role;

do $migration_9720$
begin
  if to_regclass('public.vendas_registradas') is not null then
    drop policy if exists oferta_vendas_registradas_select on public.vendas_registradas;
    create policy oferta_vendas_registradas_select on public.vendas_registradas
      as restrictive for select to authenticated
      using (public.fn_pode_ver_lead_da_oferta(organization_id, lead_id));
  end if;

  if to_regclass('public.crm_proposals') is not null then
    drop policy if exists oferta_crm_proposals_select on public.crm_proposals;
    create policy oferta_crm_proposals_select on public.crm_proposals
      as restrictive for select to authenticated
      using (public.fn_pode_ver_lead_da_oferta(organization_id, lead_id)
             and public.fn_pode_ver_conversa_da_oferta_por_id(organization_id, conversation_id));
  end if;

  if to_regclass('public.crm_proposal_items') is not null then
    drop policy if exists oferta_crm_proposal_items_select on public.crm_proposal_items;
    create policy oferta_crm_proposal_items_select on public.crm_proposal_items
      as restrictive for select to authenticated
      using (public.fn_pode_ver_lead_da_oferta(
               organization_id,
               (select p.lead_id from public.crm_proposals p where p.organization_id = crm_proposal_items.organization_id and p.id = crm_proposal_items.proposal_id)
             ));
  end if;

  if to_regclass('public.crm_tasks') is not null then
    drop policy if exists oferta_crm_tasks_select on public.crm_tasks;
    create policy oferta_crm_tasks_select on public.crm_tasks
      as restrictive for select to authenticated
      using (public.fn_pode_ver_lead_da_oferta(organization_id, lead_id));
  end if;

  if to_regclass('public.crm_lead_attachments') is not null then
    drop policy if exists oferta_crm_lead_attachments_select on public.crm_lead_attachments;
    create policy oferta_crm_lead_attachments_select on public.crm_lead_attachments
      as restrictive for select to authenticated
      using (public.fn_pode_ver_lead_da_oferta(organization_id, lead_id));
  end if;

  if to_regclass('public.mensagens_agendadas') is not null then
    drop policy if exists oferta_mensagens_agendadas_select on public.mensagens_agendadas;
    create policy oferta_mensagens_agendadas_select on public.mensagens_agendadas
      as restrictive for select to authenticated
      using (public.fn_pode_ver_conversa_da_oferta_por_id(organization_id, conversation_id));
  end if;

  if to_regclass('public.conversation_notes') is not null then
    drop policy if exists oferta_conversation_notes_select on public.conversation_notes;
    create policy oferta_conversation_notes_select on public.conversation_notes
      as restrictive for select to authenticated
      using (public.fn_pode_ver_conversa_da_oferta_por_id(organization_id, conversation_id));
  end if;
end
$migration_9720$;
