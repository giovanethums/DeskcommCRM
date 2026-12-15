"use client";

import { useQuery } from "@tanstack/react-query";
import { useMemo, useState } from "react";

import { Label } from "@/components/ui/label";
import { Sheet, SheetContent, SheetTitle } from "@/components/ui/sheet";
import { useT } from "@/hooks/i18n/useT";
import { apiClient } from "@/lib/api/client";
import type { FlowGraph } from "@/lib/followup/graph-schema";

interface NoMedido {
  node_id: string;
  entraram: number;
  avancaram: number;
  parados: number;
  sairam: number;
  concluiram: number;
}
interface Caminho {
  node_id: string;
  caminho: string;
  entraram: number;
  pagaram: number;
  valor_cents: number;
}
interface Criativo {
  criativo: string | null;
  titulo: string | null;
  entraram: number;
  pagaram: number;
}
interface Metricas {
  inscricoes: number;
  pagaram: number;
  valor_cents: number;
  nos: NoMedido[];
  caminhos: Caminho[];
  criativos: Criativo[];
}

const SEM_CRIATIVO = "__sem_criativo__";
const PERIODOS = { "7": 7, "30": 30, "90": 90 } as const;

const pct = (a: number, b: number) => (b > 0 ? `${Math.round((a / b) * 100)}%` : "—");
const reais = (cents: number) => (cents / 100).toLocaleString("pt-BR", { style: "currency", currency: "BRL" });

/** Os blocos na ordem do caminho, a partir do início (busca em largura). */
function ordemDosBlocos(g: FlowGraph): string[] {
  const inicio = g.nodes.find((n) => n.type === "trigger");
  if (!inicio) return g.nodes.map((n) => n.id);
  const vistos = new Set<string>([inicio.id]);
  const fila = [inicio.id];
  for (let i = 0; i < fila.length; i++) {
    for (const e of g.edges) if (e.source === fila[i] && !vistos.has(e.target)) {
      vistos.add(e.target);
      fila.push(e.target);
    }
  }
  return [...fila, ...g.nodes.map((n) => n.id).filter((id) => !vistos.has(id))];
}

/**
 * Métricas por bloco do fluxo (fork do Giovane): entraram, avançaram, parados
 * agora e saíram em cada bloco; o randomizador medido até o pagamento (negócio
 * ganho); tudo filtrável por criativo (o anúncio de onde o lead veio).
 */
export function MetricasDoFluxo({ flowId, graph, open, onOpenChange }: { flowId: string; graph: FlowGraph; open: boolean; onOpenChange: (v: boolean) => void }) {
  const t = useT();
  const [dias, setDias] = useState<keyof typeof PERIODOS>("30");
  const [criativo, setCriativo] = useState<string>("");

  const { data, isLoading, error } = useQuery({
    queryKey: ["followup", "metricas", flowId, dias, criativo],
    queryFn: async () => {
      const desde = new Date(Date.now() - PERIODOS[dias] * 24 * 60 * 60 * 1000).toISOString();
      const qs = new URLSearchParams({ desde, ...(criativo ? { criativo } : {}) });
      return (await apiClient.get<{ data: Metricas }>(`/api/v1/ai/followup-flows/${flowId}/metricas?${qs}`)).data;
    },
    enabled: open,
  });

  const porNo = useMemo(() => new Map((data?.nos ?? []).map((n) => [n.node_id, n])), [data]);
  const ordem = useMemo(() => ordemDosBlocos(graph), [graph]);
  const randomizadores = graph.nodes.filter((n) => n.type === "randomizer");

  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent side="right" className="flex w-[520px] max-w-[95vw] flex-col gap-3 overflow-y-auto p-4">
        <SheetTitle>{t("Métricas do fluxo")}</SheetTitle>

        <div className="flex flex-wrap gap-3">
          <div className="space-y-1">
            <Label htmlFor="met-periodo">{t("Período")}</Label>
            <select id="met-periodo" className="rounded-md border border-border bg-transparent px-2 py-1.5 text-sm" value={dias} onChange={(e) => setDias(e.target.value as keyof typeof PERIODOS)}>
              <option value="7">{t("Últimos 7 dias")}</option>
              <option value="30">{t("Últimos 30 dias")}</option>
              <option value="90">{t("Últimos 90 dias")}</option>
            </select>
          </div>
          <div className="min-w-[200px] flex-1 space-y-1">
            <Label htmlFor="met-criativo">{t("Criativo")}</Label>
            <select id="met-criativo" className="w-full rounded-md border border-border bg-transparent px-2 py-1.5 text-sm" value={criativo} onChange={(e) => setCriativo(e.target.value)}>
              <option value="">{t("Todos os criativos")}</option>
              {(data?.criativos ?? []).map((c) => (
                <option key={c.criativo ?? SEM_CRIATIVO} value={c.criativo ?? SEM_CRIATIVO}>
                  {c.criativo ? `${c.titulo ?? c.criativo} (${c.entraram})` : `${t("Sem anúncio de origem")} (${c.entraram})`}
                </option>
              ))}
            </select>
          </div>
        </div>

        {isLoading && <p className="text-sm text-text-muted">{t("Carregando…")}</p>}
        {error && <p className="text-sm text-destructive">{t("Não foi possível carregar as métricas.")}</p>}

        {data && (
          <>
            <div className="rounded-md bg-muted p-2 text-sm">
              {data.inscricoes} {t("leads entraram no fluxo")} · {data.pagaram} {t("pagaram")} ({pct(data.pagaram, data.inscricoes)}) · {reais(data.valor_cents)}
            </div>

            <table className="w-full text-sm" data-testid="metricas-por-bloco">
              <thead>
                <tr className="text-left text-xs text-text-muted">
                  <th className="py-1">{t("Bloco")}</th>
                  <th>{t("Entraram")}</th>
                  <th>{t("Avançaram")}</th>
                  <th>{t("Parados agora")}</th>
                  <th>{t("Saíram aqui")}</th>
                </tr>
              </thead>
              <tbody>
                {ordem.map((id) => {
                  const no = graph.nodes.find((n) => n.id === id);
                  const m = porNo.get(id);
                  if (!no) return null;
                  return (
                    <tr key={id} className="border-t border-border">
                      <td className="py-1">{no.label}</td>
                      <td>{m?.entraram ?? 0}</td>
                      <td>
                        {no.type === "end" ? `${m?.concluiram ?? 0} ${t("terminaram")}` : `${m?.avancaram ?? 0} (${pct(m?.avancaram ?? 0, m?.entraram ?? 0)})`}
                      </td>
                      <td>{m?.parados ?? 0}</td>
                      <td>{m?.sairam ?? 0}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>

            {randomizadores.map((r) => {
              if (r.type !== "randomizer") return null;
              const linhas = r.config.caminhos.map((c) => data.caminhos.find((x) => x.node_id === r.id && x.caminho === c.id) ?? { node_id: r.id, caminho: c.id, entraram: 0, pagaram: 0, valor_cents: 0 });
              const melhor = linhas.reduce<Caminho | null>((a, b) => (b.entraram > 0 && (!a || b.pagaram / b.entraram > a.pagaram / Math.max(a.entraram, 1)) ? b : a), null);
              return (
                <div key={r.id} className="space-y-1 rounded-md border border-border p-2">
                  <p className="text-sm font-medium">
                    {t("Randomizador")}: {r.label} — {t("medido até o pagamento")}
                  </p>
                  <table className="w-full text-sm">
                    <thead>
                      <tr className="text-left text-xs text-text-muted">
                        <th>{t("Caminho")}</th>
                        <th>{t("Entraram")}</th>
                        <th>{t("Pagaram")}</th>
                        <th>{t("Conversão")}</th>
                        <th>{t("Valor")}</th>
                      </tr>
                    </thead>
                    <tbody>
                      {linhas.map((l) => (
                        <tr key={l.caminho} className="border-t border-border">
                          <td>
                            {r.config.caminhos.find((c) => c.id === l.caminho)?.label ?? l.caminho}
                            {melhor && melhor.caminho === l.caminho && l.pagaram > 0 ? ` ★` : ""}
                          </td>
                          <td>{l.entraram}</td>
                          <td>{l.pagaram}</td>
                          <td>{pct(l.pagaram, l.entraram)}</td>
                          <td>{reais(l.valor_cents)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              );
            })}

            <p className="text-xs text-text-muted">
              {t("Pagou = o negócio do lead foi marcado como ganho (venda aprovada). O criativo é o anúncio de onde o lead veio (anúncio da Meta ou link com utm_ad/utm_content).")}
            </p>
          </>
        )}
      </SheetContent>
    </Sheet>
  );
}
