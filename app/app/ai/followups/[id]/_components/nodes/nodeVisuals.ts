import type { ComponentType } from "react";

import { Bell, Play, Clock, GitBranch, Brain, ChatCircle, ArrowsClockwise, PaperPlaneTilt, Flag, Question, PuzzlePiece, Funnel, Tag, Shuffle, Plugs, ListChecks, UsersThree, Megaphone, CurrencyDollar, ChartLineUp, FlowArrow, List, ImageSquare, QrCode } from "@/lib/ui/icons";
import type { FlowNode, NodeType } from "@/lib/followup/graph-schema";
import { EVENTOS_DO_PIXEL_NA_TELA, RESULTADOS_DO_FIM } from "@/lib/followup/vocabulario";
import { NOS_DA_SUPERFICIE } from "@/lib/followup/validate-publish";

/**
 * Visual identity per node type — shared by the palette (Task 6.2 increment 2)
 * and the custom node cards (increment 3). Each type gets a DISTINCT icon +
 * Sage token pairing (never a bare default React Flow box): trigger=accent
 * (start), wait=info (calm/waiting), condition=warning (branch), ai_classify=
 * solid accent (the "smart" step), action=success (send/go), end=error
 * (terminal — reads as "stop", not literally an error).
 */
export interface NodeVisual {
  type: NodeType;
  paletteLabel: string;
  icon: ComponentType<{ size?: number; className?: string; "aria-hidden"?: boolean }>;
  /** Icon chip background + text. */
  chipClassName: string;
  /** Left accent border on the node card. */
  borderClassName: string;
  defaultLabel: string;
  defaultConfig: () => FlowNode["config"];
}

type RegraDeCondicao = Extract<FlowNode, { type: "condition" }>["config"]["checks"][number];

/**
 * A regra com que o nó de condição nasce, e a que o "+ Condição" acrescenta.
 *
 * Era `passos ≥ 0` — válida no schema e VERDADEIRA PARA TODO LEAD (o contador
 * nasce em zero e só soma). No modo uma-saída-por-regra ela desviava todo mundo
 * e tornava "Nenhuma delas" inalcançável; num OU, fixava o nó em "Sim". E o card
 * a mostrava com cara de regra pronta.
 *
 * Agora nasce INCOMPLETA de propósito: o schema aceita (o rascunho salva), o
 * motor nunca a satisfaz e o publish a recusa até alguém escolher a etapa. Etapa
 * porque é a pergunta mais comum de um funil — e a que o seletor responde sem
 * digitar nada.
 */
export function regraEmBranco(): RegraDeCondicao {
  return { field: "lead_stage", op: "eq", value: "" };
}

/**
 * Nó de mensagem novo: IA, salvo o gatilho de retorno — ali o padrão é texto
 * fixo, porque a saudação de quem voltou não pede o LLM (e duas vozes
 * nasceriam se o default fosse `ai_message` + o turno inbound).
 */
export function configPadraoDaAcao(triggerKind?: string): FlowNode["config"] {
  if (triggerKind === "inbound_after_silence") {
    return { mode: "text", body: "Configure esta mensagem." };
  }
  return { mode: "ai_message", prompt_hint: "Configure esta etapa." };
}

export const NODE_VISUALS: Record<NodeType, NodeVisual> = {
  trigger: {
    type: "trigger",
    paletteLabel: "Gatilho",
    icon: Play,
    chipClassName: "bg-accent-soft text-accent",
    borderClassName: "border-l-accent-500",
    defaultLabel: "Início do fluxo",
    defaultConfig: () => ({}),
  },
  wait: {
    type: "wait",
    paletteLabel: "Aguardar",
    icon: Clock,
    chipClassName: "bg-info-bg text-info-fg",
    borderClassName: "border-l-info",
    defaultLabel: "Aguardar",
    defaultConfig: () => ({ mode: "fixed", duration_ms: 300_000 }),
  },
  condition: {
    type: "condition",
    paletteLabel: "Condição",
    icon: GitBranch,
    chipClassName: "bg-warning-bg text-warning-fg",
    borderClassName: "border-l-warning",
    defaultLabel: "Verificar condição",
    defaultConfig: () => ({ combinator: "and", checks: [regraEmBranco()] }),
  },
  ai_classify: {
    type: "ai_classify",
    paletteLabel: "Classificar (IA)",
    icon: Brain,
    chipClassName: "bg-accent text-accent-foreground",
    borderClassName: "border-l-accent-700",
    defaultLabel: "Classificar resposta",
    defaultConfig: () => ({
      // Em português, e dizendo o CRITÉRIO: estes nomes são a definição inteira
      // que o modelo recebe para classificar a resposta (`followup-flow-classify`),
      // e aparecem crus na saída do card, na aresta e no dossiê. "hot"/"cold"
      // pedia ao dono da loja que adivinhasse o critério — e ao modelo também.
      // Fora do dicionário de propósito: são DADO do usuário, e uma chave faria
      // o card traduzir o que o motor compara ao pé da letra.
      classes: ["Interessado", "Sem interesse"],
      grace_timeout_ms: 900_000,
      target: "last_reply",
    }),
  },
  match_reply: {
    type: "match_reply",
    paletteLabel: "Resposta (texto)",
    icon: ChatCircle,
    chipClassName: "bg-info-bg text-info-fg",
    borderClassName: "border-l-info",
    defaultLabel: "Casar resposta",
    defaultConfig: () => ({
      branches: [{ id: "br_sim", label: "Sim", op: "contains", pattern: "sim" }],
      grace_timeout_ms: 900_000,
    }),
  },
  repeat: {
    type: "repeat",
    paletteLabel: "Repetir",
    icon: ArrowsClockwise,
    chipClassName: "bg-warning-bg text-warning-fg",
    borderClassName: "border-l-warning",
    defaultLabel: "Repetir pela resposta",
    defaultConfig: () => ({ max_count: 12 }),
  },
  collect: {
    type: "collect",
    paletteLabel: "Pergunta",
    icon: Question,
    chipClassName: "bg-info-bg text-info-fg",
    borderClassName: "border-l-info",
    defaultLabel: "Nova pergunta",
    defaultConfig: () => ({ key: "novo_campo", label: "Nova pergunta", type: "text", required: true, permite_correcao: true }),
  },
  skill: {
    type: "skill",
    paletteLabel: "Skill",
    icon: PuzzlePiece,
    chipClassName: "bg-accent-soft text-accent",
    borderClassName: "border-l-accent-500",
    defaultLabel: "Puxar skill",
    defaultConfig: () => ({ skill_name: "nome-da-skill" }),
  },
  action: {
    type: "action",
    paletteLabel: "Ação",
    icon: PaperPlaneTilt,
    chipClassName: "bg-success-bg text-success-fg",
    borderClassName: "border-l-success",
    defaultLabel: "Enviar mensagem",
    defaultConfig: () => configPadraoDaAcao(),
  },
  internal_task: {
    type: "internal_task",
    paletteLabel: "Lembrete interno",
    icon: Bell,
    chipClassName: "bg-warning-bg text-warning-fg",
    borderClassName: "border-l-warning",
    defaultLabel: "Criar tarefa (só interno)",
    defaultConfig: () => ({
      titulo: "Ligar para {{contact.name}}",
      vence_em_dias: 1,
      atribuir_a: "dono_do_lead",
      prioridade: "medium",
    }),
  },
  // #2065 — os dois tipos de ação que a issue pede e que NÃO falam com o
  // cliente: mover o card no funil e gravar tag. O `defaultConfig` nasce vazio
  // de propósito (rascunho salva trabalho pela metade); o publish é quem exige
  // a escolha (`etapa_destino_ausente`, `tag_ausente`).
  move_lead: {
    type: "move_lead",
    paletteLabel: "Mover lead no funil",
    icon: Funnel,
    chipClassName: "bg-info-bg text-info-fg",
    borderClassName: "border-l-info",
    defaultLabel: "Mover card de etapa",
    defaultConfig: () => ({ stage_id: "" }),
  },
  edit_lead_tag: {
    type: "edit_lead_tag",
    paletteLabel: "Editar tag do lead",
    icon: Tag,
    chipClassName: "bg-accent-soft text-accent",
    borderClassName: "border-l-accent-500",
    defaultLabel: "Gravar tag no lead",
    defaultConfig: () => ({ tags: [] }),
  },
  set_sector: {
    type: "set_sector",
    paletteLabel: "Departamento",
    icon: Funnel,
    chipClassName: "bg-accent-soft text-accent",
    borderClassName: "border-l-accent-500",
    defaultLabel: "Mandar para o departamento",
    defaultConfig: () => ({ sector_id: "" }),
  },
  distribute: {
    type: "distribute",
    paletteLabel: "Distribuidor",
    icon: UsersThree,
    chipClassName: "bg-accent-soft text-accent",
    borderClassName: "border-l-accent-500",
    defaultLabel: "Distribuir entre atendentes",
    defaultConfig: () => ({ atendentes: [] }),
  },
  notify_team: {
    type: "notify_team",
    paletteLabel: "Notificar equipe",
    icon: Megaphone,
    chipClassName: "bg-warning-bg text-warning-fg",
    borderClassName: "border-l-warning",
    defaultLabel: "Avisar a equipe",
    defaultConfig: () => ({}),
  },
  sale_approved: {
    type: "sale_approved",
    paletteLabel: "Venda aprovada",
    icon: CurrencyDollar,
    chipClassName: "bg-success-bg text-success-fg",
    borderClassName: "border-l-success",
    defaultLabel: "Venda aprovada",
    defaultConfig: () => ({ valor: "" }),
  },
  pixel: {
    type: "pixel",
    paletteLabel: "Pixel (Meta)",
    icon: ChartLineUp,
    chipClassName: "bg-info-bg text-info-fg",
    borderClassName: "border-l-info",
    defaultLabel: "Enviar evento à Meta",
    defaultConfig: () => ({ evento: "", chave: crypto.randomUUID() }),
  },
  flow_jump: {
    type: "flow_jump",
    paletteLabel: "Conexão de fluxo",
    icon: FlowArrow,
    chipClassName: "bg-accent-soft text-accent",
    borderClassName: "border-l-accent-500",
    defaultLabel: "Ir para outro fluxo",
    defaultConfig: () => ({ flow_pointer_id: "" }),
  },
  menu: {
    type: "menu",
    paletteLabel: "Menu",
    icon: List,
    chipClassName: "bg-success-bg text-success-fg",
    borderClassName: "border-l-success",
    defaultLabel: "Menu de opções",
    defaultConfig: () => ({ texto: "", botao: "Ver opções", opcoes: [{ id: "op1", titulo: "" }, { id: "op2", titulo: "" }] }),
  },
  carousel: {
    type: "carousel",
    paletteLabel: "Carrossel",
    icon: ImageSquare,
    chipClassName: "bg-success-bg text-success-fg",
    borderClassName: "border-l-success",
    defaultLabel: "Carrossel de ofertas",
    defaultConfig: () => ({
      texto: "",
      cards: [
        { midia_url: "", tipo_midia: "image" as const, texto: "", botoes: [{ tipo: "url" as const, titulo: "Quero", url: "" }] },
        { midia_url: "", tipo_midia: "image" as const, texto: "", botoes: [{ tipo: "url" as const, titulo: "Quero", url: "" }] },
      ],
    }),
  },
  pix_button: {
    type: "pix_button",
    paletteLabel: "Botão PIX",
    icon: QrCode,
    chipClassName: "bg-success-bg text-success-fg",
    borderClassName: "border-l-success",
    defaultLabel: "Mandar o PIX",
    defaultConfig: () => ({ texto: "", chave: "", valor: "", nome_botao: "Copiar chave PIX" }),
  },
  field_ops: {
    type: "field_ops",
    paletteLabel: "Operações de campos",
    icon: ListChecks,
    chipClassName: "bg-accent-soft text-accent",
    borderClassName: "border-l-accent-500",
    defaultLabel: "Alterar campos",
    defaultConfig: () => ({ operacoes: [] }),
  },
  http_request: {
    type: "http_request",
    paletteLabel: "API",
    icon: Plugs,
    chipClassName: "bg-accent-soft text-accent",
    borderClassName: "border-l-accent-500",
    defaultLabel: "Chamar API",
    defaultConfig: () => ({ metodo: "POST" as const, url: "", cabecalhos: [], corpo: "", salvar: [] }),
  },
  randomizer: {
    type: "randomizer",
    paletteLabel: "Randomizador",
    icon: Shuffle,
    chipClassName: "bg-accent-soft text-accent",
    borderClassName: "border-l-accent-500",
    defaultLabel: "Randomizador",
    defaultConfig: () => ({
      caminhos: [
        { id: "caminho_a", label: "A", peso: 50 },
        { id: "caminho_b", label: "B", peso: 50 },
      ],
    }),
  },
  end: {
    type: "end",
    paletteLabel: "Fim",
    icon: Flag,
    chipClassName: "bg-error-bg text-error-fg",
    borderClassName: "border-l-error",
    defaultLabel: "Fim do fluxo",
    defaultConfig: () => ({ outcome: "exhausted" }),
  },
};

/**
 * A paleta do editor de follow-up: só o que o motor do RELÓGIO executa. Pergunta
 * e Skill são do roteiro de atendimento (#1130) e ficam fora — a mesma lista
 * que o publish cobra (`NOS_DA_SUPERFICIE`), para a tela não oferecer caixa que
 * o publish recusa.
 */
export const NODE_VISUAL_LIST = NOS_DA_SUPERFICIE.followup.map((tipo) => NODE_VISUALS[tipo]);

type ConfigOf<T extends NodeType> = Extract<FlowNode, { type: T }>["config"];

/** "15 min", com espaço — o mesmo formato do card de espera, que dizia "5 min" enquanto este dizia "15min". */
function minutos(ms: number): string {
  return `${Math.round(ms / 60_000)} min`;
}

/**
 * One-line summary of a node's config — shown as the card subtitle. Takes the
 * RF node's own `type`/`data.config` pair (not a reconstructed `FlowNode`)
 * because the node components only ever see React Flow's generic shape.
 */
export function describeNodeConfig(
  type: NodeType,
  config: FlowNode["config"],
  // `t` OBRIGATÓRIO. Era opcional com padrão identidade, e foi assim que dois
  // cards que chegaram por outra branch (repetir e casar resposta) ficaram sem
  // tradução nenhuma sem o typecheck notar: em português o padrão devolve o
  // mesmo texto, então o esquecimento só aparecia para quem usa espanhol.
  t: (texto: string) => string,
): string {
  switch (type) {
    case "trigger":
      return t("Início do fluxo");
    case "wait": {
      const c = config as ConfigOf<"wait">;
      // O horário da espera aparece no card: sem isto, "1440 min" prometia o
      // toque à mesma hora do dia seguinte, e o motor o segura até a próxima abertura.
      if (c.mode === "until_lead_date") {
        const campo = (c as { key?: string }).key?.trim() || t("(campo não escolhido)");
        const off = (c as { offset_dias?: number }).offset_dias ?? 0;
        const desvio = off === 0 ? "" : off > 0 ? ` · ${off}${t("d antes")}` : ` · ${-off}${t("d depois")}`;
        return `${campo}${desvio}${t(" · até a data")}`;
      }
      return c.mode === "fixed"
        ? c.ate_o_horario
          ? `${minutos(c.duration_ms)} · ${t("só em horário comercial")}`
          : minutos(c.duration_ms)
        : `${Math.round(c.min_ms / 60_000)}–${minutos(c.max_ms)} ${t("(adaptativo)")}`;
    }
    case "condition": {
      const c = config as ConfigOf<"condition">;
      // No modo uma-saída-por-regra o combinador NÃO é consultado (a regra não
      // vota, ela roteia). Continuar anunciando "E"/"OU" ali seria o card
      // afirmando uma coisa que o motor ignora — e o usuário acredita no card.
      if (c.branching === "per_check")
        return `${c.checks.length} ${c.checks.length === 1 ? t("regra · uma saída por regra") : t("regras · uma saída por regra")}`;
      return `${c.checks.length} ${c.checks.length === 1 ? t("condição") : t("condições")} · ${c.combinator === "and" ? t("E") : t("OU")}`;
    }
    // "grace" é o nome do CAMPO, não palavra nenhuma para quem tem uma loja — e o
    // formulário do mesmo nó já perguntava "Esperar a resposta por (minutos)".
    // O card dizia o número com dois nomes na mesma tela.
    case "ai_classify": {
      const c = config as ConfigOf<"ai_classify">;
      return `${c.classes.length} ${c.classes.length === 1 ? t("classe · espera") : t("classes · espera")} ${minutos(c.grace_timeout_ms)}`;
    }
    case "match_reply": {
      const c = config as ConfigOf<"match_reply">;
      return `${c.branches.length} ${c.branches.length === 1 ? t("regra · espera") : t("regras · espera")} ${minutos(c.grace_timeout_ms)}${
        c.save_to
          ? ` · ${t("grava resposta")}${c.if_exists === "skip" ? ` · ${t("pula se já existir")}` : c.if_exists === "confirm" ? ` · ${t("confirma se já existir")}` : ""}`
          : ""
      }`;
    }
    case "repeat": {
      const c = config as ConfigOf<"repeat">;
      return `${t("até")} ${c.max_count} ${c.max_count === 1 ? t("volta") : t("voltas")}`;
    }
    case "collect": {
      const c = config as ConfigOf<"collect">;
      return `${c.label} · ${c.required ? t("obrigatória") : t("opcional")}`;
    }
    case "skill": {
      const c = config as ConfigOf<"skill">;
      return c.skill_name;
    }
    case "action": {
      const c = config as ConfigOf<"action">;
      if (c.mode === "ai_message") return c.prompt_hint;
      if (c.mode === "text") return c.body;
      return t("Template fixo");
    }
    case "internal_task": {
      const c = config as ConfigOf<"internal_task">;
      const prazo = c.vence_em_dias === 0 ? t("hoje") : `+${c.vence_em_dias}d`;
      return `${c.titulo} · ${prazo} · ${t("sem mensagem ao cliente")}`;
    }
    // #2065 — o rótulo da etapa (nome de banco) não chega aqui: o card diz o
    // QUE faz, e o formulário diz PARA ONDE, com o nome da etapa escolhida.
    case "move_lead": {
      const c = config as ConfigOf<"move_lead">;
      return c.stage_id ? t("move o card para outra etapa do funil") : t("sem etapa de destino");
    }
    case "edit_lead_tag": {
      const c = config as ConfigOf<"edit_lead_tag">;
      return c.tags.length ? c.tags.join(", ") : t("sem tag escolhida");
    }
    case "set_sector": {
      const c = config as ConfigOf<"set_sector">;
      return c.sector_id ? t("manda a conversa para o departamento") : t("sem departamento escolhido");
    }
    case "distribute": {
      const c = config as ConfigOf<"distribute">;
      const validos = c.atendentes.filter((a) => a.user_id);
      if (!validos.length) return t("sem atendente");
      const total = validos.reduce((a, x) => a + x.peso, 0) || 1;
      return `${validos.length} ${validos.length === 1 ? t("atendente") : t("atendentes")} · ${validos.map((x) => `${Math.round((x.peso / total) * 100)}%`).join(" · ")}`;
    }
    case "notify_team":
      return t("manda o resumo do negócio ao número da equipe");
    case "sale_approved": {
      const c = config as ConfigOf<"sale_approved">;
      return c.valor ? `${t("ganho")} · ${c.valor}` : t("marca o negócio como ganho");
    }
    case "pixel": {
      const c = config as ConfigOf<"pixel">;
      const ev = c.evento as keyof typeof EVENTOS_DO_PIXEL_NA_TELA;
      return EVENTOS_DO_PIXEL_NA_TELA[ev] ? t(EVENTOS_DO_PIXEL_NA_TELA[ev]) : t("sem evento escolhido");
    }
    case "flow_jump": {
      const c = config as ConfigOf<"flow_jump">;
      return c.flow_pointer_id ? t("encerra este e começa o fluxo escolhido") : t("sem fluxo de destino");
    }
    case "menu": {
      const c = config as ConfigOf<"menu">;
      const titulos = c.opcoes.map((o) => o.titulo).filter(Boolean);
      return titulos.length ? titulos.join(" · ") : t("sem opções");
    }
    case "carousel": {
      const c = config as ConfigOf<"carousel">;
      return `${c.cards.length} ${c.cards.length === 1 ? t("card") : t("cards")}`;
    }
    case "pix_button": {
      const c = config as ConfigOf<"pix_button">;
      return c.chave ? `${t("chave")} ${c.chave}${c.valor ? ` · ${c.valor}` : ""}` : t("sem chave PIX");
    }
    case "field_ops": {
      const c = config as ConfigOf<"field_ops">;
      return c.operacoes.length ? c.operacoes.map((o) => o.campo || "?").join(", ") : t("sem operação");
    }
    case "http_request": {
      const c = config as ConfigOf<"http_request">;
      return c.url ? `${c.metodo} ${c.url}` : t("sem endereço");
    }
    case "randomizer": {
      const c = config as ConfigOf<"randomizer">;
      const total = c.caminhos.reduce((a, x) => a + x.peso, 0) || 1;
      return c.caminhos.map((x) => `${x.label} ${Math.round((x.peso / total) * 100)}%`).join(" · ");
    }
    case "end": {
      const c = config as ConfigOf<"end">;
      return t(RESULTADOS_DO_FIM[c.outcome]);
    }
    default: {
      const exhaustive: never = type;
      return String(exhaustive);
    }
  }
}
