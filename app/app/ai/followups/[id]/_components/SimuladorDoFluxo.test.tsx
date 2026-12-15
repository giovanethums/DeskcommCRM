/**
 * Simulador de fluxo pela tela: começa, mostra a mensagem, o lead responde,
 * pula a espera e o fluxo termina — sem nada sair do navegador.
 */
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";

import type { FlowGraph } from "@/lib/followup/graph-schema";

import { SimuladorDoFluxo } from "./SimuladorDoFluxo";

const pos = { x: 0, y: 0 };
const grafo = {
  nodes: [
    { id: "t", type: "trigger", label: "Início", position: pos, config: {} },
    { id: "oi", type: "action", label: "Oi", position: pos, config: { mode: "text", body: "Oi {{contact.name}}, posso mandar o PIX?" } },
    {
      id: "r", type: "match_reply", label: "Resposta", position: pos,
      config: { branches: [{ id: "sim", label: "Sim", op: "eq", pattern: "sim" }, { id: "no_reply", label: "Sem resposta", op: "eq", pattern: "__no_reply__" }], grace_timeout_ms: 3_600_000 },
    },
    { id: "pix", type: "pix_button", label: "PIX", position: pos, config: { texto: "Aqui está", chave: "a@b.com", valor: "47,00", nome_botao: "Copiar" } },
    { id: "fim", type: "end", label: "Fim", position: pos, config: { outcome: "converted" } },
    { id: "fim2", type: "end", label: "Fim 2", position: pos, config: { outcome: "exhausted" } },
  ],
  edges: [
    { id: "1", source: "t", target: "oi", priority: 0, condition: { type: "always" } },
    { id: "2", source: "oi", target: "r", priority: 0, condition: { type: "always" } },
    { id: "3", source: "r", target: "pix", priority: 0, condition: { type: "branch", branch_id: "sim" } },
    { id: "4", source: "r", target: "fim2", priority: 0, condition: { type: "branch", branch_id: "no_reply" } },
    { id: "5", source: "pix", target: "fim", priority: 0, condition: { type: "always" } },
  ],
} as unknown as FlowGraph;

describe("SimuladorDoFluxo", () => {
  it("roda o fluxo pela tela: mensagem, resposta do lead, PIX e fim", async () => {
    const user = userEvent.setup();
    render(<SimuladorDoFluxo graph={grafo} open onOpenChange={() => {}} />);
    await user.clear(screen.getByLabelText("Nome do lead"));
    await user.type(screen.getByLabelText("Nome do lead"), "Ana");
    await user.click(screen.getByTestId("simular-iniciar"));
    expect(await screen.findByText("Oi Ana, posso mandar o PIX?")).toBeTruthy();
    expect(screen.getByText(/Parado em/).textContent).toContain("Resposta");

    await user.type(screen.getByLabelText("Responder como o lead"), "Sim{Enter}");
    expect(await screen.findByText(/PIX: a@b.com/)).toBeTruthy();
    expect(screen.getByText(/Terminou/).textContent).toContain("converted");
  });

  it("pular a espera segue pelo 'sem resposta'", async () => {
    const user = userEvent.setup();
    render(<SimuladorDoFluxo graph={grafo} open onOpenChange={() => {}} />);
    await user.click(screen.getByTestId("simular-iniciar"));
    await user.click(await screen.findByRole("button", { name: "Pular espera" }));
    expect(screen.getByText(/Terminou/).textContent).toContain("exhausted");
  });
});
