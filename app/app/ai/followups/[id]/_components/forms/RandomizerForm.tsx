"use client";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { useT } from "@/hooks/i18n/useT";

import type { ConfigOf } from "./shared";

/**
 * O randomizador: cada caminho com nome e peso. A chance é o peso sobre a soma.
 * O id do caminho nasce aqui e não muda: é ele que liga a seta e o relatório.
 */
export function RandomizerForm({
  config,
  onChange,
}: {
  config: ConfigOf<"randomizer">;
  onChange: (c: ConfigOf<"randomizer">) => void;
}) {
  const t = useT();
  const caminhos = config.caminhos;
  const total = caminhos.reduce((a, c) => a + c.peso, 0) || 1;
  const mudar = (i: number, campo: { label?: string; peso?: number }) =>
    onChange({ caminhos: caminhos.map((c, j) => (j === i ? { ...c, ...campo } : c)) });

  const novoId = () => {
    let n = caminhos.length;
    while (caminhos.some((c) => c.id === `caminho_${n}`)) n++;
    return `caminho_${n}`;
  };

  return (
    <div className="space-y-3">
      <Label>{t("Caminhos e pesos")}</Label>
      {caminhos.map((c, i) => (
        <div key={c.id} className="flex items-center gap-2">
          <Input
            aria-label={t("Nome do caminho")}
            value={c.label}
            maxLength={40}
            onChange={(e) => mudar(i, { label: e.target.value })}
          />
          <Input
            aria-label={t("Peso")}
            type="number"
            min={1}
            max={100}
            className="w-20"
            value={c.peso}
            onChange={(e) => mudar(i, { peso: Math.min(100, Math.max(1, Number(e.target.value) || 1)) })}
          />
          <span className="w-12 text-right text-xs text-text-muted">{Math.round((c.peso / total) * 100)}%</span>
          <Button
            variant="ghost"
            size="sm"
            disabled={caminhos.length <= 2}
            onClick={() => onChange({ caminhos: caminhos.filter((_, j) => j !== i) })}
          >
            {t("Remover")}
          </Button>
        </div>
      ))}
      <Button
        variant="outline"
        size="sm"
        disabled={caminhos.length >= 10}
        onClick={() => onChange({ caminhos: [...caminhos, { id: novoId(), label: String.fromCharCode(65 + caminhos.length), peso: 50 }] })}
      >
        {t("Adicionar caminho")}
      </Button>
      <p className="text-xs text-text-muted">
        {t("Cada lead é sorteado uma vez e fica sempre no mesmo caminho. A chance de cada caminho é o peso dele sobre a soma dos pesos.")}
      </p>
    </div>
  );
}
