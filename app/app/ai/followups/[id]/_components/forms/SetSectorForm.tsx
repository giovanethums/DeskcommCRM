"use client";

import { Label } from "@/components/ui/label";
import { useSectors } from "@/hooks/team/useSectors";
import { useT } from "@/hooks/i18n/useT";

import type { ConfigOf } from "./shared";

type Config = ConfigOf<"set_sector">;

/**
 * Departamento: a conversa vai para o setor escolhido, que distribui entre os
 * atendentes dele. Os setores são os de Equipe › Setores.
 */
export function SetSectorForm({ config, onChange }: { config: Config; onChange: (c: Config) => void }) {
  const t = useT();
  const { data } = useSectors();
  const setores = data?.data ?? [];
  return (
    <div className="space-y-3">
      <Label htmlFor="set-sector">{t("Departamento")}</Label>
      <select
        id="set-sector"
        className="w-full rounded-md border border-border bg-transparent px-2 py-1.5 text-sm"
        value={config.sector_id}
        onChange={(e) => onChange({ ...config, sector_id: e.target.value })}
      >
        <option value="">{t("Escolha o departamento")}</option>
        {setores.map((s) => (
          <option key={s.id} value={s.id}>
            {s.name}
          </option>
        ))}
      </select>
      <label className="flex items-center gap-2 text-sm">
        <input
          type="checkbox"
          checked={config.sobrescrever_setor_manual === true}
          onChange={(e) => onChange({ ...config, sobrescrever_setor_manual: e.target.checked })}
        />
        {t("Trocar mesmo se uma pessoa já escolheu o departamento à mão")}
      </label>
      {setores.length === 0 && (
        <p className="text-xs text-text-muted">{t("Crie os departamentos em Equipe › Setores (o recurso Setores precisa estar ligado).")}</p>
      )}
    </div>
  );
}
