/**
 * Tradutor de fluxo (fork do Giovane): cópia do fluxo em outro idioma e moeda,
 * para rodar o mesmo funil (ex.: low ticket) em outro país.
 *
 * Este módulo é PURO: acha os textos que o cliente lê, troca os preços pela
 * tabela de quem traduz e devolve o grafo com as traduções aplicadas. Quem
 * traduz o texto é a IA da organização (`lib/followup/tradutor-ia.ts`); aqui não
 * há rede nem banco.
 *
 * Decisões:
 *  - Só o que o CLIENTE lê é traduzido: mensagens, variações, instrução da
 *    mensagem de IA (para a IA escrever no idioma novo), menu, carrossel, PIX e
 *    as regras de "Resposta (texto)" — senão o lead responde "Monthly" e a regra
 *    procura "Mensal". Nome de bloco, tarefa interna e classes da IA ficam.
 *  - O MESMO texto vira a MESMA tradução em todo lugar (um dicionário só): o
 *    título da opção do menu e a regra que procura esse título não podem divergir.
 *  - Preço não é câmbio: quem traduz diz quanto custa lá ("47,00" → "9.90").
 *    A troca acontece ANTES da IA, que recebe a ordem de não mexer em números.
 *  - `{{variável}}`, links e emojis passam intactos.
 */
import type { FlowGraph, FlowNode } from "./graph-schema";

export interface Preco {
  /** Como o preço aparece no fluxo de origem: "47", "47,00", "R$ 47,00". */
  de: string;
  /** O preço no país novo, só o número: "9.90". */
  para: string;
}

export interface OpcoesDeTraducao {
  /** Código do idioma (es, en, it, fr, de, pt-PT...). */
  idioma: string;
  /** Código da moeda (USD, EUR, MXN...). */
  moeda: string;
  precos: readonly Preco[];
}

export interface Pendencia {
  node_id: string;
  rotulo: string;
  motivo: string;
}

const SIMBOLOS: Record<string, string> = {
  BRL: "R$", USD: "US$", EUR: "€", GBP: "£", MXN: "MX$", ARS: "AR$", COP: "COL$", CLP: "CLP$",
  PEN: "S/", UYU: "$U", PYG: "₲", BOB: "Bs", CAD: "CA$", AUD: "A$", CHF: "CHF",
};

export function simboloDaMoeda(moeda: string): string {
  return SIMBOLOS[moeda.toUpperCase()] ?? moeda.toUpperCase();
}

/** "47", "47,00", "R$ 47,00", "R$47" → 4700 (centavos) para comparar. */
function centavos(texto: string): number | null {
  const limpo = texto.replace(/[^\d,.]/g, "");
  if (!limpo) return null;
  const normal = limpo.includes(",") ? limpo.replace(/\./g, "").replace(",", ".") : limpo;
  const n = Number(normal);
  return Number.isFinite(n) ? Math.round(n * 100) : null;
}

/**
 * Troca os preços da tabela pelos do país novo, com o símbolo da moeda nova.
 * Pega "R$ 47,00", "R$47", "47,00 reais" e o número solto "47,00" quando ele
 * está na tabela. Puro.
 */
export function trocarPrecos(texto: string, opcoes: Pick<OpcoesDeTraducao, "moeda" | "precos">): string {
  if (opcoes.precos.length === 0) return texto;
  const tabela = new Map<number, string>();
  for (const p of opcoes.precos) {
    const c = centavos(p.de);
    if (c !== null && p.para.trim()) tabela.set(c, p.para.trim());
  }
  const simbolo = simboloDaMoeda(opcoes.moeda);
  // Valor com ou sem "R$" na frente e "reais" atrás; o número precisa estar na tabela.
  return texto.replace(/(R\$\s?)?(\d{1,3}(?:\.\d{3})*(?:,\d{1,2})?|\d+(?:[.,]\d{1,2})?)(\s?reais)?/gi, (inteiro, rs, numero, reais) => {
    const c = centavos(numero);
    const novo = c !== null ? tabela.get(c) : undefined;
    if (novo === undefined) return inteiro;
    // Número solto sem marca de dinheiro só troca se tiver casas decimais ("47,00"): "47" sozinho pode ser outra coisa.
    if (!rs && !reais && !/[.,]\d{2}$/.test(numero)) return inteiro;
    return `${simbolo} ${novo}`;
  });
}

/** O valor de campo de preço (Venda aprovada, PIX): só o número, pela tabela. */
function trocarValor(valor: string, opcoes: Pick<OpcoesDeTraducao, "precos">): string {
  const c = centavos(valor);
  if (c === null || /\{\{/.test(valor)) return valor;
  const p = opcoes.precos.find((x) => centavos(x.de) === c);
  return p ? p.para.trim() : valor;
}

type Visita = (texto: string) => string;

/** Aplica `f` a cada texto que o cliente lê, devolvendo o nó novo. Puro. */
function mapearTextosDoNo(node: FlowNode, f: Visita): FlowNode {
  switch (node.type) {
    case "action": {
      const c = node.config;
      if (c.mode === "text") return { ...node, config: { ...c, body: f(c.body), ...(c.variacoes ? { variacoes: c.variacoes.map(f) } : {}) } };
      if (c.mode === "ai_message") return { ...node, config: { ...c, prompt_hint: f(c.prompt_hint) } };
      return node;
    }
    case "match_reply":
      return {
        ...node,
        config: {
          ...node.config,
          branches: node.config.branches.map((b) => (b.id === "no_reply" ? b : { ...b, label: f(b.label).slice(0, 40), pattern: f(b.pattern).slice(0, 200) })),
        },
      };
    case "menu":
      return {
        ...node,
        config: {
          ...node.config,
          texto: f(node.config.texto),
          botao: f(node.config.botao).slice(0, 20),
          ...(node.config.titulo ? { titulo: f(node.config.titulo).slice(0, 60) } : {}),
          opcoes: node.config.opcoes.map((o) => ({ ...o, titulo: f(o.titulo).slice(0, 24), ...(o.descricao ? { descricao: f(o.descricao).slice(0, 72) } : {}) })),
        },
      };
    case "carousel":
      return {
        ...node,
        config: {
          ...node.config,
          texto: f(node.config.texto),
          cards: node.config.cards.map((k) => ({ ...k, texto: f(k.texto).slice(0, 160), botoes: k.botoes.map((b) => ({ ...b, titulo: f(b.titulo).slice(0, 20) })) })),
        },
      };
    case "pix_button":
      return { ...node, config: { ...node.config, texto: f(node.config.texto), ...(node.config.nome_botao ? { nome_botao: f(node.config.nome_botao).slice(0, 20) } : {}) } };
    default:
      return node;
  }
}

/** Os textos únicos que a IA precisa traduzir (já com os preços trocados). Puro. */
export function textosParaTraduzir(graph: FlowGraph, opcoes: OpcoesDeTraducao): string[] {
  const vistos = new Set<string>();
  for (const n of graph.nodes) {
    mapearTextosDoNo(n, (t) => {
      const comPreco = trocarPrecos(t, opcoes);
      if (comPreco.trim()) vistos.add(comPreco);
      return t;
    });
  }
  return [...vistos];
}

/**
 * O grafo novo: preços trocados, textos traduzidos pelo dicionário (texto sem
 * tradução fica como estava) e os campos de valor pela tabela. Puro.
 */
export function aplicarTraducao(graph: FlowGraph, opcoes: OpcoesDeTraducao, traducoes: ReadonlyMap<string, string>): FlowGraph {
  const f: Visita = (t) => {
    const comPreco = trocarPrecos(t, opcoes);
    return traducoes.get(comPreco) ?? comPreco;
  };
  return {
    ...graph,
    nodes: graph.nodes.map((n) => {
      const traduzido = mapearTextosDoNo(n, f);
      if (traduzido.type === "sale_approved") return { ...traduzido, config: { ...traduzido.config, valor: trocarValor(traduzido.config.valor, opcoes) } };
      if (traduzido.type === "pix_button" && traduzido.config.valor) return { ...traduzido, config: { ...traduzido.config, valor: trocarValor(traduzido.config.valor, opcoes) } };
      return traduzido;
    }),
  };
}

/** O que a tradução NÃO resolve sozinha e precisa de alguém antes de publicar. Puro. */
export function pendenciasDaTraducao(graph: FlowGraph, opcoes: OpcoesDeTraducao): Pendencia[] {
  const out: Pendencia[] = [];
  const add = (n: FlowNode, motivo: string) => out.push({ node_id: n.id, rotulo: n.label, motivo });
  for (const n of graph.nodes) {
    if (n.type === "pix_button" && opcoes.moeda.toUpperCase() !== "BRL") add(n, "PIX só existe no Brasil: troque por um link de pagamento do país.");
    if (n.type === "action" && n.config.mode === "template") add(n, "Modelo aprovado do WhatsApp não é traduzido aqui: escolha o modelo no idioma novo.");
    if (n.type === "action" && n.config.mode === "text" && (n.config.media_url || n.config.media_storage_path))
      add(n, "Tem arquivo (áudio, vídeo, imagem ou documento): troque pelo arquivo no idioma novo.");
    if (n.type === "carousel") add(n, "Confira as imagens/vídeos e os links dos cards para o país novo.");
    if (n.type === "http_request" && /\.com\.br|\/br\b|pt-br/i.test(n.config.url)) add(n, "A API chama um endereço do Brasil: confira se vale para o país novo.");
  }
  if (opcoes.precos.length === 0) {
    const temDinheiro = graph.nodes.some((n) => {
      let achou = false;
      mapearTextosDoNo(n, (t) => {
        if (/R\$|reais/i.test(t)) achou = true;
        return t;
      });
      return achou;
    });
    if (temDinheiro) out.push({ node_id: "", rotulo: "", motivo: "O fluxo cita preços em reais e nenhum preço novo foi informado." });
  }
  return out;
}
