import { describe, expect, it } from "vitest";

import { flowNodeSchema, nodeBranches } from "./graph-schema";
import { processNode, sortearCaminho, type EnrollmentRow, type LeadFacts } from "./node-handlers";

const caminhos = [
  { id: "a", label: "A", peso: 70 },
  { id: "b", label: "B", peso: 30 },
];

describe("sortearCaminho", () => {
  it("é estável para a mesma semente", () => {
    expect(sortearCaminho(caminhos, "inscricao-1:no")).toBe(sortearCaminho(caminhos, "inscricao-1:no"));
  });

  it("segue os pesos entre inscrições diferentes", () => {
    let a = 0;
    for (let i = 0; i < 10_000; i++) if (sortearCaminho(caminhos, `insc-${i}:no`).id === "a") a++;
    expect(a / 10_000).toBeGreaterThan(0.67);
    expect(a / 10_000).toBeLessThan(0.73);
  });
});

describe("nó randomizer", () => {
  const no = { id: "r1", type: "randomizer", label: "Teste A/B", position: { x: 0, y: 0 }, config: { caminhos } } as const;

  it("o schema aceita 2 a 10 caminhos e recusa peso fora de 1..100 e id repetido", () => {
    expect(flowNodeSchema.safeParse(no).success).toBe(true);
    expect(flowNodeSchema.safeParse({ ...no, config: { caminhos: [caminhos[0]] } }).success).toBe(false);
    expect(flowNodeSchema.safeParse({ ...no, config: { caminhos: [caminhos[0], { ...caminhos[1], peso: 0 }] } }).success).toBe(false);
    expect(flowNodeSchema.safeParse({ ...no, config: { caminhos: [caminhos[0], { ...caminhos[1], id: "a" }] } }).success).toBe(false);
  });

  it("uma saída por caminho mais o escape", () => {
    const saidas = nodeBranches(no);
    expect(saidas.map((b) => b.id).slice(0, 2)).toEqual(["a", "b"]);
    expect(saidas).toHaveLength(3);
    expect(saidas[2]?.kind).toBe("fallback");
  });

  it("avança pela seta do caminho sorteado e registra o caminho", () => {
    const edges = [
      { id: "e1", source: "r1", target: "msg_a", priority: 0, condition: { type: "branch", branch_id: "a" } },
      { id: "e2", source: "r1", target: "msg_b", priority: 0, condition: { type: "branch", branch_id: "b" } },
    ] as const;
    const enrollment = { id: "insc-42", organization_id: "org" } as unknown as EnrollmentRow;
    const r = processNode({ node: no as never, edges: [...edges] as never, enrollment, lead: {} as LeadFacts, clock: () => new Date(0) });
    const esperado = sortearCaminho(caminhos, "insc-42:r1").id;
    expect(r).toMatchObject({ kind: "advance", next_node_id: `msg_${esperado}`, class: esperado });
  });
});
