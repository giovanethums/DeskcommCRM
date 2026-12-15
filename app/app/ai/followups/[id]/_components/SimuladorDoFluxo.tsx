"use client";

import { useState } from "react";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Sheet, SheetContent, SheetTitle } from "@/components/ui/sheet";
import { Textarea } from "@/components/ui/textarea";
import { useT } from "@/hooks/i18n/useT";
import { HTTP_SUCESSO_BRANCH_ID, type FlowGraph } from "@/lib/followup/graph-schema";
import {
  aplicarEvento,
  escolherDesfecho,
  iniciarSimulacao,
  pularEspera,
  responderComoLead,
  type EstadoDaSimulacao,
  type LeadSimulado,
} from "@/lib/followup/simulador";

/** "chave=valor" por linha → objeto. */
function lerCampos(texto: string): Record<string, string> {
  const out: Record<string, string> = {};
  for (const linha of texto.split("\n")) {
    const i = linha.indexOf("=");
    if (i > 0) out[linha.slice(0, i).trim()] = linha.slice(i + 1).trim();
  }
  return out;
}

/**
 * Simulador de fluxo: roda o rascunho que está na tela, sem enviar nada e sem
 * gravar nada. Quem simula responde como o lead, pula esperas, escolhe a classe
 * da IA e o resultado da API, e manda eventos de fora (ex.: pedido pago).
 */
export function SimuladorDoFluxo({ graph, open, onOpenChange }: { graph: FlowGraph; open: boolean; onOpenChange: (v: boolean) => void }) {
  const t = useT();
  const [nome, setNome] = useState("Maria");
  const [tags, setTags] = useState("");
  const [campos, setCampos] = useState("");
  const [estado, setEstado] = useState<EstadoDaSimulacao | null>(null);
  const [resposta, setResposta] = useState("");
  const [evTag, setEvTag] = useState("");
  const [evCampo, setEvCampo] = useState("");

  const rotulo = (id: string | null) => graph.nodes.find((n) => n.id === id)?.label ?? id ?? "";

  const iniciar = () => {
    const lead: LeadSimulado = {
      lead_stage: null,
      tags: tags.split(",").map((x) => x.trim()).filter(Boolean),
      steps_taken: 0,
      last_outcome: null,
      contact_name: nome,
      custom_fields: lerCampos(campos),
    };
    setEstado(iniciarSimulacao(graph, lead));
  };

  const responder = () => {
    if (!estado || !resposta.trim()) return;
    setEstado(responderComoLead(estado, graph, resposta.trim()));
    setResposta("");
  };

  const evento = () => {
    if (!estado) return;
    const [chave, ...resto] = evCampo.split("=");
    const campo = chave?.trim() && resto.length ? { chave: chave.trim(), valor: resto.join("=").trim() } : undefined;
    if (!evTag.trim() && !campo) return;
    setEstado(
      aplicarEvento(estado, {
        ...(evTag.trim() ? { tag: evTag.trim() } : {}),
        ...(campo ? { campo } : {}),
        descricao: [evTag.trim() && `tag ${evTag.trim()}`, campo && `${campo.chave} = ${campo.valor}`].filter(Boolean).join(", "),
      }),
    );
    setEvTag("");
    setEvCampo("");
  };

  const p = estado?.pendencia ?? null;

  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent side="right" className="flex w-[440px] max-w-[95vw] flex-col gap-3 overflow-y-auto p-4">
        <SheetTitle>{t("Simular fluxo")}</SheetTitle>
        <p className="text-xs text-text-muted">
          {t("Roda o fluxo que está na tela, mesmo sem publicar. Nada é enviado e nada é gravado: as mensagens aparecem aqui.")}
        </p>

        <div className="space-y-2 rounded-md border border-border p-2">
          <Label htmlFor="sim-nome">{t("Nome do lead")}</Label>
          <Input id="sim-nome" value={nome} onChange={(e) => setNome(e.target.value)} />
          <Label htmlFor="sim-tags">{t("Tags (separadas por vírgula)")}</Label>
          <Input id="sim-tags" value={tags} onChange={(e) => setTags(e.target.value)} />
          <Label htmlFor="sim-campos">{t("Campos do negócio (um por linha: campo=valor)")}</Label>
          <Textarea id="sim-campos" rows={2} value={campos} onChange={(e) => setCampos(e.target.value)} />
          <Button type="button" size="sm" onClick={iniciar} data-testid="simular-iniciar">
            {estado ? t("Recomeçar") : t("Começar simulação")}
          </Button>
        </div>

        {estado && (
          <>
            <div className="flex flex-col gap-2" data-testid="simular-conversa">
              {estado.bolhas.map((b, i) => (
                <div
                  key={i}
                  className={
                    b.de === "lead"
                      ? "ml-auto max-w-[85%] whitespace-pre-wrap rounded-lg bg-accent-soft px-3 py-2 text-sm"
                      : b.de === "fluxo"
                        ? "mr-auto max-w-[85%] whitespace-pre-wrap rounded-lg bg-success-bg px-3 py-2 text-sm"
                        : "mx-auto max-w-[95%] whitespace-pre-wrap text-center text-xs text-text-muted"
                  }
                >
                  {b.texto}
                </div>
              ))}
            </div>

            <div className="rounded-md bg-muted p-2 text-xs text-text-muted">
              {estado.fim
                ? `${t("Terminou")}: ${estado.fim}`
                : p
                  ? `${t("Parado em")}: ${rotulo(p.no_id)}`
                  : t("Andando")}
              {" · "}
              {t("Relógio da simulação")}: {new Date(estado.agora).toLocaleString()}
              {estado.lead.tags.length > 0 && ` · ${t("Tags")}: ${estado.lead.tags.join(", ")}`}
            </div>

            {!estado.fim && (
              <div className="space-y-2">
                {p?.tipo === "classificar" && (
                  <div className="flex flex-wrap gap-2">
                    <span className="w-full text-xs">{t("Como a IA classificaria esta resposta?")}</span>
                    {p.opcoes.map((o) => (
                      <Button key={o.id} type="button" size="sm" variant="outline" onClick={() => setEstado(escolherDesfecho(estado, graph, o.id))}>
                        {o.rotulo}
                      </Button>
                    ))}
                  </div>
                )}
                {p?.tipo === "api" && (
                  <div className="flex flex-wrap gap-2">
                    <span className="w-full text-xs">{t("Resultado da chamada da API (nenhuma chamada é feita):")}</span>
                    <Button type="button" size="sm" variant="outline" onClick={() => setEstado(escolherDesfecho(estado, graph, HTTP_SUCESSO_BRANCH_ID))}>
                      {t("Sucesso")}
                    </Button>
                    <Button type="button" size="sm" variant="outline" onClick={() => setEstado(escolherDesfecho(estado, graph, "erro"))}>
                      {t("Erro")}
                    </Button>
                  </div>
                )}
                <div className="flex gap-2">
                  <Input
                    aria-label={t("Responder como o lead")}
                    placeholder={t("Responder como o lead")}
                    value={resposta}
                    onChange={(e) => setResposta(e.target.value)}
                    onKeyDown={(e) => e.key === "Enter" && responder()}
                  />
                  <Button type="button" size="sm" onClick={responder}>
                    {t("Enviar")}
                  </Button>
                </div>
                {(p?.tipo === "espera" || p?.tipo === "resposta") && (
                  <Button type="button" size="sm" variant="outline" onClick={() => setEstado(pularEspera(estado, graph))}>
                    {t("Pular espera")}
                  </Button>
                )}
                <div className="space-y-1 rounded-md border border-border p-2">
                  <span className="text-xs font-medium">{t("Evento de fora (ex.: pedido pago na Dashfull)")}</span>
                  <Input aria-label={t("Tag que o lead ganha")} placeholder={t("Tag que o lead ganha")} value={evTag} onChange={(e) => setEvTag(e.target.value)} />
                  <Input aria-label={t("Campo que muda (campo=valor)")} placeholder={t("Campo que muda (campo=valor)")} value={evCampo} onChange={(e) => setEvCampo(e.target.value)} />
                  <Button type="button" size="sm" variant="outline" onClick={evento}>
                    {t("Aplicar evento")}
                  </Button>
                  <p className="text-xs text-text-muted">{t("O fluxo lê a mudança no próximo passo: depois do evento, pule a espera ou responda.")}</p>
                </div>
              </div>
            )}
          </>
        )}
      </SheetContent>
    </Sheet>
  );
}
