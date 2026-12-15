-- manifest: Distribuidor do construtor (fork do Giovane). A escolha do atendente conta, por bloco, quantos leads cada um recebeu hoje (`followup_enrollment_events` com `event_type = 'distribuido'`). Índice parcial para essa contagem não varrer a trilha inteira de eventos. Idempotente.
create index if not exists followup_enrollment_events_distribuido
  on public.followup_enrollment_events (organization_id, node_id, created_at)
  where event_type = 'distribuido';
