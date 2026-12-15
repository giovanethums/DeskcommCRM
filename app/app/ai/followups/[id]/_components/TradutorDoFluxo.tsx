"use client";

import Link from "next/link";
import { useState } from "react";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Sheet, SheetContent, SheetTitle } from "@/components/ui/sheet";
import { useT } from "@/hooks/i18n/useT";
import { apiClient } from "@/lib/api/client";

const ROTULO_DO_IDIOMA = {
  es: "Espanhol (América Latina)",
  "es-ES": "Espanhol (Espanha)",
  en: "Inglês",
  "pt-PT": "Português de Portugal",
  it: "Italiano",
  fr: "Francês",
  de: "Alemão",
} as const;
const IDIOMAS = Object.keys(ROTULO_DO_IDIOMA) as Array<keyof typeof ROTULO_DO_IDIOMA>;

const MOEDAS = ["USD", "EUR", "MXN", "COP", "CLP", "ARS", "PEN", "GBP", "CAD", "BRL"] as const;

interface Resultado {
  id: string;
  nome: string;
  textos_traduzidos: number;
  pendencias: Array<{ node_id: string; rotulo: string; motivo: string }>;
}

/**
 * Tradutor de fluxo (fork do Giovane): cria uma CÓPIA do fluxo em outro idioma
 * e moeda. O fluxo de origem não muda; a cópia nasce em rascunho.
 */
export function TradutorDoFluxo({ flowId, open, onOpenChange }: { flowId: string; open: boolean; onOpenChange: (v: boolean) => void }) {
  const t = useT();
  const [idioma, setIdioma] = useState<string>("es");
  const [moeda, setMoeda] = useState<string>("USD");
  const [precos, setPrecos] = useState<Array<{ de: string; para: string }>>([{ de: "", para: "" }]);
  const [ocupado, setOcupado] = useState(false);
  const [erro, setErro] = useState<string | null>(null);
  const [resultado, setResultado] = useState<Resultado | null>(null);

  const traduzir = async () => {
    setOcupado(true);
    setErro(null);
    try {
      const r = await apiClient.post<{ data: Resultado }>(`/api/v1/ai/followup-flows/${flowId}/traduzir`, {
        idioma,
        moeda,
        precos: precos.filter((p) => p.de.trim() && p.para.trim()),
      });
      setResultado(r.data);
    } catch (e) {
      setErro(e instanceof Error ? e.message : t("Não foi possível traduzir."));
    } finally {
      setOcupado(false);
    }
  };

  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent side="right" className="flex w-[440px] max-w-[95vw] flex-col gap-3 overflow-y-auto p-4">
        <SheetTitle>{t("Traduzir fluxo")}</SheetTitle>
        <p className="text-xs text-text-muted">
          {t("Cria uma cópia deste fluxo em outro idioma e moeda, em rascunho. Este fluxo não muda. A IA traduz as mensagens, o menu, o carrossel e as respostas esperadas; os preços seguem a tabela abaixo.")}
        </p>

        {!resultado && (
          <>
            <div className="space-y-1">
              <Label htmlFor="trad-idioma">{t("Idioma")}</Label>
              <select id="trad-idioma" className="w-full rounded-md border border-border bg-transparent px-2 py-1.5 text-sm" value={idioma} onChange={(e) => setIdioma(e.target.value)}>
                {IDIOMAS.map((v) => (
                  <option key={v} value={v}>
                    {t(ROTULO_DO_IDIOMA[v])}
                  </option>
                ))}
              </select>
            </div>
            <div className="space-y-1">
              <Label htmlFor="trad-moeda">{t("Moeda")}</Label>
              <select id="trad-moeda" className="w-full rounded-md border border-border bg-transparent px-2 py-1.5 text-sm" value={moeda} onChange={(e) => setMoeda(e.target.value)}>
                {MOEDAS.map((m) => (
                  <option key={m} value={m}>
                    {m}
                  </option>
                ))}
              </select>
            </div>
            <div className="space-y-2">
              <Label>{t("Preços (como está no fluxo → preço no país novo)")}</Label>
              {precos.map((p, i) => (
                <div key={i} className="flex items-center gap-2">
                  <Input aria-label={t("Preço no fluxo")} placeholder="47,00" value={p.de} onChange={(e) => setPrecos(precos.map((x, j) => (j === i ? { ...x, de: e.target.value } : x)))} />
                  <span aria-hidden>→</span>
                  <Input aria-label={t("Preço no país novo")} placeholder="9.90" value={p.para} onChange={(e) => setPrecos(precos.map((x, j) => (j === i ? { ...x, para: e.target.value } : x)))} />
                </div>
              ))}
              {precos.length < 30 && (
                <Button type="button" variant="outline" size="sm" onClick={() => setPrecos([...precos, { de: "", para: "" }])}>
                  {t("Adicionar preço")}
                </Button>
              )}
            </div>
            {erro && <p className="text-sm text-destructive">{erro}</p>}
            <Button type="button" onClick={traduzir} disabled={ocupado} data-testid="traduzir-fluxo-criar">
              {ocupado ? t("Traduzindo…") : t("Criar cópia traduzida")}
            </Button>
          </>
        )}

        {resultado && (
          <div className="space-y-3">
            <p className="text-sm">
              {t("Cópia criada")}: <strong>{resultado.nome}</strong> · {resultado.textos_traduzidos} {t("textos traduzidos")}
            </p>
            {resultado.pendencias.length > 0 && (
              <div className="space-y-1 rounded-md border border-border p-2">
                <p className="text-sm font-medium">{t("Confira antes de publicar")}</p>
                <ul className="list-disc space-y-1 pl-4 text-sm">
                  {resultado.pendencias.map((p, i) => (
                    <li key={i}>
                      {p.rotulo ? <strong>{p.rotulo}: </strong> : null}
                      {p.motivo}
                    </li>
                  ))}
                </ul>
              </div>
            )}
            <Link className="text-sm font-medium underline" href={`/app/ai/followups/${resultado.id}`}>
              {t("Abrir a cópia traduzida")}
            </Link>
          </div>
        )}
      </SheetContent>
    </Sheet>
  );
}
