import { describe, expect, it } from "vitest";

import type { FlowEdge, FlowGraph, FlowNode } from "./graph-schema";
import { aplicarEvento, escolherDesfecho, iniciarSimulacao, pularEspera, responderComoLead, type LeadSimulado } from "./simulador";

const pos = { x: 0, y: 0 };
const n = (id: string, type: string, config: unknown, label = id) => ({ id, type, label, position: pos, config }) as unknown as FlowNode;
const e = (id: string, source: string, target: string, condition: FlowEdge["condition"] = { type: "always" }) =>
  ({ id, source, target, priority: 0, condition }) as FlowEdge;
const lead = (): LeadSimulado => ({ lead_stage: null, tags: [], steps_taken: 0, last_outcome: null, contact_name: "Ana", custom_fields: {} });

const grafo: FlowGraph = {
  nodes: [
    n("t", "trigger", {}),
    n("oi", "action", { mode: "text", body: "Oi {{contact.name}}, quer o kit?" }),
    n("r", "match_reply", {
      branches: [
        { id: "sim", label: "Sim", op: "eq", pattern: "sim" },
        { id: "no_reply", label: "Sem resposta", op: "eq", pattern: "__no_reply__" },
      ],
      grace_timeout_ms: 3_600_000,
    }),
    n("tag", "edit_lead_tag", { tags: ["quer-kit"] }),
    n("c", "condition", { checks: [{ field: "tag", op: "eq", value: "pago" }], combinator: "and" }),
    n("fim_ok", "end", { outcome: "converted" }),
    n("cobrar", "action", { mode: "text", body: "Faltou o pagamento" }),
    n("fim", "end", { outcome: "exhausted" }),
    n("espera", "wait", { mode: "fixed", duration_ms: 3_600_000 }),
  ],
  edges: [
    e("1", "t", "oi"),
    e("2", "oi", "r"),
    e("3", "r", "tag", { type: "branch", branch_id: "sim" }),
    e("4", "r", "espera", { type: "branch", branch_id: "no_reply" }),
    e("5", "tag", "c"),
    e("6", "c", "fim_ok", { type: "cond_result", value: true }),
    e("7", "c", "cobrar", { type: "cond_result", value: false }),
    e("8", "cobrar", "fim"),
    e("9", "espera", "fim"),
  ],
};

describe("simulador de fluxo", () => {
  it("manda a mensagem com a variável resolvida e para esperando a resposta", () => {
    const s = iniciarSimulacao(grafo, lead(), { agora: new Date("2026-12-15T12:00:00Z"), semente: "x" });
    expect(s.bolhas.map((b) => b.texto)).toContain("Oi Ana, quer o kit?");
    expect(s.pendencia).toMatchObject({ tipo: "resposta", no_id: "r" });
    expect(s.fim).toBeNull();
  });

  it("a resposta segue o ramo, a tag muda o lead e a condição enxerga o evento de fora", () => {
    let s = iniciarSimulacao(grafo, lead(), { semente: "x" });
    s = responderComoLead(s, grafo, "Sim");
    expect(s.lead.tags).toContain("quer-kit");
    expect(s.fim).toBe("exhausted"); // sem a tag "pago", cobrou e terminou
    expect(s.bolhas.some((b) => b.texto === "Faltou o pagamento")).toBe(true);

    // Com o evento da Dashfull (pago) antes da resposta, o caminho é o de convertido.
    let p = iniciarSimulacao(grafo, lead(), { semente: "x" });
    p = aplicarEvento(p, { tag: "pago", descricao: "Pedido pago na Dashfull" });
    p = responderComoLead(p, grafo, "sim");
    expect(p.fim).toBe("converted");
  });

  it("pular a espera sem resposta sai por 'sem resposta' e nada é enviado de verdade", () => {
    let s = iniciarSimulacao(grafo, lead(), { semente: "x" });
    s = pularEspera(s, grafo);
    expect(s.pendencia).toMatchObject({ tipo: "espera", no_id: "espera" });
    s = pularEspera(s, grafo);
    expect(s.fim).toBe("exhausted");
    expect(s.trilha).toEqual(["t", "oi", "r", "espera", "fim"]);
  });

  it("classificar com IA e API pedem o desfecho a quem simula", () => {
    const g: FlowGraph = {
      nodes: [
        n("t", "trigger", {}),
        n("api", "http_request", { metodo: "GET", url: "https://x", cabecalhos: [], salvar: [] }),
        n("ia", "ai_classify", {
          classes: ["Quer", "Não quer"],
          branches: [{ id: "q", label: "Quer" }, { id: "nq", label: "Não quer" }],
          grace_timeout_ms: 3_600_000,
        }),
        n("f1", "end", { outcome: "converted" }),
        n("f2", "end", { outcome: "exhausted" }),
      ],
      edges: [
        e("1", "t", "api"),
        e("2", "api", "ia", { type: "branch", branch_id: "sucesso" }),
        e("3", "api", "f2"),
        e("4", "ia", "f1", { type: "branch", branch_id: "q" }),
        e("5", "ia", "f2", { type: "branch", branch_id: "nq" }),
      ],
    };
    let s = iniciarSimulacao(g, lead(), { semente: "x" });
    expect(s.pendencia).toMatchObject({ tipo: "api" });
    s = escolherDesfecho(s, g, "sucesso");
    expect(s.pendencia).toMatchObject({ tipo: "resposta", no_id: "ia" });
    s = responderComoLead(s, g, "quero sim");
    expect(s.pendencia).toMatchObject({ tipo: "classificar", opcoes: [{ id: "q", rotulo: "Quer" }, { id: "nq", rotulo: "Não quer" }] });
    s = escolherDesfecho(s, g, "q");
    expect(s.fim).toBe("converted");
  });

  it("laço sem espera para no teto em vez de travar a tela", () => {
    const g: FlowGraph = {
      nodes: [n("t", "trigger", {}), n("a", "edit_lead_tag", { tags: ["x"] }), n("b", "edit_lead_tag", { tags: ["y"] })],
      edges: [e("1", "t", "a"), e("2", "a", "b"), e("3", "b", "a")],
    };
    const s = iniciarSimulacao(g, lead(), { semente: "x" });
    expect(s.fim).toBe("laço");
  });
});
