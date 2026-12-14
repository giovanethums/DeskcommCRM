import { describe, expect, it } from "vitest";

import { flowNodeSchema } from "./graph-schema";
import { calcularCampos } from "./operacoes-de-campo";

const ctx = { contact: { name: "Ana" }, lead: {} };

describe("calcularCampos", () => {
  it("define com variável, soma, subtrai, copia e limpa, na ordem", () => {
    const r = calcularCampos(
      { tentativas: "2", saldo: 10, cep: "01001000", antigo: "x" },
      {
        operacoes: [
          { campo: "nome_cliente", op: "definir", valor: "{{contact.name}}" },
          { campo: "tentativas", op: "somar", valor: "1" },
          { campo: "tentativas", op: "somar", valor: "1" },
          { campo: "saldo", op: "subtrair", valor: "2,5" },
          { campo: "cep_entrega", op: "copiar", de: "cep" },
          { campo: "antigo", op: "limpar" },
        ],
      },
      ctx,
    );
    expect(r).toEqual({ nome_cliente: "Ana", tentativas: 4, saldo: 7.5, cep_entrega: "01001000", antigo: null });
  });

  it("somar em campo vazio ou não numérico parte de zero", () => {
    expect(calcularCampos({ x: "abc" }, { operacoes: [{ campo: "x", op: "somar", valor: "3" }, { campo: "y", op: "somar", valor: "1" }] }, ctx)).toEqual({ x: 3, y: 1 });
  });

  it("schema aceita até 10 operações com op conhecida", () => {
    const no = { id: "f", type: "field_ops", label: "Campos", position: { x: 0, y: 0 }, config: { operacoes: [{ campo: "a", op: "limpar" }] } };
    expect(flowNodeSchema.safeParse(no).success).toBe(true);
    expect(flowNodeSchema.safeParse({ ...no, config: { operacoes: [{ campo: "a", op: "multiplicar" }] } }).success).toBe(false);
  });
});
