import { describe, expect, it } from "vitest";

import { montarRequisicao, valorNoCaminho } from "./chamada-de-api";
import { flowNodeSchema, nodeBranches } from "./graph-schema";
import { processNode, type EnrollmentRow, type LeadFacts } from "./node-handlers";

const config = {
  metodo: "POST" as const,
  url: "https://dash.exemplo/api/pedidos?tel={{contact.phone_number}}",
  cabecalhos: [{ nome: "Authorization", valor: "Bearer abc" }],
  corpo: '{ "nome": "{{contact.name}}" }',
  salvar: [{ caminho: "pedido.status", campo: "status_pedido" }],
};
const contexto = { contact: { name: 'Ana "Bia"', phone_number: "+55 11 9" }, lead: {} };

describe("montarRequisicao", () => {
  it("codifica a variável na URL e escapa no corpo JSON", () => {
    const r = montarRequisicao(config, contexto);
    expect(r.url).toBe("https://dash.exemplo/api/pedidos?tel=%2B55%2011%209");
    expect(JSON.parse(r.corpo!)).toEqual({ nome: 'Ana "Bia"' });
    expect(r.headers).toEqual({ Authorization: "Bearer abc", "Content-Type": "application/json" });
  });

  it("GET não leva corpo", () => {
    expect(montarRequisicao({ ...config, metodo: "GET" }, contexto).corpo).toBeUndefined();
  });
});

describe("valorNoCaminho", () => {
  it("lê caminho com ponto e devolve undefined quando falta", () => {
    expect(valorNoCaminho({ pedido: { status: "entregue", itens: [{ n: 1 }] } }, "pedido.status")).toBe("entregue");
    expect(valorNoCaminho({ pedido: { itens: [{ n: 1 }] } }, "pedido.itens.0.n")).toBe(1);
    expect(valorNoCaminho({ pedido: null }, "pedido.status")).toBeUndefined();
  });
});

describe("nó http_request", () => {
  const no = { id: "api1", type: "http_request", label: "Dashfull", position: { x: 0, y: 0 }, config } as const;
  const edges = [
    { id: "e1", source: "api1", target: "ok", priority: 0, condition: { type: "branch", branch_id: "sucesso" } },
    { id: "e2", source: "api1", target: "falhou", priority: 0, condition: { type: "always" } },
  ];
  const rodar = (ok: boolean | undefined) =>
    processNode({
      node: no as never,
      edges: edges as never,
      enrollment: { id: "i1", organization_id: "o" } as unknown as EnrollmentRow,
      lead: {} as LeadFacts,
      clock: () => new Date(0),
      ...(ok === undefined ? {} : { respostaDaApi: { ok } }),
    });

  it("schema aceita a config e as saídas são Sucesso + Erro", () => {
    expect(flowNodeSchema.safeParse(no).success).toBe(true);
    expect(nodeBranches(no).map((b) => b.label)).toEqual(["Sucesso", "Erro"]);
  });

  it("sai por Sucesso quando a chamada deu certo e por Erro no resto", () => {
    expect(rodar(true)).toMatchObject({ kind: "advance", next_node_id: "ok", class: "sucesso" });
    expect(rodar(false)).toMatchObject({ kind: "advance", next_node_id: "falhou", class: "erro" });
    expect(rodar(undefined)).toMatchObject({ next_node_id: "falhou" });
  });
});
