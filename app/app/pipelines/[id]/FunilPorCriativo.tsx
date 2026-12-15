"use client";

import { useQuery } from "@tanstack/react-query";
import { useState } from "react";

import { Label } from "@/components/ui/label";
import { Sheet, SheetContent, SheetTitle } from "@/components/ui/sheet";
import { useT } from "@/hooks/i18n/useT";
import { apiClient } from "@/lib/api/client";

interface Etapa {
  id: string;
  name: string;
  is_won: boolean;
  is_lost: boolean;
}
interface Criativo {
  chave: string;
  texto: string;
  total: number;
  etapas: Record<string, number> | null;
}
interface Resposta {
  etapas: Etapa[];
  total: number;
  sem_mensagem: number;
  criativos: Criativo[];
}

const PERIODOS = { "7": 7, "30": 30, "90": 90 } as const;

/**
 * O funil separado por criativo (fork do Giovane): para cada mensagem de
 * entrada (o texto pronto do anúncio), quantos negócios há em cada etapa.
 */
export function FunilPorCriativo({ pipelineId, open, onOpenChange }: { pipelineId: string; open: boolean; onOpenChange: (v: boolean) => void }) {
  const t = useT();
  const [dias, setDias] = useState<keyof typeof PERIODOS>("30");
  const { data, isLoading, error } = useQuery({
    queryKey: ["funil-por-criativo", pipelineId, dias],
    queryFn: async () => {
      const desde = new Date(Date.now() - PERIODOS[dias] * 24 * 60 * 60 * 1000).toISOString();
      return (await apiClient.get<{ data: Resposta }>(`/api/v1/pipelines/${pipelineId}/por-criativo?${new URLSearchParams({ desde })}`)).data;
    },
    enabled: open,
  });

  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent side="right" className="flex w-[900px] max-w-[98vw] flex-col gap-3 overflow-y-auto p-4">
        <SheetTitle>{t("Funil por criativo")}</SheetTitle>
        <p className="text-xs text-text-muted">
          {t("O criativo é a mensagem com que o lead chegou (o texto pronto do anúncio). Cada linha mostra onde estão, agora, os leads que vieram por ela.")}
        </p>
        <div className="space-y-1">
          <Label htmlFor="criativo-periodo">{t("Leads que chegaram nos")}</Label>
          <select id="criativo-periodo" className="rounded-md border border-border bg-transparent px-2 py-1.5 text-sm" value={dias} onChange={(e) => setDias(e.target.value as keyof typeof PERIODOS)}>
            <option value="7">{t("Últimos 7 dias")}</option>
            <option value="30">{t("Últimos 30 dias")}</option>
            <option value="90">{t("Últimos 90 dias")}</option>
          </select>
        </div>
        {isLoading && <p className="text-sm text-text-muted">{t("Carregando…")}</p>}
        {error && <p className="text-sm text-destructive">{t("Não foi possível carregar o funil por criativo.")}</p>}
        {data && (
          <div className="overflow-x-auto">
            <table className="w-full text-sm" data-testid="funil-por-criativo">
              <thead>
                <tr className="text-left text-xs text-text-muted">
                  <th className="py-1 pr-3">{t("Mensagem de entrada")}</th>
                  <th className="pr-3">{t("Total")}</th>
                  {data.etapas.map((e) => (
                    <th key={e.id} className="pr-3">
                      {e.name}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {data.criativos.map((c) => (
                  <tr key={c.chave} className="border-t border-border">
                    <td className="max-w-[260px] truncate py-1 pr-3" title={c.texto}>
                      {c.texto}
                    </td>
                    <td className="pr-3 font-medium">{c.total}</td>
                    {data.etapas.map((e) => {
                      const n = c.etapas?.[e.id] ?? 0;
                      return (
                        <td key={e.id} className="pr-3">
                          {n > 0 ? `${n} (${Math.round((n / c.total) * 100)}%)` : "—"}
                        </td>
                      );
                    })}
                  </tr>
                ))}
              </tbody>
            </table>
            <p className="mt-2 text-xs text-text-muted">
              {data.total} {t("leads no período")}
              {data.sem_mensagem > 0 ? ` · ${data.sem_mensagem} ${t("sem mensagem de entrada (criados à mão ou antes do registro)")}` : ""}
            </p>
          </div>
        )}
      </SheetContent>
    </Sheet>
  );
}
