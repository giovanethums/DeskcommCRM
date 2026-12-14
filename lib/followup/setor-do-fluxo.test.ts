import { describe, expect, it } from "vitest";

import { flowNodeSchema, nodeBranches } from "./graph-schema";
import { processNode, type EnrollmentRow, type LeadFacts } from "./node-handlers";

const no = { id: "d1", type: "set_sector", label: "Cobrança", position: { x: 0, y: 0 }, config: { sector_id: "" } } as const;

describe("nó set_sector (Departamento)", () => {
  it("schema aceita e tem uma saída só", () => {
    expect(flowNodeSchema.safeParse(no).success).toBe(true);
    expect(nodeBranches(no)).toHaveLength(1);
  });

  it("avança pela saída única (a troca de setor é do engine)", () => {
    const r = processNode({
      node: no as never,
      edges: [{ id: "e", source: "d1", target: "fim", priority: 0, condition: { type: "always" } }] as never,
      enrollment: { id: "i", organization_id: "o" } as unknown as EnrollmentRow,
      lead: {} as LeadFacts,
      clock: () => new Date(0),
    });
    expect(r).toMatchObject({ kind: "advance", next_node_id: "fim" });
  });
});
