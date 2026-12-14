"use client";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { useT } from "@/hooks/i18n/useT";
import { OPERACOES_DE_CAMPO } from "@/lib/followup/graph-schema";
import { OPERACOES_DE_CAMPO_NA_TELA } from "@/lib/followup/vocabulario";

import type { ConfigOf } from "./shared";

type Config = ConfigOf<"field_ops">;
type Operacao = Config["operacoes"][number];

/** Operações de campos: cada linha altera um campo do negócio, na ordem. */
export function FieldOpsForm({ config, onChange }: { config: Config; onChange: (c: Config) => void }) {
  const t = useT();
  const ops = config.operacoes;
  const mudar = (i: number, parcial: Partial<Operacao>) =>
    onChange({ operacoes: ops.map((o, j) => (j === i ? { ...o, ...parcial } : o)) });

  return (
    <div className="space-y-3">
      <Label>{t("Operações (na ordem)")}</Label>
      {ops.map((o, i) => (
        <div key={i} className="space-y-2 rounded-md border border-border p-2">
          <div className="flex gap-2">
            <Input aria-label={t("Campo do negócio")} placeholder="status_pedido" value={o.campo} onChange={(e) => mudar(i, { campo: e.target.value })} />
            <select
              aria-label={t("Operação")}
              className="rounded-md border border-border bg-transparent px-2 text-sm"
              value={o.op}
              onChange={(e) => mudar(i, { op: e.target.value as Operacao["op"] })}
            >
              {OPERACOES_DE_CAMPO.map((op) => (
                <option key={op} value={op}>
                  {t(OPERACOES_DE_CAMPO_NA_TELA[op])}
                </option>
              ))}
            </select>
            <Button variant="ghost" size="sm" onClick={() => onChange({ operacoes: ops.filter((_, j) => j !== i) })}>
              {t("Remover")}
            </Button>
          </div>
          {(o.op === "definir" || o.op === "somar" || o.op === "subtrair") && (
            <Input aria-label={t("Valor")} placeholder={o.op === "definir" ? "{{contact.name}}" : "1"} value={o.valor ?? ""} onChange={(e) => mudar(i, { valor: e.target.value })} />
          )}
          {o.op === "copiar" && (
            <Input aria-label={t("Copiar do campo")} placeholder="cep" value={o.de ?? ""} onChange={(e) => mudar(i, { de: e.target.value })} />
          )}
        </div>
      ))}
      <Button variant="outline" size="sm" disabled={ops.length >= 10} onClick={() => onChange({ operacoes: [...ops, { campo: "", op: "definir", valor: "" }] })}>
        {t("Adicionar operação")}
      </Button>
      <p className="text-xs text-text-muted">{t("Os campos alterados aqui podem ser usados depois num bloco de Condição ou numa mensagem.")}</p>
    </div>
  );
}
