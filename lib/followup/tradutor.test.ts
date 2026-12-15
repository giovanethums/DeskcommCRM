import { describe, expect, it } from "vitest";

import type { FlowGraph, FlowNode } from "./graph-schema";
import { aplicarTraducao, pendenciasDaTraducao, textosParaTraduzir, trocarPrecos } from "./tradutor";

const pos = { x: 0, y: 0 };
const n = (id: string, type: string, config: unknown) => ({ id, type, label: id, position: pos, config }) as unknown as FlowNode;
const op = { idioma: "es", moeda: "USD", precos: [{ de: "47,00", para: "9.90" }, { de: "97", para: "19.90" }] };

const grafo: FlowGraph = {
  nodes: [
    n("t", "trigger", {}),
    n("oi", "action", { mode: "text", body: "Oi {{contact.name}}! O kit sai por R$ 47,00 hoje. Veja https://x.com/kit", variacoes: ["Olá! Só R$47,00"] }),
    n("menu", "menu", { texto: "Qual plano?", botao: "Ver planos", opcoes: [{ id: "a", titulo: "Mensal" }, { id: "b", titulo: "Anual" }] }),
    n("r", "match_reply", { branches: [{ id: "m", label: "Mensal", op: "eq", pattern: "Mensal" }, { id: "no_reply", label: "Sem resposta", op: "eq", pattern: "__no_reply__" }], grace_timeout_ms: 900000 }),
    n("venda", "sale_approved", { valor: "97,00" }),
    n("pix", "pix_button", { texto: "Pague", chave: "a@b.com", valor: "47,00" }),
    n("tarefa", "internal_task", { titulo: "Ligar", vence_em_dias: 1, atribuir_a: "dono_do_lead", prioridade: "high" }),
  ],
  edges: [],
};

describe("tradutor de fluxo", () => {
  it("troca preço com e sem R$, e deixa número que não é preço", () => {
    expect(trocarPrecos("Por R$ 47,00 ou R$97", op)).toBe("Por US$ 9.90 ou US$ 19.90");
    expect(trocarPrecos("Leve 47,00 hoje", op)).toBe("Leve US$ 9.90 hoje");
    expect(trocarPrecos("São 47 cápsulas", op)).toBe("São 47 cápsulas");
    expect(trocarPrecos("Custa R$ 30,00", op)).toBe("Custa R$ 30,00");
  });

  it("lista cada texto do cliente uma vez só, com o preço já trocado; tarefa interna fica de fora", () => {
    const textos = textosParaTraduzir(grafo, op);
    expect(textos).toContain("Oi {{contact.name}}! O kit sai por US$ 9.90 hoje. Veja https://x.com/kit");
    expect(textos.filter((t) => t === "Mensal")).toHaveLength(1); // menu e regra: um texto, uma tradução
    expect(textos).not.toContain("Ligar");
    expect(textos).not.toContain("__no_reply__");
  });

  it("aplica a mesma tradução no menu e na regra, e o valor da venda e do PIX pela tabela", () => {
    const mapa = new Map([["Mensal", "Mensual"], ["Qual plano?", "¿Qué plan?"]]);
    const g = aplicarTraducao(grafo, op, mapa);
    const no = (id: string) => g.nodes.find((x) => x.id === id) as any;
    expect(no("menu").config.opcoes[0].titulo).toBe("Mensual");
    expect(no("r").config.branches[0]).toMatchObject({ label: "Mensual", pattern: "Mensual" });
    expect(no("r").config.branches[1].pattern).toBe("__no_reply__");
    expect(no("venda").config.valor).toBe("19.90");
    expect(no("pix").config.valor).toBe("9.90");
    // sem tradução, o texto fica com o preço trocado e o resto igual
    expect(no("oi").config.variacoes[0]).toBe("Olá! Só US$ 9.90");
    expect(no("tarefa").config.titulo).toBe("Ligar");
  });

  it("avisa o que não se traduz sozinho: PIX fora do Brasil, modelo, arquivo", () => {
    const g: FlowGraph = { ...grafo, nodes: [...grafo.nodes, n("tpl", "action", { mode: "template", template_id: "11111111-1111-4111-8111-111111111111" }), n("aud", "action", { mode: "text", body: "Ouça", media_url: "https://x/a.ogg" })] };
    const motivos = pendenciasDaTraducao(g, op).map((p) => p.node_id);
    expect(motivos).toEqual(expect.arrayContaining(["pix", "tpl", "aud"]));
    expect(pendenciasDaTraducao(g, { ...op, precos: [] }).some((p) => p.node_id === "")).toBe(true);
  });
});

// ── tradução pela IA ─────────────────────────────────────────────────────────
import { preservouMarcas, traduzirTextos } from "./tradutor-ia";

describe("traduzirTextos", () => {
  it("traduz em lote, mantém o original quando a IA perde uma variável, e tenta de novo o lote torto", async () => {
    const respostas = ["isto não é JSON", JSON.stringify(["Hola {{contact.name}}", "¿Qué plan?", "Mira el link"])];
    const gerar = async () => respostas.shift()!;
    const r = await traduzirTextos(gerar, ["Oi {{contact.name}}", "Qual plano?", "Veja https://x.com"], "es");
    expect(r.traducoes.get("Oi {{contact.name}}")).toBe("Hola {{contact.name}}");
    expect(r.traducoes.get("Qual plano?")).toBe("¿Qué plan?");
    expect(r.mantidos).toEqual(["Veja https://x.com"]); // perdeu o link
  });
  it("lote que volta com outra quantidade duas vezes vira erro (nada é salvo pela metade)", async () => {
    await expect(traduzirTextos(async () => "[\"a\"]", ["x", "y"], "es")).rejects.toThrow();
  });
  it("preservouMarcas", () => {
    expect(preservouMarcas("Oi {{a}} https://x", "Hi {{a}} https://x")).toBe(true);
    expect(preservouMarcas("Oi {{a}}", "Hi {a}")).toBe(false);
  });
});
