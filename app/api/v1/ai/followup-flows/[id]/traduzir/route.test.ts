import { beforeEach, describe, expect, it, vi } from "vitest";

const FLOW = "11111111-1111-4111-8111-111111111111";
const ORG = "22222222-2222-4222-8222-222222222222";

const inserts: Record<string, unknown>[] = [];
const grafo = {
  nodes: [
    { id: "t", type: "trigger", label: "Início", position: { x: 0, y: 0 }, config: {} },
    { id: "oi", type: "action", label: "Oi", position: { x: 0, y: 0 }, config: { mode: "text", body: "Oi! Custa R$ 47,00" } },
    { id: "pix", type: "pix_button", label: "PIX", position: { x: 0, y: 0 }, config: { texto: "Pague", chave: "a@b.com" } },
  ],
  edges: [],
};

vi.mock("@/lib/impersonate/support", () => ({ requireSupportWrite: async () => null }));
vi.mock("@/lib/audit", () => ({ audit: vi.fn() }));
vi.mock("@/lib/auth/require-role", () => ({
  requireRole: vi.fn(async () => ({ ok: true, org: { orgId: ORG, role: "manager" }, user: { id: "u1" } })),
}));
vi.mock("@/lib/followup/rascunho", () => ({ rascunhoDoFluxo: async () => grafo }));
vi.mock("@/lib/onboarding/quadro-do-passo", () => ({ cerebroDoFuncionario: async () => ({ provider: "anthropic", model: "m", apiKey: "k" }) }));
vi.mock("@/lib/ai/runtime/agent", () => ({ buildModel: () => ({}) }));
vi.mock("ai", () => ({
  generateText: vi.fn(async ({ prompt }: { prompt: string }) => ({
    text: JSON.stringify((JSON.parse(prompt) as string[]).map((t) => t.replace("Oi!", "¡Hola!").replace("Custa", "Cuesta").replace("Pague", "Pague ya"))),
  })),
}));
vi.mock("@/lib/supabase/admin", () => ({
  createAdminClient: () => ({
    from: (tabela: string) => {
      const c: Record<string, unknown> = {};
      for (const m of ["select", "eq"]) c[m] = () => c;
      c.maybeSingle = async () => ({ data: { id: FLOW, name: "Funil Low Ticket", trigger_config: {}, handoff_policy: "pause", surface: "followup" }, error: null });
      c.insert = (linha: Record<string, unknown>) => {
        inserts.push(linha);
        return { select: () => ({ single: async () => ({ data: { id: "novo", name: linha.name }, error: null }) }) };
      };
      c.then = (ok: (r: unknown) => unknown) => ok({ data: tabela === "followup_flow_pointers" ? [{ name: "Funil Low Ticket" }] : [], error: null });
      return c;
    },
  }),
}));

import { POST } from "./route";

const req = (body: unknown) => new Request("http://x", { method: "POST", body: JSON.stringify(body) }) as never;
const ctx = { params: Promise.resolve({ id: FLOW }) };

describe("POST /followup-flows/:id/traduzir", () => {
  beforeEach(() => inserts.splice(0));

  it("cria a cópia em rascunho, traduzida, com o preço da tabela e as pendências", async () => {
    const res = await POST(req({ idioma: "es", moeda: "usd", precos: [{ de: "47,00", para: "9.90" }] }), ctx);
    expect(res.status).toBe(201);
    const corpo = (await res.json()) as { data: { nome: string; pendencias: Array<{ node_id: string }> } };
    expect(corpo.data.nome).toBe("Funil Low Ticket (es)");
    expect(corpo.data.pendencias.map((p) => p.node_id)).toContain("pix"); // PIX fora do Brasil
    const linha = inserts[0] as { status: string; draft_graph: typeof grafo };
    expect(linha.status).toBe("draft");
    expect(linha.draft_graph.nodes[1]!.config).toMatchObject({ body: "¡Hola! Cuesta US$ 9.90" });
  });

  it("idioma fora da lista ou moeda torta: 422 sem chamar a IA nem gravar", async () => {
    expect((await POST(req({ idioma: "xx", moeda: "USD" }), ctx)).status).toBe(422);
    expect((await POST(req({ idioma: "es", moeda: "dolar" }), ctx)).status).toBe(422);
    expect(inserts).toHaveLength(0);
  });
});
