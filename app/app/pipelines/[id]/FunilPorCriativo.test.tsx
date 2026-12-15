import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen, within } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

const get = vi.fn();
vi.mock("@/lib/api/client", () => ({ apiClient: { get: (...a: unknown[]) => get(...a) } }));

import { FunilPorCriativo } from "./FunilPorCriativo";

describe("FunilPorCriativo", () => {
  it("mostra, por mensagem de entrada, quantos leads há em cada etapa", async () => {
    get.mockResolvedValue({
      data: {
        etapas: [{ id: "s1", name: "Novo", is_won: false, is_lost: false }, { id: "s2", name: "Pago", is_won: true, is_lost: false }],
        total: 52,
        sem_mensagem: 2,
        criativos: [{ chave: "ola gostaria de mais informacoes", texto: "OLA GOSTARIA DE MAIS INFORMACOES", total: 50, etapas: { s1: 40, s2: 10 } }],
      },
    });
    render(
      <QueryClientProvider client={new QueryClient()}>
        <FunilPorCriativo pipelineId="p1" open onOpenChange={() => {}} />
      </QueryClientProvider>,
    );
    const tabela = await screen.findByTestId("funil-por-criativo");
    const linha = within(tabela).getByText("OLA GOSTARIA DE MAIS INFORMACOES").closest("tr")!;
    expect(within(linha).getByText("50")).toBeTruthy();
    expect(within(linha).getByText("40 (80%)")).toBeTruthy();
    expect(within(linha).getByText("10 (20%)")).toBeTruthy();
    expect(String(get.mock.calls[0]?.[0])).toContain("/api/v1/pipelines/p1/por-criativo?");
  });
});
