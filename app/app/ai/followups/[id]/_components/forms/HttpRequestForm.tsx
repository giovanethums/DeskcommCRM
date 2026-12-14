"use client";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { useT } from "@/hooks/i18n/useT";
import { METODOS_DA_API } from "@/lib/followup/vocabulario";

import type { ConfigOf } from "./shared";

type Config = ConfigOf<"http_request">;
const METODOS: Config["metodo"][] = ["GET", "POST", "PUT", "PATCH", "DELETE"];

/**
 * O bloco API: para onde chamar, o que mandar e o que guardar da resposta.
 * `{{variável}}` vale na URL, nos cabeçalhos e no corpo.
 */
export function HttpRequestForm({ config, onChange }: { config: Config; onChange: (c: Config) => void }) {
  const t = useT();
  const mudar = (parcial: Partial<Config>) => onChange({ ...config, ...parcial });
  const comCorpo = config.metodo !== "GET" && config.metodo !== "DELETE";

  return (
    <div className="space-y-4">
      <div className="flex gap-2">
        <select
          aria-label={t("Método")}
          className="rounded-md border border-border bg-transparent px-2 text-sm"
          value={config.metodo}
          onChange={(e) => mudar({ metodo: e.target.value as Config["metodo"] })}
        >
          {METODOS.map((m) => (
            <option key={m} value={m}>
              {t(METODOS_DA_API[m])}
            </option>
          ))}
        </select>
        <Input
          aria-label={t("Endereço (URL)")}
          placeholder="https://"
          value={config.url}
          maxLength={2000}
          onChange={(e) => mudar({ url: e.target.value })}
        />
      </div>

      <div className="space-y-2">
        <Label>{t("Cabeçalhos")}</Label>
        {config.cabecalhos.map((c, i) => (
          <div key={i} className="flex gap-2">
            <Input
              aria-label={t("Nome do cabeçalho")}
              placeholder="Authorization"
              value={c.nome}
              onChange={(e) => mudar({ cabecalhos: config.cabecalhos.map((x, j) => (j === i ? { ...x, nome: e.target.value } : x)) })}
            />
            <Input
              aria-label={t("Valor do cabeçalho")}
              value={c.valor}
              onChange={(e) => mudar({ cabecalhos: config.cabecalhos.map((x, j) => (j === i ? { ...x, valor: e.target.value } : x)) })}
            />
            <Button variant="ghost" size="sm" onClick={() => mudar({ cabecalhos: config.cabecalhos.filter((_, j) => j !== i) })}>
              {t("Remover")}
            </Button>
          </div>
        ))}
        <Button
          variant="outline"
          size="sm"
          disabled={config.cabecalhos.length >= 10}
          onClick={() => mudar({ cabecalhos: [...config.cabecalhos, { nome: "", valor: "" }] })}
        >
          {t("Adicionar cabeçalho")}
        </Button>
        <p className="text-xs text-text-muted">
          {t("Quem edita o fluxo vê o valor dos cabeçalhos. Use uma chave só para esta integração.")}
        </p>
      </div>

      {comCorpo && (
        <div className="space-y-2">
          <Label htmlFor="http-corpo">{t("Corpo (JSON)")}</Label>
          <Textarea
            id="http-corpo"
            rows={6}
            value={config.corpo ?? ""}
            maxLength={10000}
            placeholder={'{ "nome": "{{contact.name}}", "telefone": "{{contact.phone_number}}" }'}
            onChange={(e) => mudar({ corpo: e.target.value })}
          />
        </div>
      )}

      <div className="space-y-2">
        <Label>{t("Guardar da resposta")}</Label>
        {config.salvar.map((s, i) => (
          <div key={i} className="flex gap-2">
            <Input
              aria-label={t("Caminho na resposta")}
              placeholder="pedido.status"
              value={s.caminho}
              onChange={(e) => mudar({ salvar: config.salvar.map((x, j) => (j === i ? { ...x, caminho: e.target.value } : x)) })}
            />
            <Input
              aria-label={t("Campo do negócio")}
              placeholder="status_pedido"
              value={s.campo}
              onChange={(e) => mudar({ salvar: config.salvar.map((x, j) => (j === i ? { ...x, campo: e.target.value } : x)) })}
            />
            <Button variant="ghost" size="sm" onClick={() => mudar({ salvar: config.salvar.filter((_, j) => j !== i) })}>
              {t("Remover")}
            </Button>
          </div>
        ))}
        <Button
          variant="outline"
          size="sm"
          disabled={config.salvar.length >= 10}
          onClick={() => mudar({ salvar: [...config.salvar, { caminho: "", campo: "" }] })}
        >
          {t("Adicionar campo")}
        </Button>
      </div>

      <p className="text-xs text-text-muted">
        {t("Se o outro sistema responder com sucesso, o fluxo segue por Sucesso; em erro, fora do ar ou sem resposta em 10 segundos, segue por Erro.")}
      </p>
    </div>
  );
}
