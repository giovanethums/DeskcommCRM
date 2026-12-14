-- manifest: a D-API entra como provedor de canal `dapi` (fork do Giovane). O número é pareado UMA vez no painel da D-API e o CRM só se liga à sessão pela API (sessionId + chave cifrada), sem QR Code: um aparelho pareado em dois lugares derruba o número. Colunas nullable, vocabulário de `channel_sessions.provider` e de `webhook_events_log.provider` alargados, ramo próprio no `provider_ref_check` e índice único do sessionId entre conexões ativas. `conversations.channel` não muda: a conversa continua `whatsapp`. Idempotente.

alter table public.channel_sessions
  add column if not exists dapi_session_id text,
  add column if not exists dapi_api_key_encrypted bytea;

-- Cada troca de constraint num bloco `do`: o update.sh roda sem ON_ERROR_STOP,
-- e um drop solto seguido de um add que falha deixaria a tabela sem guarda.
do $migration_9718$
begin
  alter table public.channel_sessions drop constraint if exists channel_sessions_provider_check;
  alter table public.channel_sessions add constraint channel_sessions_provider_check
    check (provider = any (array['waha'::text, 'meta_cloud'::text, 'zernio'::text,
                                 'wacalls'::text, 'zernio_social'::text, 'datafy'::text,
                                 'telegram'::text, 'webchat'::text, 'dapi'::text]));

  alter table public.channel_sessions drop constraint if exists channel_sessions_provider_ref_check;
  alter table public.channel_sessions add constraint channel_sessions_provider_ref_check check (
    (provider = 'waha'       and waha_session_name    is not null) or
    (provider = 'meta_cloud' and meta_phone_number_id is not null) or
    (provider in ('zernio', 'zernio_social') and zernio_account_id is not null) or
    (provider = 'wacalls'    and wacalls_session_id    is not null) or
    (provider = 'datafy'     and datafy_phone_number_id is not null) or
    (provider = 'telegram'   and telegram_bot_id      is not null) or
    (provider = 'webchat'    and webchat_public_key   is not null) or
    (provider = 'dapi'       and dapi_session_id      is not null)
  );
end
$migration_9718$;

do $migration_9718_wel$
begin
  alter table public.webhook_events_log drop constraint if exists webhook_events_log_provider_check;
  alter table public.webhook_events_log add constraint webhook_events_log_provider_check check (provider in (
    'waha', 'nuvemshop', 'generic', 'meta_cloud', 'zernio', 'datafy', 'dapi',
    'stripe', 'asaas', 'efi', 'telegram', 'loja_integrada'
  ));
end
$migration_9718_wel$;

create unique index if not exists channel_sessions_dapi_session_id_ativo_unique
  on public.channel_sessions (dapi_session_id)
  where archived_at is null and dapi_session_id is not null;

do $migration_9718_cmt$
begin
  if to_regclass('public.channel_sessions') is not null then
    comment on column public.channel_sessions.dapi_session_id is
      'sessionId da D-API (número pareado no painel da D-API, nunca por QR no CRM). É o sessionRef deste canal.';
    comment on column public.channel_sessions.dapi_api_key_encrypted is
      'Chave da API da D-API, cifrada por fn_encrypt_oauth. Nunca volta à tela depois de gravada.';
  end if;
end
$migration_9718_cmt$;
