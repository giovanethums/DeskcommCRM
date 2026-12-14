-- manifest: acesso por oferta (fork do Giovane). Cada funil é uma oferta: `pipeline_members` lista quem trabalha nela, e o funil SEM membros continua aberto a toda a equipe (comportamento de antes). Políticas RESTRITIVAS somam-se às de visibilidade que já existem: o atendente (papel abaixo de manager) só lê/escreve negócio de funil em que é membro, e só vê conversa de número cujo funil de entrada (`channel_sessions.entry_pipeline_id`) ele pode ver; mensagens, atividades e vínculos herdam pela subconsulta. manager/admin e platform admin seguem vendo tudo. O setor (departamento) ganha o funil dele (`attendant_sectors.pipeline_id`), o kanban do departamento. Idempotente.

create table if not exists public.pipeline_members (
  organization_id uuid not null,
  pipeline_id     uuid not null,
  user_id         uuid not null,
  created_at      timestamptz not null default now(),
  primary key (organization_id, pipeline_id, user_id),
  foreign key (organization_id, pipeline_id)
    references public.crm_pipelines (organization_id, id) on delete cascade,
  foreign key (organization_id, user_id)
    references public.user_organizations (organization_id, user_id) on delete cascade
);

create index if not exists pipeline_members_user
  on public.pipeline_members (organization_id, user_id);

alter table public.pipeline_members enable row level security;
revoke all on public.pipeline_members from public, anon, authenticated, service_role;
grant select on public.pipeline_members to authenticated;
grant select, insert, update, delete on public.pipeline_members to service_role;

drop policy if exists tenant_isolation_pipeline_members_select on public.pipeline_members;
create policy tenant_isolation_pipeline_members_select on public.pipeline_members
  for select to authenticated
  using (organization_id in (select public.fn_user_org_ids()) or public.fn_is_platform_admin());

-- O ator pode ver o funil? Funil nulo ou sem membros = aberto. SECURITY DEFINER
-- para ler `pipeline_members` sem depender da política dela, e `stable` para o
-- planejador reaproveitar dentro da mesma consulta.
create or replace function public.fn_pode_ver_funil(p_org uuid, p_pipeline uuid)
returns boolean
language plpgsql stable security definer
set search_path = public
as $$
begin
  return (
    p_pipeline is null
      or public.fn_is_platform_admin()
      or coalesce(public.fn_user_role_in_org(p_org) in ('manager', 'admin'), false)
      or not exists (
        select 1 from public.pipeline_members m
         where m.organization_id = p_org and m.pipeline_id = p_pipeline
      )
      or exists (
        select 1 from public.pipeline_members m
         where m.organization_id = p_org and m.pipeline_id = p_pipeline and m.user_id = auth.uid()
      )
  );
end;
$$;

revoke execute on function public.fn_pode_ver_funil(uuid, uuid) from public, anon;
grant execute on function public.fn_pode_ver_funil(uuid, uuid) to authenticated, service_role;

-- A conversa é da oferta do NÚMERO por onde entrou. Número sem funil de entrada = aberto.
create or replace function public.fn_pode_ver_conversa_da_oferta(p_org uuid, p_channel_session uuid)
returns boolean
language plpgsql stable security definer
set search_path = public
as $$
begin
  return (
    p_channel_session is null
      or public.fn_pode_ver_funil(
           p_org,
           (select cs.entry_pipeline_id from public.channel_sessions cs
             where cs.organization_id = p_org and cs.id = p_channel_session)
         )
  );
end;
$$;

revoke execute on function public.fn_pode_ver_conversa_da_oferta(uuid, uuid) from public, anon;
grant execute on function public.fn_pode_ver_conversa_da_oferta(uuid, uuid) to authenticated, service_role;

-- RESTRITIVAS, uma por comando (nunca `for all`: a cerca de RBAC recusa ALL sem papel): entram em AND com as permissivas de visibilidade (dono, setor,
-- participante), sem reescrever nenhuma delas. `to authenticated`: o service
-- role ignora RLS de qualquer jeito, e as rotas que o usam filtram no código.
drop policy if exists oferta_crm_leads on public.crm_leads;
drop policy if exists oferta_crm_leads_select on public.crm_leads;
create policy oferta_crm_leads_select on public.crm_leads
  as restrictive for select to authenticated
  using (public.fn_pode_ver_funil(organization_id, pipeline_id));
drop policy if exists oferta_crm_leads_insert on public.crm_leads;
create policy oferta_crm_leads_insert on public.crm_leads
  as restrictive for insert to authenticated
  with check (public.fn_pode_ver_funil(organization_id, pipeline_id));
drop policy if exists oferta_crm_leads_update on public.crm_leads;
create policy oferta_crm_leads_update on public.crm_leads
  as restrictive for update to authenticated
  using (public.fn_pode_ver_funil(organization_id, pipeline_id))
  with check (public.fn_pode_ver_funil(organization_id, pipeline_id));
drop policy if exists oferta_crm_leads_delete on public.crm_leads;
create policy oferta_crm_leads_delete on public.crm_leads
  as restrictive for delete to authenticated
  using (public.fn_pode_ver_funil(organization_id, pipeline_id));

drop policy if exists oferta_conversations on public.conversations;
drop policy if exists oferta_conversations_select on public.conversations;
create policy oferta_conversations_select on public.conversations
  as restrictive for select to authenticated
  using (public.fn_pode_ver_conversa_da_oferta(organization_id, channel_session_id));
drop policy if exists oferta_conversations_insert on public.conversations;
create policy oferta_conversations_insert on public.conversations
  as restrictive for insert to authenticated
  with check (public.fn_pode_ver_conversa_da_oferta(organization_id, channel_session_id));
drop policy if exists oferta_conversations_update on public.conversations;
create policy oferta_conversations_update on public.conversations
  as restrictive for update to authenticated
  using (public.fn_pode_ver_conversa_da_oferta(organization_id, channel_session_id))
  with check (public.fn_pode_ver_conversa_da_oferta(organization_id, channel_session_id));
drop policy if exists oferta_conversations_delete on public.conversations;
create policy oferta_conversations_delete on public.conversations
  as restrictive for delete to authenticated
  using (public.fn_pode_ver_conversa_da_oferta(organization_id, channel_session_id));

-- O atendente nem vê no seletor a oferta em que não está.
drop policy if exists oferta_crm_pipelines on public.crm_pipelines;
create policy oferta_crm_pipelines on public.crm_pipelines
  as restrictive for select to authenticated
  using (public.fn_pode_ver_funil(organization_id, id));

-- O departamento (setor) ganha o kanban dele.
alter table public.attendant_sectors
  add column if not exists pipeline_id uuid;

do $migration_9719$ begin
  alter table public.attendant_sectors
    add constraint attendant_sectors_pipeline_mesma_org
    foreign key (organization_id, pipeline_id)
    references public.crm_pipelines (organization_id, id)
    on delete set null (pipeline_id);
exception when duplicate_object then null; end $migration_9719$;

do $migration_9719_cmt$ begin
  if to_regclass('public.pipeline_members') is not null then
    comment on table public.pipeline_members is
      'Quem trabalha em cada oferta (funil). Funil sem linha aqui = aberto a toda a equipe. Lido por fn_pode_ver_funil; escrito pelas rotas de equipe (admin), pelo service role (migration 9719).';
  end if;
  if to_regclass('public.attendant_sectors') is not null then
    comment on column public.attendant_sectors.pipeline_id is
      'O kanban (funil) do departamento. Nulo = o setor não tem funil próprio (migration 9719).';
  end if;
end $migration_9719_cmt$;
