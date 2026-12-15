import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";

import type { FlowGraph } from "@/lib/followup/graph-schema";

const get = vi.fn();
vi.mock("@/lib/api/client", () => ({ apiClient: { get: (...a: unknown[]) => get(...a) } }));

import { MetricasDoFluxo } from "./MetricasDoFluxo";

const pos = { x: 0, y: 0 };
const grafo = {
  nodes: [
    { id: "t", type: "trigger", label: "Início", position: pos, config: {} },
    { id: "r", type: "randomizer", label: "Teste de oferta", position: pos, config: { caminhos: [{ id: "a", label: "Oferta A", peso: 50 }, { id: "b", label: "Oferta B", peso: 50 }] } },
    { id: "fim", type: "end", label: "Fim", position: pos, config: { outcome: "converted" } },
  ],
  edges: [
    { id: "1", source: "t", target: "r", priority: 0, condition: { type: "always" } },
    { id: "2", source: "r", target: "fim", priority: 0, condition: { type: "always" } },
  ],
} as unknown as FlowGraph;

const resposta = {
  data: {
    inscricoes: 10, pagaram: 3, valor_cents: 59100,
    nos: [{ node_id: "r", entraram: 10, avancaram: 10, parados: 0, sairam: 0, concluiram: 0 }, { node_id: "fim", entraram: 8, avancaram: 0, parados: 0, sairam: 0, concluiram: 8 }],
    caminhos: [{ node_id: "r", caminho: "a", entraram: 5, pagaram: 3, valor_cents: 59100 }, { node_id: "r", caminho: "b", entraram: 5, pagaram: 0, valor_cents: 0 }],
    criativos: [{ criativo: "ad-1", titulo: "Vídeo depoimento", entraram: 6, pagaram: 3 }, { criativo: null, titulo: null, entraram: 4, pagaram: 0 }],
  },
};

describe("MetricasDoFluxo", () => {
  it("mostra os blocos, o randomizador até o pagamento e filtra por criativo", async () => {
    get.mockResolvedValue(resposta);
    const user = userEvent.setup();
    render(
      <QueryClientProvider client={new QueryClient()}>
        <MetricasDoFluxo flowId="f1" graph={grafo} open onOpenChange={() => {}} />
      </QueryClientProvider>,
    );
    const tabela = await screen.findByTestId("metricas-por-bloco");
    expect(within(tabela).getByText("Teste de oferta")).toBeTruthy();
    expect(screen.getByText(/10 leads entraram no fluxo/)).toBeTruthy();
    expect(screen.getByText(/Oferta A/).textContent).toContain("★");
    expect(screen.getByText("60%")).toBeTruthy();

    await user.selectOptions(screen.getByLabelText("Criativo"), "ad-1");
    const ultima = String(get.mock.calls.at(-1)?.[0]);
    expect(ultima).toContain("/api/v1/ai/followup-flows/f1/metricas?");
    expect(ultima).toContain("criativo=ad-1");
  });
});
