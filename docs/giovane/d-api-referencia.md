# D-API — referência para o adaptador

Fonte: especificação OpenAPI oficial (`https://docs.d-api.cloud/api-reference/openapi.json`, 135 rotas) e as páginas de webhooks de `docs.d-api.cloud`, lidas em 14/12/2026.

## Base

- URL: `https://api.d-api.cloud`
- Autenticação: header `Authorization: <API_KEY>` (chave secreta da conta; não usar a `pk_live_`)
- Cada número conectado é uma **sessão**, identificada por `sessionId`. O número é pareado uma única vez no painel da D-API; o CRM só guarda `sessionId` + chave. **O CRM nunca pede QR Code.**

## Envio

Todas as rotas recebem `sessionId` e `to` (número/JID) no corpo. Mídia é passada como URL ou base64 no campo do tipo. Todas aceitam `contextInfo` (responder a uma mensagem: `stanzaId`, `participant`, `quotedMessage`), `async` e `sequential`.

| Tipo | Rota | Campos próprios |
| --- | --- | --- |
| Texto | `POST /api/v1/messages/send/text` | `text`, `linkPreview` |
| Imagem | `POST /api/v1/messages/send/image` | `image`, `caption`, `viewOnce` |
| Áudio / nota de voz | `POST /api/v1/messages/send/audio` | `audio`, `ptt` (true = nota de voz) |
| Vídeo | `POST /api/v1/messages/send/video` | `video`, `caption`, `ptv`, `gifPlayback` |
| Documento | `POST /api/v1/messages/send/document` | `document`, `fileName`, `mimetype`, `caption` |
| Sticker, localização, contato, enquete, reação, álbum | `POST /api/v1/messages/send/{tipo}` | — |
| Lista, carrossel, botão PIX | `POST /api/v1/interactive/send/{list,carousel,pix}` | Base para os blocos Menu, Carrossel e Botão PIX |

Outras úteis: `POST /api/v1/chats/read` (visto azul por `messageIds`), `POST /api/v1/chats/presence` (`typing`, `recording`, `paused`, com `durationMs`), `PUT /api/v1/messages/{messageId}` (editar), `DELETE /api/v1/chats/messages/{messageId}`, `POST /api/v1/media/download` (baixar mídia recebida: `media_key`, `direct_path`/`url`, `media_type`, `mimetype`, `base64`), `GET /api/v1/sessions/{sessionId}` (estado da sessão), `GET /api/v1/limits/{sessionId}`.

## Webhooks

- Configuração por sessão: `POST /api/v1/sessions/{sessionId}/webhook-config` com `{ enabled, type: "single" | "per_event", events: { "<evento>": { enabled, webhookUrl } } }`.
- **Um URL por evento.** Não há envio do mesmo evento para dois destinos: Datacrazy e CRM não recebem o mesmo número ao mesmo tempo sem um repetidor.
- Assinatura opcional HMAC do corpo no header `X-DAPI-Signature`; headers próprios (ex.: `Authorization`) configuráveis.
- Envelope: `event`, `sessionId`, `data`, `timestamp` (ISO 8601 UTC), `traceId`.
- Reentrega: até 7 tentativas (≈5 s a 160 s); 404/410 = falha permanente; 30 s de timeout; deduplicação de 5 min. Responder 2xx rápido e processar depois (encaixa no `event_log` do Deskcomm).
- Eventos usados pelo adaptador: `messages.received` (edições chegam aqui com `type: "edited_message"`), `messages.sent`, `message.delivered`, `message.read`, `message.deleted`, `connection.status`, `logged_out`, `call.*`.

## Pendente

- Payload detalhado de `messages.received` (campos de mídia) e formato exato de `X-DAPI-Signature` — ler as páginas `webhooks/messages-received.md` e `webhooks/seguranca.md` ao implementar a ingestão.
