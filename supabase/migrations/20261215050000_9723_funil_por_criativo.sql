-- manifest: funil por criativo (fork do Giovane). O criativo do x1 é identificado pela mensagem de entrada (o texto pronto do anúncio). O negócio passa a guardar em source_metadata.mensagem_de_entrada a mensagem que o criou (fn_lead_mensagem_de_entrada, chamada no nascimento); os negócios dos últimos 180 dias são preenchidos pela última mensagem recebida até o nascimento. fn_funil_por_criativo conta, por mensagem de entrada (sem acento/caixa/pontuação), quantos negócios há em cada etapa do funil. fn_metricas_do_fluxo (9722) passa a usar a mensagem de entrada como criativo. Só service_role nas definer; as rotas exigem gerente. Idempotente.

-- A chave do criativo: a mensagem de entrada sem acento, caixa, pontuação nem espaço repetido.
create or replace function public.fn_chave_da_mensagem_de_entrada(p_texto text)
returns text
language sql
immutable
set search_path = public
as $$
  select nullif(btrim(regexp_replace(
           lower(translate(coalesce(p_texto, ''),
             'ÁÀÂÃÄáàâãäÉÈÊËéèêëÍÌÎÏíìîïÓÒÔÕÖóòôõöÚÙÛÜúùûüÇçÑñ',
             'AAAAAaaaaaEEEEeeeeIIIIiiiiOOOOOoooooUUUUuuuuCcNn')),
           '[^a-z0-9]+', ' ', 'g')), '');
$$;
revoke execute on function public.fn_chave_da_mensagem_de_entrada(text) from public, anon;
grant execute on function public.fn_chave_da_mensagem_de_entrada(text) to authenticated, service_role;

-- Grava no negócio recém-nascido a mensagem que o criou (só se ainda não tem).
create or replace function public.fn_lead_mensagem_de_entrada(p_org uuid, p_lead uuid, p_message uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  update public.crm_leads l
     set source_metadata = coalesce(l.source_metadata, '{}'::jsonb)
           || jsonb_build_object('mensagem_de_entrada', left(btrim(coalesce(m.body, '')), 300))
    from public.messages m
   where l.organization_id = p_org and l.id = p_lead
     and m.organization_id = p_org and m.id = p_message and m.direction = 'inbound'
     and m.contact_id = l.contact_id
     and not (coalesce(l.source_metadata, '{}'::jsonb) ? 'mensagem_de_entrada');
end;
$$;
revoke execute on function public.fn_lead_mensagem_de_entrada(uuid, uuid, uuid) from public, anon, authenticated;
grant execute on function public.fn_lead_mensagem_de_entrada(uuid, uuid, uuid) to service_role;

-- O funil por criativo: por mensagem de entrada, quantos negócios em cada etapa.
create or replace function public.fn_funil_por_criativo(p_org uuid, p_pipeline uuid, p_desde timestamptz, p_ate timestamptz)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v jsonb;
begin
  with leads as (
    select l.id, l.stage_id, nullif(l.source_metadata->>'mensagem_de_entrada', '') as texto
      from public.crm_leads l
     where l.organization_id = p_org and l.pipeline_id = p_pipeline
       and l.created_at >= p_desde and l.created_at < p_ate
  ),
  com_chave as (
    select id, stage_id, texto, public.fn_chave_da_mensagem_de_entrada(texto) as chave from leads
  ),
  por_etapa as (
    select chave, stage_id, count(*) as n from com_chave where chave is not null group by chave, stage_id
  ),
  grupos as (
    select chave, count(*) as total, mode() within group (order by texto) as texto
      from com_chave where chave is not null group by chave
  )
  select jsonb_build_object(
    'total', (select count(*) from leads),
    'sem_mensagem', (select count(*) from com_chave where chave is null),
    'criativos', coalesce((
      select jsonb_agg(jsonb_build_object(
               'chave', g.chave, 'texto', g.texto, 'total', g.total,
               'etapas', (select jsonb_object_agg(p.stage_id, p.n) from por_etapa p where p.chave = g.chave))
             order by g.total desc)
        from (select * from grupos order by total desc limit 50) g), '[]'::jsonb)
  ) into v;
  return v;
end;
$$;
revoke execute on function public.fn_funil_por_criativo(uuid, uuid, timestamptz, timestamptz) from public, anon, authenticated;
grant execute on function public.fn_funil_por_criativo(uuid, uuid, timestamptz, timestamptz) to service_role;

-- Negócios que já existem (últimos 180 dias): a última mensagem recebida do contato
-- até o nascimento do negócio (no máximo 1 dia antes). Sem mensagem, grava vazio
-- para não reprocessar a cada atualização.
update public.crm_leads l
   set source_metadata = coalesce(l.source_metadata, '{}'::jsonb) || jsonb_build_object('mensagem_de_entrada', coalesce((
         select left(btrim(coalesce(m.body, '')), 300) from public.messages m
          where m.organization_id = l.organization_id and m.contact_id = l.contact_id
            and m.direction = 'inbound'
            and m.created_at <= l.created_at + interval '1 minute'
            and m.created_at >= l.created_at - interval '1 day'
          order by m.created_at desc limit 1), ''))
 where l.contact_id is not null
   and l.created_at >= now() - interval '180 days'
   and not (coalesce(l.source_metadata, '{}'::jsonb) ? 'mensagem_de_entrada');

-- As métricas por bloco (9722) passam a usar a mensagem de entrada como criativo.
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
           -- Criativo: a mensagem de entrada do negócio (o texto pronto do anúncio, 9723);
           -- sem ela, o anúncio gravado no contato (Meta) ou a UTM do link.
           coalesce(public.fn_chave_da_mensagem_de_entrada(nullif(nl.source_metadata->>'mensagem_de_entrada', '')),
                    nullif(c.source_metadata->>'ad_id', ''),
                    nullif(c.source_metadata->>'utm_ad', ''),
                    nullif(c.source_metadata->>'utm_content', '')) as criativo,
           coalesce(nullif(nl.source_metadata->>'mensagem_de_entrada', ''), nullif(c.source_metadata->>'ad_title', '')) as titulo
      from public.followup_enrollments e
      join public.contacts c on c.id = e.contact_id and c.organization_id = e.organization_id
      left join public.crm_leads nl on nl.id = e.lead_id and nl.organization_id = e.organization_id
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
