-- manifest: métricas por bloco do fluxo (fork do Giovane). `fn_metricas_do_fluxo` devolve, por bloco, quantos entraram, avançaram, estão parados ou saíram; por caminho do randomizador, quantos entraram e quantos pagaram (negócio ganho) com o valor; e a lista de criativos (anúncio de origem do contato: ad_id, utm_ad ou utm_content) para filtrar. Só service_role: a rota exige gerente e passa a organização da sessão. Índice para a leitura por fluxo e data. Idempotente.

create index if not exists followup_enrollments_org_pointer_started
  on public.followup_enrollments (organization_id, pointer_id, started_at);

create or replace function public.fn_metricas_do_fluxo(
  p_org uuid,
  p_pointer uuid,
  p_desde timestamptz,
  p_ate timestamptz,
  p_criativo text default null
)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_resultado jsonb;
begin
  with insc as (
    select e.id, e.status, e.current_node_id, e.contact_id, e.lead_id, e.started_at,
           coalesce(nullif(c.source_metadata->>'ad_id', ''),
                    nullif(c.source_metadata->>'utm_ad', ''),
                    nullif(c.source_metadata->>'utm_content', '')) as criativo,
           nullif(c.source_metadata->>'ad_title', '') as titulo
      from public.followup_enrollments e
      join public.contacts c on c.id = e.contact_id and c.organization_id = e.organization_id
     where e.organization_id = p_org
       and e.pointer_id = p_pointer
       and e.started_at >= p_desde
       and e.started_at < p_ate
  ),
  filtradas as (
    select * from insc
     where p_criativo is null
        or (p_criativo = '__sem_criativo__' and criativo is null)
        or criativo = p_criativo
  ),
  -- O negócio ganho de cada inscrição: o da inscrição; sem vínculo, um ganho do contato depois que ela começou.
  ganho as (
    select f.id as enrollment_id,
           (select l.value_cents from public.crm_leads l
             where l.organization_id = p_org and l.status = 'won'
               and (l.id = f.lead_id or (f.lead_id is null and l.contact_id = f.contact_id and l.closed_at >= f.started_at))
             order by l.closed_at desc nulls last limit 1) as valor,
           exists (select 1 from public.crm_leads l
             where l.organization_id = p_org and l.status = 'won'
               and (l.id = f.lead_id or (f.lead_id is null and l.contact_id = f.contact_id and l.closed_at >= f.started_at))) as ganhou
      from filtradas f
  ),
  ev as (
    select ev.enrollment_id, ev.node_id, ev.event_type, ev.payload
      from public.followup_enrollment_events ev
      join filtradas f on f.id = ev.enrollment_id
     where ev.organization_id = p_org and ev.node_id is not null
  ),
  por_no as (
    select node_id,
           count(distinct enrollment_id) as entraram,
           count(distinct enrollment_id) filter (where event_type = 'node_advanced') as avancaram
      from ev group by node_id
  ),
  parados as (
    select current_node_id as node_id,
           count(*) filter (where status not in ('completed', 'cancelled', 'dead')) as parados,
           count(*) filter (where status in ('cancelled', 'dead')) as sairam,
           count(*) filter (where status = 'completed') as concluiram
      from filtradas group by current_node_id
  ),
  caminhos as (
    select ev.node_id, ev.payload->>'class' as caminho,
           count(distinct ev.enrollment_id) as entraram,
           count(distinct ev.enrollment_id) filter (where g.ganhou) as pagaram,
           coalesce(sum(g.valor) filter (where g.ganhou), 0) as valor_cents
      from ev join ganho g on g.enrollment_id = ev.enrollment_id
     where ev.event_type = 'node_advanced' and ev.payload ? 'class'
     group by ev.node_id, ev.payload->>'class'
  ),
  criativos as (
    select i.criativo, max(i.titulo) as titulo, count(*) as entraram,
           count(*) filter (where exists (
             select 1 from public.crm_leads l
              where l.organization_id = p_org and l.status = 'won'
                and (l.id = i.lead_id or (i.lead_id is null and l.contact_id = i.contact_id and l.closed_at >= i.started_at)))) as pagaram
      from insc i group by i.criativo
  )
  select jsonb_build_object(
    'inscricoes', (select count(*) from filtradas),
    'pagaram', (select count(*) from ganho where ganhou),
    'valor_cents', (select coalesce(sum(valor), 0) from ganho where ganhou),
    'nos', coalesce((
      select jsonb_agg(jsonb_build_object(
               'node_id', coalesce(n.node_id, p.node_id),
               'entraram', coalesce(n.entraram, 0),
               'avancaram', coalesce(n.avancaram, 0),
               'parados', coalesce(p.parados, 0),
               'sairam', coalesce(p.sairam, 0),
               'concluiram', coalesce(p.concluiram, 0)))
        from por_no n full join parados p on p.node_id = n.node_id), '[]'::jsonb),
    'caminhos', coalesce((
      select jsonb_agg(jsonb_build_object('node_id', node_id, 'caminho', caminho, 'entraram', entraram,
                                          'pagaram', pagaram, 'valor_cents', valor_cents))
        from caminhos), '[]'::jsonb),
    'criativos', coalesce((
      select jsonb_agg(jsonb_build_object('criativo', criativo, 'titulo', titulo, 'entraram', entraram, 'pagaram', pagaram)
                       order by entraram desc)
        from criativos), '[]'::jsonb)
  ) into v_resultado;
  return v_resultado;
end;
$$;

revoke execute on function public.fn_metricas_do_fluxo(uuid, uuid, timestamptz, timestamptz, text) from public, anon, authenticated;
grant execute on function public.fn_metricas_do_fluxo(uuid, uuid, timestamptz, timestamptz, text) to service_role;
