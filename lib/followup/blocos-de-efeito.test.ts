import { describe, expect, it } from "vitest";

import { EVENTOS_DA_META } from "@/lib/conversoes/regras-meta";

import { escolherAtendente, valorEmCentavos } from "./blocos-de-efeito";
import { flowNodeSchema, nodeBranches } from "./graph-schema";
import { processNode, type EnrollmentRow, type LeadFacts } from "./node-handlers";
import { EVENTOS_DO_PIXEL } from "./vocabulario";

const pos = { x: 0, y: 0 };
const CHAVE = "11111111-1111-4111-8111-111111111111";
const passo = (node: unknown, edges: unknown[] = [{ id: "e", source: "b", target: "fim", priority: 0, condition: { type: "always" } }]) =>
  processNode({
    node: node as never,
    edges: edges as never,
    enrollment: { id: "i", organization_id: "o" } as unknown as EnrollmentRow,
    lead: {} as LeadFacts,
    clock: () => new Date(0),
  });

describe("escolherAtendente (Distribuidor)", () => {
  const ana = "ana", beto = "beto";
  it("segue a porcentagem ao longo do dia", () => {
    const contagem: Record<string, number> = {};
    for (let i = 0; i < 100; i++) {
      const u = escolherAtendente([{ user_id: ana, peso: 70 }, { user_id: beto, peso: 30 }], contagem)!;
      contagem[u] = (contagem[u] ?? 0) + 1;
    }
    expect(contagem).toEqual({ ana: 70, beto: 30 });
  });
  it("quem está atrasado recebe primeiro; empate fica com a ordem da lista", () => {
    expect(escolherAtendente([{ user_id: ana, peso: 50 }, { user_id: beto, peso: 50 }], { ana: 3, beto: 1 })).toBe(beto);
    expect(escolherAtendente([{ user_id: ana, peso: 50 }, { user_id: beto, peso: 50 }], {})).toBe(ana);
  });
  it("sem atendente válido não escolhe ninguém", () => {
    expect(escolherAtendente([{ user_id: "", peso: 50 }], {})).toBeNull();
    expect(escolherAtendente([], {})).toBeNull();
  });
});

describe("valorEmCentavos (Venda aprovada)", () => {
  it.each([
    ["197", 19700],
    ["197,90", 19790],
    ["1.234,56", 123456],
    ["1234.56", 123456],
    ["R$ 97", 9700],
    ["1.000.000", 100000000],
  ])("%s → %d", (txt, cents) => expect(valorEmCentavos(txt)).toBe(cents));
  it.each(["", "abc", "-10"])("%s → null", (txt) => expect(valorEmCentavos(txt)).toBeNull());
});

describe("nós do fork", () => {
  const nos = [
    { id: "b", type: "distribute", label: "Distribuir", position: pos, config: { atendentes: [{ user_id: "u1", peso: 60 }] } },
    { id: "b", type: "notify_team", label: "Avisar", position: pos, config: {} },
    { id: "b", type: "sale_approved", label: "Venda", position: pos, config: { valor: "197,00" } },
    { id: "b", type: "pixel", label: "Pixel", position: pos, config: { evento: "InitiateCheckout", chave: CHAVE } },
  ];
  it.each(nos.map((n) => [n.type, n]))("%s: schema aceita, uma saída, avança pela seta (o efeito é do engine)", (_t, no) => {
    expect(flowNodeSchema.safeParse(no).success).toBe(true);
    expect(nodeBranches(no as never)).toHaveLength(1);
    expect(passo(no)).toMatchObject({ kind: "advance", next_node_id: "fim" });
  });

  it("peso fora de 1..100 e Pixel sem chave uuid são recusados", () => {
    expect(flowNodeSchema.safeParse({ ...nos[0], config: { atendentes: [{ user_id: "u", peso: 0 }] } }).success).toBe(false);
    expect(flowNodeSchema.safeParse({ ...nos[3], config: { evento: "Lead", chave: "x" } }).success).toBe(false);
  });

  it("Conexão de fluxo encerra esta inscrição (a outra começa no engine)", () => {
    const no = { id: "b", type: "flow_jump", label: "Ir", position: pos, config: { flow_pointer_id: "p" } };
    expect(flowNodeSchema.safeParse(no).success).toBe(true);
    expect(passo(no, [])).toEqual({ kind: "complete", outcome: null, cancel_reason: "flow_jump" });
  });

  it("os eventos do Pixel são os eventos padrão da Meta (a mesma lista do envio)", () => {
    expect([...EVENTOS_DO_PIXEL].sort()).toEqual(EVENTOS_DA_META.map((e) => e.valor).sort());
  });
});

// ── publicar ─────────────────────────────────────────────────────────────────
import type { FlowGraph, FlowNode } from "./graph-schema";
import { validateFlowForPublish } from "./validate-publish";

describe("publicar os blocos do fork", () => {
  const grafo = (bloco: FlowNode, fim = true): FlowGraph => ({
    nodes: [
      { id: "t", type: "trigger", label: "t", position: pos, config: {} },
      bloco,
      ...(fim ? [{ id: "f", type: "end", label: "f", position: pos, config: { outcome: "exhausted" } } as FlowNode] : []),
    ],
    edges: [
      { id: "e1", source: "t", target: bloco.id, priority: 0, condition: { type: "always" } },
      ...(fim ? [{ id: "e2", source: bloco.id, target: "f", priority: 0, condition: { type: "always" as const } }] : []),
    ],
    settings: { max_tentativas_pergunta: 3, somente_interno: true },
  });
  const codigos = (g: FlowGraph) => {
    const r = validateFlowForPublish(g);
    return r.ok ? [] : r.errors.map((e) => e.code);
  };

  it("recusa o que ficou sem escolher, com o código próprio", () => {
    expect(codigos(grafo({ id: "b", type: "distribute", label: "D", position: pos, config: { atendentes: [] } }))).toContain("distribuidor_sem_atendente");
    expect(codigos(grafo({ id: "b", type: "pixel", label: "P", position: pos, config: { evento: "", chave: CHAVE } }))).toContain("pixel_sem_evento");
    expect(codigos(grafo({ id: "b", type: "flow_jump", label: "C", position: pos, config: { flow_pointer_id: "" } }, false))).toContain("fluxo_de_destino_ausente");
  });

  it("controle positivo: configurados, publicam num fluxo somente interno (nenhum fala com o cliente)", () => {
    expect(codigos(grafo({ id: "b", type: "distribute", label: "D", position: pos, config: { atendentes: [{ user_id: "u", peso: 50 }] } }))).toEqual([]);
    expect(codigos(grafo({ id: "b", type: "notify_team", label: "N", position: pos, config: {} }))).toEqual([]);
    expect(codigos(grafo({ id: "b", type: "sale_approved", label: "V", position: pos, config: { valor: "" } }))).toEqual([]);
    expect(codigos(grafo({ id: "b", type: "pixel", label: "P", position: pos, config: { evento: "AddToCart", chave: CHAVE } }))).toEqual([]);
    expect(codigos(grafo({ id: "b", type: "flow_jump", label: "C", position: pos, config: { flow_pointer_id: "p" } }, false))).toEqual([]);
  });
});

// ── Menu, Carrossel, Botão PIX ───────────────────────────────────────────────
import { planoInterativo } from "@/lib/channels/numero-api/interativo";
import { mensagemDoBloco } from "./blocos-de-efeito";

describe("blocos interativos", () => {
  const menu = {
    id: "b", type: "menu", label: "Menu", position: pos,
    config: { texto: "Oi {{contact.name}}, qual plano?", botao: "Ver planos", opcoes: [{ id: "op1", titulo: "Mensal" }, { id: "op2", titulo: "Anual" }] },
  } as const;
  const carrossel = {
    id: "b", type: "carousel", label: "Car", position: pos,
    config: {
      texto: "Escolha",
      cards: [
        { midia_url: "https://x/1.jpg", tipo_midia: "image", texto: "Kit 1", botoes: [{ tipo: "url", titulo: "Quero", url: "https://p/1" }] },
        { midia_url: "https://x/2.jpg", tipo_midia: "image", texto: "Kit 2", botoes: [{ tipo: "url", titulo: "Quero", url: "https://p/2" }] },
      ],
    },
  } as const;
  const pix = { id: "b", type: "pix_button", label: "PIX", position: pos, config: { texto: "Pague aqui", chave: "a@b.com", valor: "47,90", nome_botao: "Copiar" } } as const;

  it("schema aceita; mandam mensagem e seguem pela seta", () => {
    for (const no of [menu, carrossel, pix]) {
      expect(flowNodeSchema.safeParse(no).success).toBe(true);
      expect(passo(no)).toMatchObject({ kind: "advance", next_node_id: "fim" });
    }
  });

  it("menu vira lista com uma linha por opção e o texto com a variável resolvida", () => {
    const m = mensagemDoBloco(menu as never, { contact: { name: "Ana" } });
    expect(planoInterativo("s1", "5544999", m)).toEqual({
      path: "/api/v1/interactive/send/list",
      body: {
        sessionId: "s1", to: "5544999", description: "Oi Ana, qual plano?", buttonText: "Ver planos",
        sections: [{ title: "Ver planos", rows: [{ rowId: "op1", title: "Mensal" }, { rowId: "op2", title: "Anual" }] }],
      },
    });
  });

  it("carrossel leva mídia e botão de link por card; PIX leva chave e valor em reais", () => {
    const c = planoInterativo("s1", "55", mensagemDoBloco(carrossel as never, {}));
    expect(c.path).toBe("/api/v1/interactive/send/carousel");
    expect((c.body.cards as unknown[])[1]).toEqual({ header: { type: "image", media: "https://x/2.jpg" }, body: "Kit 2", buttons: [{ type: "url", title: "Quero", url: "https://p/2" }] });
    expect(planoInterativo("s1", "55", mensagemDoBloco(pix as never, {}))).toEqual({
      path: "/api/v1/interactive/send/pix",
      body: { sessionId: "s1", to: "55", content: "Pague aqui", pixKey: "a@b.com", pixAmount: 47.9, pixName: "Copiar" },
    });
  });

  it("publicar recusa o incompleto e o fluxo somente interno não aceita (eles falam com o cliente)", () => {
    const g = (no: unknown, interno: boolean): FlowGraph => ({
      nodes: [
        { id: "t", type: "trigger", label: "t", position: pos, config: {} },
        no as FlowNode,
        { id: "f", type: "end", label: "f", position: pos, config: { outcome: "exhausted" } },
      ],
      edges: [
        { id: "e1", source: "t", target: "b", priority: 0, condition: { type: "always" } },
        { id: "e2", source: "b", target: "f", priority: 0, condition: { type: "always" } },
      ],
      settings: { max_tentativas_pergunta: 3, somente_interno: interno },
    });
    const cod = (x: FlowGraph) => { const r = validateFlowForPublish(x); return r.ok ? [] : r.errors.map((e) => e.code); };
    expect(cod(g(menu, false))).toEqual([]);
    expect(cod(g(carrossel, false))).toEqual([]);
    expect(cod(g(pix, false))).toEqual([]);
    expect(cod(g(menu, true))).toContain("interno_com_envio");
    expect(cod(g({ ...menu, config: { ...menu.config, opcoes: [{ id: "a", titulo: "X" }, { id: "b", titulo: "x" }] } }, false))).toContain("interativo_incompleto");
    expect(cod(g({ ...carrossel, config: { ...carrossel.config, cards: [carrossel.config.cards[0]] } }, false))).toContain("interativo_incompleto");
    expect(cod(g({ ...pix, config: { ...pix.config, chave: "" } }, false))).toContain("interativo_incompleto");
  });
});
