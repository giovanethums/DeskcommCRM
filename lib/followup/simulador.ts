/**
 * Simulador de fluxo (fork do Giovane).
 *
 * Roda o grafo do construtor — o rascunho na tela, antes de publicar — SEM
 * enviar nada e SEM gravar nada: é para testar o caminho. Cada decisão de
 * caminho é do MESMO `processNode` do motor (condição, randomizador, resposta
 * por texto, repetição, espera, fim), então o que o simulador escolhe é o que o
 * motor escolheria com os mesmos fatos.
 *
 * O que o motor faz fora do `processNode` aqui é simulado:
 *  - mensagens viram balões (texto com `{{variável}}` resolvida; mensagem de IA
 *    mostra a instrução que a IA recebe);
 *  - esperas param e esperam "Pular espera" ou uma resposta do lead;
 *  - classificar com IA e chamada de API perguntam a quem simula o desfecho;
 *  - mover no funil, tag, campos e venda aprovada mudam o lead SIMULADO, para
 *    as condições seguintes enxergarem a mudança;
 *  - eventos de fora (pedido pago na Dashfull, tag, campo) entram pelo
 *    `aplicarEvento` — o lead muda e o fluxo segue de onde está.
 *
 * Módulo puro: sem banco, sem rede, sem relógio de verdade (o relógio é o da
 * simulação, que anda quando uma espera é pulada).
 */
import { renderTemplate } from "@/lib/automation/template";

import { type FlowGraph, type FlowNode, type NodeType, nodeBranches, NO_REPLY_BRANCH_ID, HTTP_SUCESSO_BRANCH_ID } from "./graph-schema";
import { classEdgeMatch, processNode, selectEdge, type EnrollmentRow, type LeadFacts, type NodeResult } from "./node-handlers";
import { calcularCampos } from "./operacoes-de-campo";

export type Bolha = { de: "fluxo" | "lead" | "sistema"; texto: string; no_id?: string };

export type Pendencia =
  | { tipo: "espera"; no_id: string; ate: string }
  | { tipo: "resposta"; no_id: string; ate: string }
  | { tipo: "classificar"; no_id: string; opcoes: Array<{ id: string; rotulo: string }> }
  | { tipo: "api"; no_id: string };

export interface LeadSimulado extends LeadFacts {
  status?: "open" | "won" | "lost";
  value_text?: string | null;
}

export interface EstadoDaSimulacao {
  no_atual: string | null;
  lead: LeadSimulado;
  bolhas: Bolha[];
  /** Os nós por onde passou, na ordem. */
  trilha: string[];
  pendencia: Pendencia | null;
  fim: string | null;
  /** Relógio da simulação (ISO). Anda quando uma espera é pulada. */
  agora: string;
  passos: number;
  ultima_resposta: string | null;
  repeticoes: Record<string, { feitas: number; total: number | null }>;
  /** Semente do randomizador: uma simulação nova pode sortear outro caminho. */
  semente: string;
}

/** Teto de passos por ação de quem simula: um laço no grafo para aqui, com aviso. */
const TETO_DE_PASSOS = 200;

const noDe = (g: FlowGraph, id: string | null) => (id ? (g.nodes.find((n) => n.id === id) ?? null) : null);

function contexto(lead: LeadSimulado): Record<string, unknown> {
  return {
    lead: { custom_fields: lead.custom_fields ?? {}, tags: lead.tags, status: lead.status ?? "open" },
    contact: { name: lead.contact_name ?? "" },
  };
}

function enrollmentDe(e: EstadoDaSimulacao): EnrollmentRow {
  return { id: e.semente, organization_id: "simulacao", steps_taken: e.passos } as unknown as EnrollmentRow;
}

function com(e: EstadoDaSimulacao, ...bolhas: Bolha[]): EstadoDaSimulacao {
  return { ...e, bolhas: [...e.bolhas, ...bolhas] };
}

/** O balão da mensagem que o nó mandaria. */
function mensagemDoNo(node: FlowNode, lead: LeadSimulado, fixo?: string): string | null {
  const r = (t: string) => renderTemplate(t, contexto(lead));
  if (fixo) return fixo;
  switch (node.type) {
    case "action":
      if (node.config.mode === "text") return r(node.config.body) + (node.config.media_name || node.config.media_url ? `\n📎 ${node.config.media_name ?? node.config.media_url}` : "");
      if (node.config.mode === "ai_message") return `🤖 A IA escreve a mensagem com esta instrução: "${node.config.prompt_hint}"`;
      return "📄 Modelo aprovado do WhatsApp";
    case "menu":
      return `${r(node.config.texto)}\n[${node.config.botao}]\n${node.config.opcoes.map((o) => `• ${o.titulo}`).join("\n")}`;
    case "carousel":
      return `${r(node.config.texto)}\n${node.config.cards.map((c, i) => `🖼 Card ${i + 1}: ${r(c.texto)} ${c.botoes.map((b) => `[${b.titulo}]`).join(" ")}`).join("\n")}`;
    case "pix_button":
      return `${r(node.config.texto)}\n💠 PIX: ${node.config.chave}${node.config.valor ? ` · ${r(node.config.valor)}` : ""} [${node.config.nome_botao || "Copiar chave PIX"}]`;
    default:
      return null;
  }
}

/** O efeito dos blocos que não falam com o cliente: muda o lead simulado e diz o que faria. */
function efeitoDoNo(node: FlowNode, lead: LeadSimulado): { lead: LeadSimulado; nota: string | null } {
  switch (node.type) {
    case "move_lead":
      return { lead: { ...lead, lead_stage: node.config.stage_id || lead.lead_stage }, nota: "Moveria o card de etapa." };
    case "edit_lead_tag":
      return { lead: { ...lead, tags: [...new Set([...lead.tags, ...node.config.tags])] }, nota: `Gravaria a(s) tag(s): ${node.config.tags.join(", ")}.` };
    case "field_ops": {
      const mudou = calcularCampos(lead.custom_fields ?? {}, node.config, contexto(lead));
      const nomes = Object.keys(mudou);
      return { lead: { ...lead, custom_fields: { ...(lead.custom_fields ?? {}), ...mudou } }, nota: nomes.length ? `Alteraria: ${nomes.map((k) => `${k} = ${String(mudou[k] ?? "")}`).join(", ")}.` : null };
    }
    case "sale_approved":
      return { lead: { ...lead, status: "won", value_text: node.config.valor || lead.value_text || null }, nota: `Marcaria a venda como aprovada${node.config.valor ? ` (${renderTemplate(node.config.valor, contexto(lead))})` : ""} e o negócio como ganho.` };
    case "internal_task":
      return { lead, nota: `Criaria a tarefa interna: ${renderTemplate(node.config.titulo, contexto(lead))}.` };
    case "set_sector":
      return { lead, nota: "Mandaria a conversa para o departamento escolhido." };
    case "distribute":
      return { lead, nota: "Distribuiria o lead para um atendente, pela porcentagem do dia." };
    case "notify_team":
      return { lead, nota: "Avisaria a equipe pelo WhatsApp da equipe." };
    case "pixel":
      return { lead, nota: `Enviaria o evento ${node.config.evento || "(sem evento)"} à Meta.` };
    case "randomizer":
      return { lead, nota: null };
    default:
      return { lead, nota: null };
  }
}

/** Aplica o resultado do `processNode` e devolve o estado com o nó seguinte (ou parado). */
function aplicar(e: EstadoDaSimulacao, g: FlowGraph, node: FlowNode, r: NodeResult): EstadoDaSimulacao {
  switch (r.kind) {
    case "advance": {
      let s = e;
      if (r.repeat) s = { ...s, repeticoes: { ...s.repeticoes, [node.id]: { feitas: r.repeat.index + 1, total: r.repeat.total } } };
      if (node.type === "randomizer" && r.class) {
        const c = node.config.caminhos.find((x) => x.id === r.class);
        s = com(s, { de: "sistema", texto: `Randomizador sorteou: ${c?.label ?? r.class}`, no_id: node.id });
      }
      return { ...s, no_atual: r.next_node_id, pendencia: null, passos: s.passos + 1, agora: r.next_eval_at.toISOString() > s.agora ? r.next_eval_at.toISOString() : s.agora };
    }
    case "complete":
      return com({ ...e, pendencia: null, fim: node.type === "flow_jump" ? "Foi para outro fluxo" : (r.outcome ?? r.cancel_reason ?? "fim") }, {
        de: "sistema",
        texto: node.type === "flow_jump" ? "Fim deste fluxo: o contato começaria o fluxo escolhido." : `Fim do fluxo${r.outcome ? ` (${r.outcome})` : ""}.`,
        no_id: node.id,
      });
    case "wait":
    case "recheck":
      return { ...e, pendencia: { tipo: r.kind === "wait" && r.wake_status === "waiting_reply" ? "resposta" : "espera", no_id: node.id, ate: r.next_eval_at.toISOString() } };
    case "dead":
    case "fail":
      return com({ ...e, fim: "erro" }, { de: "sistema", texto: `O fluxo pararia aqui: ${r.kind === "fail" ? r.error : r.reason}`, no_id: node.id });
    case "enqueue_turn":
      // Tratado em `passo` (mensagem e classificação); não chega aqui.
      return e;
  }
}

/** Um passo a partir do nó atual, sem nada de fora (entrada no nó). */
function passo(e: EstadoDaSimulacao, g: FlowGraph): EstadoDaSimulacao {
  const node = noDe(g, e.no_atual);
  if (!node) return com({ ...e, fim: "erro" }, { de: "sistema", texto: "O fluxo pararia: seta apontando para um bloco que não existe." });
  let s: EstadoDaSimulacao = { ...e, trilha: [...e.trilha, node.id] };
  const relogio = () => new Date(s.agora);
  const base = { node, edges: g.edges, enrollment: enrollmentDe(s), lead: s.lead, clock: relogio };

  if (node.type === "collect" || node.type === "skill") {
    return com({ ...s, fim: "erro" }, { de: "sistema", texto: "Bloco de roteiro de atendimento: roda no turno do agente, não é simulado aqui.", no_id: node.id });
  }
  if (node.type === "http_request") return { ...s, pendencia: { tipo: "api", no_id: node.id } };
  if (node.type === "ai_classify") {
    // Espera a resposta do lead; a classe é escolhida por quem simula.
    return { ...s, pendencia: { tipo: "resposta", no_id: node.id, ate: new Date(relogio().getTime() + node.config.grace_timeout_ms).toISOString() } };
  }

  const r = processNode({ ...base, smartWaits: [], lastInboundBody: s.ultima_resposta ?? undefined, repeatTaken: s.repeticoes[node.id]?.feitas ?? 0, repeatTotal: s.repeticoes[node.id]?.total ?? null });

  if (r.kind === "enqueue_turn") {
    // Mensagem: mostra o balão e fecha o envio, como o motor faz quando o turno volta.
    const texto = mensagemDoNo(node, s.lead, r.fixed_body);
    if (texto) s = com(s, { de: "fluxo", texto, no_id: node.id });
    if (r.wake_status === "waiting_reply") return { ...s, pendencia: { tipo: "resposta", no_id: node.id, ate: s.agora } };
    const fechou = processNode({ ...base, actionCompleted: true });
    return aplicar(s, g, node, fechou);
  }

  // Blocos que falam pelo número da API e blocos de efeito: balão ou nota, e o lead simulado muda.
  const msg = mensagemDoNo(node, s.lead);
  if (msg && r.kind === "advance") s = com(s, { de: "fluxo", texto: msg, no_id: node.id });
  if (r.kind === "advance") {
    const ef = efeitoDoNo(node, s.lead);
    s = { ...s, lead: ef.lead };
    if (ef.nota) s = com(s, { de: "sistema", texto: ef.nota, no_id: node.id });
  }
  return aplicar(s, g, node, r);
}

/** Anda até parar (espera, pergunta, fim) ou bater no teto de passos. */
function rodar(e: EstadoDaSimulacao, g: FlowGraph): EstadoDaSimulacao {
  let s = e;
  for (let i = 0; i < TETO_DE_PASSOS; i++) {
    if (s.fim || s.pendencia || !s.no_atual) return s;
    s = passo(s, g);
  }
  return com({ ...s, fim: "laço" }, { de: "sistema", texto: `Parei depois de ${TETO_DE_PASSOS} passos seguidos sem espera: o fluxo parece estar em laço.` });
}

export function iniciarSimulacao(g: FlowGraph, lead: LeadSimulado, opcoes: { agora?: Date; semente?: string } = {}): EstadoDaSimulacao {
  const trigger = g.nodes.find((n) => n.type === "trigger");
  const inicial: EstadoDaSimulacao = {
    no_atual: trigger?.id ?? null,
    lead,
    bolhas: [],
    trilha: [],
    pendencia: null,
    fim: trigger ? null : "sem início",
    agora: (opcoes.agora ?? new Date()).toISOString(),
    passos: 0,
    ultima_resposta: null,
    repeticoes: {},
    semente: opcoes.semente ?? Math.random().toString(36).slice(2),
  };
  if (!trigger) return com(inicial, { de: "sistema", texto: "O fluxo não tem bloco de início." });
  return rodar(inicial, g);
}

/** O lead responde. Corta espera, casa a resposta, ou pede a classe. */
export function responderComoLead(e: EstadoDaSimulacao, g: FlowGraph, texto: string): EstadoDaSimulacao {
  let s = com({ ...e, ultima_resposta: texto }, { de: "lead", texto });
  if (s.fim) return s;
  const p = s.pendencia;
  if (!p) return s; // o fluxo está andando sozinho: a resposta fica no histórico
  const node = noDe(g, p.no_id);
  if (!node) return s;

  if (node.type === "ai_classify") {
    const opcoes = nodeBranches(node)
      .filter((b) => b.kind === "match" && b.id !== NO_REPLY_BRANCH_ID)
      .map((b) => ({ id: b.id, rotulo: b.label ?? b.id }));
    return { ...s, pendencia: { tipo: "classificar", no_id: node.id, opcoes } };
  }
  if (p.tipo === "espera" || p.tipo === "resposta") {
    const r = processNode({
      node,
      edges: g.edges,
      enrollment: enrollmentDe(s),
      lead: s.lead,
      clock: () => new Date(s.agora),
      wokeEarly: true,
      waitElapsed: node.type === "action",
      lastInboundBody: texto,
      actionCompleted: node.type === "action",
      repeatTaken: s.repeticoes[node.id]?.feitas ?? 0,
      repeatTotal: s.repeticoes[node.id]?.total ?? null,
    });
    if (r.kind === "wait" || r.kind === "recheck") return s; // espera imune à resposta: segue esperando
    s = { ...s, pendencia: null };
    return rodar(aplicar(s, g, node, r), g);
  }
  return s;
}

/** Pula a espera atual: o relógio da simulação vai até o fim dela. */
export function pularEspera(e: EstadoDaSimulacao, g: FlowGraph): EstadoDaSimulacao {
  const p = e.pendencia;
  if (!p || (p.tipo !== "espera" && p.tipo !== "resposta")) return e;
  const node = noDe(g, p.no_id);
  if (!node) return e;
  const agora = p.ate > e.agora ? p.ate : e.agora;
  let s: EstadoDaSimulacao = com({ ...e, agora }, { de: "sistema", texto: p.tipo === "resposta" ? "⏭ Pulou a espera: o lead não respondeu." : "⏭ Pulou a espera.", no_id: node.id });
  if (node.type === "ai_classify") {
    const edge = selectEdge(g.edges, node.id, classEdgeMatch(node, NO_REPLY_BRANCH_ID));
    s = { ...s, pendencia: null };
    if (!edge) return com({ ...s, fim: "erro" }, { de: "sistema", texto: "O fluxo pararia: não há saída para \"sem resposta\"." });
    return rodar({ ...s, no_atual: edge.target, passos: s.passos + 1 }, g);
  }
  const r = processNode({
    node,
    edges: g.edges,
    enrollment: enrollmentDe(s),
    lead: s.lead,
    clock: () => new Date(agora),
    waitElapsed: true,
    actionCompleted: node.type === "action",
    repeatTaken: s.repeticoes[node.id]?.feitas ?? 0,
    repeatTotal: s.repeticoes[node.id]?.total ?? null,
  });
  if (r.kind === "wait" || r.kind === "recheck") {
    // Espera por data/horário que ainda não chegou: avança o relógio até ela e tenta de novo.
    return { ...s, agora: r.next_eval_at.toISOString(), pendencia: { tipo: "espera", no_id: node.id, ate: r.next_eval_at.toISOString() } };
  }
  return rodar(aplicar({ ...s, pendencia: null }, g, node, r), g);
}

/** Escolhe o desfecho que a simulação não decide sozinha: a classe da IA ou o resultado da API. */
export function escolherDesfecho(e: EstadoDaSimulacao, g: FlowGraph, escolha: string): EstadoDaSimulacao {
  const p = e.pendencia;
  if (!p) return e;
  const node = noDe(g, p.no_id);
  if (!node) return e;
  if (p.tipo === "classificar" && node.type === "ai_classify") {
    const edge = selectEdge(g.edges, node.id, classEdgeMatch(node, escolha));
    const rotulo = p.opcoes.find((o) => o.id === escolha)?.rotulo ?? escolha;
    const s = com({ ...e, pendencia: null, lead: { ...e.lead, last_outcome: rotulo } }, { de: "sistema", texto: `🤖 A IA classificaria como: ${rotulo}`, no_id: node.id });
    if (!edge) return com({ ...s, fim: "erro" }, { de: "sistema", texto: `O fluxo pararia: não há saída para "${rotulo}".` });
    return rodar({ ...s, no_atual: edge.target, passos: s.passos + 1 }, g);
  }
  if (p.tipo === "api" && node.type === "http_request") {
    const ok = escolha === HTTP_SUCESSO_BRANCH_ID;
    const s = com({ ...e, pendencia: null }, { de: "sistema", texto: `API: ${ok ? "respondeu com sucesso" : "deu erro"} (simulado; nenhuma chamada foi feita).`, no_id: node.id });
    const r = processNode({ node, edges: g.edges, enrollment: enrollmentDe(s), lead: s.lead, clock: () => new Date(s.agora), respostaDaApi: { ok } });
    return rodar(aplicar(s, g, node, r), g);
  }
  return e;
}

/**
 * Um evento de fora (pedido pago na Dashfull, tag, campo, etapa): muda o lead
 * simulado. Não acorda espera — como no motor, o lead mudado é lido no próximo
 * passo (pule a espera ou responda para seguir).
 */
export function aplicarEvento(
  e: EstadoDaSimulacao,
  evento: { tag?: string; campo?: { chave: string; valor: string }; etapa?: string; status?: "open" | "won" | "lost"; descricao: string },
): EstadoDaSimulacao {
  const lead: LeadSimulado = {
    ...e.lead,
    ...(evento.tag ? { tags: [...new Set([...e.lead.tags, evento.tag])] } : {}),
    ...(evento.campo ? { custom_fields: { ...(e.lead.custom_fields ?? {}), [evento.campo.chave]: evento.campo.valor } } : {}),
    ...(evento.etapa ? { lead_stage: evento.etapa } : {}),
    ...(evento.status ? { status: evento.status } : {}),
  };
  return com({ ...e, lead }, { de: "sistema", texto: `⚡ Evento: ${evento.descricao}` });
}

/** Tipos de bloco que o simulador não executa (roteiro de atendimento). */
export const NAO_SIMULADOS: readonly NodeType[] = ["collect", "skill"];
