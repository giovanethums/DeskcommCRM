# Plano de adaptação — CRM do Giovane sobre o DeskcommCRM

Base: fork `giovanethums/DeskcommCRM` (cópia de `melgarafael/DeskcommCRM`, dez/2026).
Objetivo: substituir o Datacrazy e servir a qualquer modelo de x1 (COD, low ticket, produto digital, outros países), conectado à Dashfull por API e webhooks.

## Regra de trabalho

- **Desligar em vez de apagar.** O Deskcomm já tem módulos instaláveis, recursos opcionais e a tela "Quais menus aparecem". O que não usamos é desligado, não removido do código.
- **Código nosso separado.** As peças novas ficam em pastas próprias (`lib/giovane/...`, adaptadores e nós novos). Assim conseguimos trazer as atualizações do Deskcomm original (merge da `main` dele) sem conflito.
- **Apagar só quando atrapalhar.** Remoção de código só se uma peça quebrar ou pesar de verdade.
- **Doutrina do projeto vale.** Migrations versionadas, isolamento por organização e testes antes de cada entrega (ver `CLAUDE.md`).

## O que fica (já existe e serve)

| Área | Onde está | Uso para nós |
| --- | --- | --- |
| Chat ao vivo, contatos, conversas | `app/app/inbox`, `lib/inbox`, `lib/contacts` | Atendimento x1 |
| Kanban e funis | `app/app/kanban`, `lib/pipelines` | Etapas de venda e pós-venda |
| Equipe, papéis, "Atendente só vê os seus" | `lib/team`, recursos opcionais | Acesso por papel |
| Agentes de IA | `lib/ai`, `lib/agent-engine` | IA de vendas e cobrança |
| Construtor visual de fluxos (follow-up) | `app/app/ai/followups/[id]` (FlowBuilder, React Flow), `lib/followup/engine.ts` | Base do nosso construtor |
| Nós já prontos | Gatilho, Espera, Condição, Ação, Classificar (IA), Coletar, Aguardar resposta, Repetir, Mover lead, Etiqueta, Tarefa interna, Habilidade, Fim | Reaproveitados |
| Conversões Meta e Google, captura de clique/origem | `lib/conversoes`, `lib/plataformas-de-anuncio` | Rastreio por criativo |
| Servidor MCP e API v1 | `app/api/mcp`, `lib/mcp`, `app/api/v1` | Controle por fora e integração Dashfull |
| Transcrição de áudio, link de pagamento, chamada de voz e fila de ligações | recursos opcionais | IA de ligação e cobrança |
| Auditoria, custo e teto de gasto de IA | `lib/audit`, recursos opcionais | Controle |

## O que é desligado

Hotelaria, Honorários, Comandas, Catálogo de serviços, Lista de espera, Reservas, Ouvidoria, Amigo (clínicas), Cadências de e-mail, Campanha por e-mail, Propostas comerciais, Empresas e pessoas (B2B), Revisão por quilometragem, Agências, Loja Integrada, Nuvemshop, Chat no site, Robô do Telegram, Google Agenda, Agenda do Outlook, Videochamada Jitsi, API oficial da Meta (decisão: só conexão não oficial). Telefonia SIP fica desligada até a decisão da IA de ligação.

## O que construímos

| Ordem | Peça | Situação no Deskcomm |
| --- | --- | --- |
| 1 | Adaptador D-API (conexão, envio, recebimento, mídia, status). **Sem QR Code no CRM:** o número é conectado uma única vez na D-API e o CRM só se liga a essa conexão pela API (chave e ID da instância), como o Datacrazy faz. O celular nunca fica pareado em dois lugares, o que derruba número. O WAHA continua disponível: cada número escolhe a conexão (D-API ou WAHA) | Não existe; os adaptadores ficam em `lib/channels/adapters` (WAHA, Meta, Telegram...) |
| 2 | Construtor de fluxos completo: blocos que faltam (Mensagem com mídia e áudio, Randomizador, API/Webhook, Operações de campo, JavaScript, Menu, Carrossel, Botão PIX, Pagamento, Venda aprovada, Entrega de produto digital, Distribuidor, Intervalo inteligente, Pixel, Ligar, Departamento, Conexão de fluxo, Mídia por IA) | Existe o editor e o motor; faltam esses blocos |
| 2b | Conversor Datacrazy → CRM: lê as automações do Datacrazy (só leitura), traduz cada bloco para o equivalente e importa como rascunho, com a lista de pendências | O Deskcomm já importa/exporta fluxo no formato dele (`lib/followup/portabilidade.ts`); falta o tradutor do formato do Datacrazy |
| 3 | Simulador de fluxo (responder como lead, pular esperas, simular eventos da Dashfull, ver o caminho e a resposta da IA, sem enviar nada) | **Feito (14/12/2026)**: botão "Simular" no construtor (`lib/followup/simulador.ts`). Usa a mesma decisão de caminho do motor; a classe da IA e o resultado da API são escolhidos por quem simula; a mensagem de IA mostra a instrução (o texto real da IA se testa no "Testar" do agente) |
| 4 | Métricas por bloco (entraram, parados, avançaram) com filtro por criativo; randomizador medido até o pagamento | **Feito (14/12/2026)**: botão "Métricas" no construtor; `fn_metricas_do_fluxo` (migration 9722). Pagou = negócio ganho; no nutra isso passa a valer quando a Dashfull marcar o pagamento (item 6). Criativo = anúncio de origem do contato (Meta CTWA ou utm_ad/utm_content); TikTok/Kwai entram com o item 5 |
| 5 | Rastreio automático do criativo no lead (ctwa_clid, ID/link do anúncio, mídia) + conversão para Meta, TikTok, Kwai, Google | **Recorte decidido (15/12/2026)**: só medir o funil por criativo; o envio da conversão a TikTok/Kwai a presell já faz. **Feito**: o criativo é a mensagem de entrada (texto pronto do anúncio), gravada no negócio ao nascer (`mensagem_de_entrada`, migration 9723, com os negócios dos últimos 180 dias preenchidos). Funil: botão "Por criativo" no quadro (etapa × mensagem). Métricas por bloco do fluxo também filtram por ela |
| 6 | Integração Dashfull (pedido, pagamento, status, presell) por API e webhooks | **Não construir agora (decisão de 15/12/2026)**: o CRM vai para dentro da Dashfull, e aí a comunicação passa a ser interna (o pedido muda → o card da Cobrança anda; Pago → negócio ganho). Até lá, "pagou" nas métricas vem do bloco Venda aprovada ou de marcar o negócio como ganho |
| 7 | Tradutor de fluxo (cópia por idioma e moeda, mídia incluída) | **Feito (15/12/2026)**: botão "Traduzir" no construtor cria cópia em rascunho (`lib/followup/tradutor.ts`, rota `traduzir`). IA do agente padrão traduz o que o cliente lê; preço por tabela (não câmbio); variável/link conferidos. Mídia (áudio, vídeo, imagem) não é traduzida: aparece na lista de pendências para trocar |
| 8 | Gerenciador de anúncios Meta e TikTok dentro do CRM | Não existe |
| 9 | MCP de controle da operação: proxy, aquecimento de chip, conexões D-API | Base MCP existe; ferramentas novas. Ver "Comando único do número" abaixo |

## Pendências

- Onde roda: o Deskcomm precisa de Supabase (nuvem ou no servidor) e de um servidor com Docker. Definir hospedagem antes da primeira entrega em produção.
- Confirmar o que o painel da Dashfull já mostra.
- Confirmar se ProxyBR, MiOn e ChipFlow têm API; até onde vai a API local do MoreLogin.

## Blocos do construtor — decisões (14/12/2026)

Prontos: Randomizador, API, Operações de campos, Departamento, Distribuidor, Notificar equipe, Venda aprovada, Pixel (Meta), Conexão de fluxo, Menu, Carrossel e Botão PIX (14/12/2026). JavaScript fica para depois (risco de segurança sem caixa de areia; os outros blocos cobrem quase tudo).

Como ficou cada um:
- Distribuidor: divide os leads do dia por porcentagem entre os atendentes escolhidos; passa a conversa, a carteira e o negócio para quem recebeu (o mais atrasado na cota do dia recebe primeiro).
- Notificar equipe: manda o resumo do negócio ao WhatsApp da equipe (Configurações › Avisos); o título do bloco é o motivo.
- Venda aprovada: grava o valor e move o negócio para a etapa de ganho. A compra sai sozinha para Meta/Google quando conectados.
- Pixel: envia um evento padrão da Meta (Lead, Início de compra etc.) uma vez por lead, só para quem veio de anúncio da Meta. TikTok e Kwai entram com o item 5.
- Conexão de fluxo: encerra este fluxo e inscreve o contato em outro publicado.
- Menu, Carrossel, Botão PIX: saem pela D-API. A resposta ao menu chega como o título da opção; para ramificar, ligar o Menu a um bloco Resposta (texto) com uma regra "igual a" por opção.
- Intervalo inteligente: já existe no bloco Espera, modo inteligente (escolhe o momento dentro de uma faixa; resposta do lead corta).
- Entrega de produto digital: bloco Mensagem com o link ou o arquivo do produto, mais Editar tag "produto entregue".

Ligar (IA de voz) fica por último, depois de todo o resto pronto (decisão de 14/12/2026).

| Bloco | Decisão | Onde vale |
| --- | --- | --- |
| Ligar | Construir: a IA de voz (agente da D-API) liga para o lead com o resumo da conversa | Nutra e info |
| Departamento | Construir, prioridade alta: manda a conversa para um setor (ex.: cobrança). O Deskcomm já tem setores, distribuição entre os atendentes do setor e o modo "vê só as suas / as do seu setor". Falta: kanban por departamento e acesso por oferta (funil) — cada cobrador vê só os leads dele, salvo acesso dado | Nutra e info |
| Distribuidor | Construir: divide os leads do dia entre atendentes por porcentagem (como o do Datacrazy) | Nutra e info |
| Notificar equipe | Construir | Nutra e info |
| Venda aprovada e Pixel | Construir para x1 de info. No nutra quem marca a venda e manda ao TikTok é a presell da Dashfull: o conversor do funil nutra NÃO usa estes blocos | Info |
| Menu, Carrossel, Botão PIX | Construir, depois dos acima | Info |
| Pagamento por gateway, mídia por IA | Depois | — |

## Acesso por oferta e departamentos (14/12/2026)

Feito (migration 9719):
- `pipeline_members`: quem trabalha em cada oferta (funil). Oferta sem ninguém = aberta a todos.
- Políticas restritivas no banco: o atendente só vê/edita negócio, conversa (pela oferta do número) e funil da oferta dele. Mensagens, atividades e vínculos herdam. Gerente e admin veem tudo. Provado em `tests/invariants/acesso-por-oferta.test.ts`.
- Configurações › Funis: seção "Quem trabalha nesta oferta".
- Setor (departamento) com kanban próprio (`attendant_sectors.pipeline_id`), em Equipe › Setores.
- Bloco Departamento no construtor (`set_sector`), pela mesma régua da automação.
- Já existia no Deskcomm e vale junto: distribuição entre os atendentes do setor, e "vê só as suas / as do seu setor".

Fechado (migration 9720): vendas registradas, propostas e itens, tarefas, anexos do negócio, mensagens agendadas e notas da conversa herdam a oferta do negócio ou da conversa por políticas restritivas. Conferência rota a rota: as rotas por id (notas, anexos e mídia, participantes, transferência, resumo do contato, cadências, agenda) leem pela sessão e já obedecem à regra; o service role só assina o link do arquivo depois dessa leitura. Relatórios abertos a atendente (`reports/*`, `metrics/funil|serie|metas`) leem pela sessão; os que leem pelo service role (`metrics/lost`, `contacts/[id]/personal`, propostas `send`) exigem gerente, que vê todas as ofertas. A busca devolve só ids e a tela lê pela sessão. Prova: `tests/invariants/acesso-por-oferta.test.ts`.

Decisão: tokens de integração e ferramentas MCP valem para a organização inteira. Só o admin cria token, e a IA de vendas precisa enxergar a oferta que atende. Restringir um token a uma oferta fica para quando houver um caso real.


## Comando único do número (decisão de 14/12/2026)

O aquecedor será próprio, dentro da Dashfull, construído DEPOIS do CRM. O objetivo é um comando só levar o número do aquecimento até a venda: número aquecido → conecta na D-API (sem QR no CRM) → cria a conexão no CRM já com a oferta (funil de entrada) → liga a presell da Dashfull.

O que o CRM já deixa pronto (feito em 14/12/2026):
- ferramenta MCP `crm_connect_api_number` (só admin, só por chave de integração, fora do turno da IA): recebe sessão, chave, segredo e `pipeline_id`; chave e segredo não vão para o registro;
- a oferta escolhida na conexão, na tela (Conexões › Números pela API › "Oferta (funil de entrada)") e no comando: grava `channel_sessions.entry_pipeline_id`; oferta de outra conta ou arquivada é recusada antes de mexer na entrega;
- o gatilho "Quando um número de WhatsApp for conectado" (`channel.connected`) nas automações: uma regra com webhook de saída para a Dashfull recebe `channel_session_id`, `session_id`, `phone_number`, `pipeline_id` e `reconectado`.

Falta só do lado da Dashfull: criar o endereço que recebe esse aviso e liga a presell.

O aquecedor, quando existir, só precisa chamar essa ferramenta quando o número terminar de aquecer.
