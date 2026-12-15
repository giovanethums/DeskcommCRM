"use client";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { useT } from "@/hooks/i18n/useT";

import { MIDIA_DO_CARD_NA_TELA } from "@/lib/followup/vocabulario";

import type { ConfigOf } from "./shared";

const SELECT = "rounded-md border border-border bg-transparent px-2 py-1.5 text-sm";

/** Menu: lista de opções. A resposta do lead chega como o título da opção. */
export function MenuForm({ config, onChange }: { config: ConfigOf<"menu">; onChange: (c: ConfigOf<"menu">) => void }) {
  const t = useT();
  const opcoes = config.opcoes;
  const proximoId = () => {
    let n = opcoes.length + 1;
    while (opcoes.some((o) => o.id === `op${n}`)) n++;
    return `op${n}`;
  };
  return (
    <div className="space-y-3">
      <div className="space-y-1.5">
        <Label htmlFor="menu-texto">{t("Mensagem")}</Label>
        <Textarea id="menu-texto" rows={3} value={config.texto} onChange={(e) => onChange({ ...config, texto: e.target.value })} />
      </div>
      <div className="space-y-1.5">
        <Label htmlFor="menu-botao">{t("Texto do botão que abre as opções")}</Label>
        <Input id="menu-botao" maxLength={20} value={config.botao} onChange={(e) => onChange({ ...config, botao: e.target.value })} />
      </div>
      <Label>{t("Opções (até 10)")}</Label>
      {opcoes.map((o, i) => (
        <div key={o.id} className="flex items-center gap-2">
          <Input
            aria-label={t("Título da opção")}
            maxLength={24}
            placeholder={t("Título (até 24 letras)")}
            value={o.titulo}
            onChange={(e) => onChange({ ...config, opcoes: opcoes.map((x, j) => (j === i ? { ...x, titulo: e.target.value } : x)) })}
          />
          <Button type="button" variant="ghost" size="sm" onClick={() => onChange({ ...config, opcoes: opcoes.filter((_, j) => j !== i) })}>
            {t("Remover")}
          </Button>
        </div>
      ))}
      {opcoes.length < 10 && (
        <Button type="button" variant="outline" size="sm" onClick={() => onChange({ ...config, opcoes: [...opcoes, { id: proximoId(), titulo: "" }] })}>
          {t("Adicionar opção")}
        </Button>
      )}
      <p className="text-xs text-text-muted">
        {t("Para seguir um caminho por opção, ligue este bloco a um bloco Resposta (texto) com uma regra \"igual a\" para o título de cada opção.")}{" "}
        {t("Só sai por número conectado pela API (Conexões › Números pela API).")}
      </p>
    </div>
  );
}

/** Carrossel: 2 a 10 cards com imagem ou vídeo, texto e botões. */
export function CarouselForm({ config, onChange }: { config: ConfigOf<"carousel">; onChange: (c: ConfigOf<"carousel">) => void }) {
  const t = useT();
  const cards = config.cards;
  type Card = (typeof cards)[number];
  const trocar = (i: number, patch: Partial<Card>) => onChange({ ...config, cards: cards.map((c, j) => (j === i ? { ...c, ...patch } : c)) });
  // Os botões são iguais em todos os cards (exigência do WhatsApp): edita-se no primeiro e copia o formato.
  const modelo = cards[0]?.botoes ?? [];
  return (
    <div className="space-y-3">
      <div className="space-y-1.5">
        <Label htmlFor="carrossel-texto">{t("Mensagem acima dos cards")}</Label>
        <Textarea id="carrossel-texto" rows={2} value={config.texto} onChange={(e) => onChange({ ...config, texto: e.target.value })} />
      </div>
      {cards.map((c, i) => (
        <div key={i} className="space-y-2 rounded-md border border-border p-2">
          <div className="flex items-center justify-between">
            <span className="text-sm font-medium">
              {t("Card")} {i + 1}
            </span>
            {cards.length > 2 && (
              <Button type="button" variant="ghost" size="sm" onClick={() => onChange({ ...config, cards: cards.filter((_, j) => j !== i) })}>
                {t("Remover")}
              </Button>
            )}
          </div>
          <div className="flex gap-2">
            <select aria-label={t("Tipo de mídia")} className={SELECT} value={c.tipo_midia} onChange={(e) => trocar(i, { tipo_midia: e.target.value as Card["tipo_midia"] })}>
              {(["image", "video"] as const).map((m) => (
                <option key={m} value={m}>
                  {t(MIDIA_DO_CARD_NA_TELA[m])}
                </option>
              ))}
            </select>
            <Input aria-label={t("Link da imagem ou do vídeo")} placeholder="https://…" value={c.midia_url} onChange={(e) => trocar(i, { midia_url: e.target.value })} />
          </div>
          <Input aria-label={t("Texto do card")} maxLength={160} placeholder={t("Texto do card")} value={c.texto} onChange={(e) => trocar(i, { texto: e.target.value })} />
          {c.botoes.map((b, k) => (
            <div key={k} className="flex gap-2">
              <Input
                aria-label={t("Texto do botão")}
                maxLength={20}
                value={b.titulo}
                onChange={(e) => trocar(i, { botoes: c.botoes.map((x, m) => (m === k ? { ...x, titulo: e.target.value } : x)) })}
              />
              {b.tipo === "url" && (
                <Input
                  aria-label={t("Link do botão")}
                  placeholder="https://…"
                  value={b.url ?? ""}
                  onChange={(e) => trocar(i, { botoes: c.botoes.map((x, m) => (m === k ? { ...x, url: e.target.value } : x)) })}
                />
              )}
            </div>
          ))}
        </div>
      ))}
      {cards.length < 10 && (
        <Button
          type="button"
          variant="outline"
          size="sm"
          onClick={() => onChange({ ...config, cards: [...cards, { midia_url: "", tipo_midia: "image", texto: "", botoes: modelo.map((b) => ({ ...b, url: "" })) }] })}
        >
          {t("Adicionar card")}
        </Button>
      )}
      <p className="text-xs text-text-muted">{t("Só sai por número conectado pela API (Conexões › Números pela API).")}</p>
    </div>
  );
}

/** Botão PIX: mensagem com o botão de copiar a chave. */
export function PixButtonForm({ config, onChange }: { config: ConfigOf<"pix_button">; onChange: (c: ConfigOf<"pix_button">) => void }) {
  const t = useT();
  return (
    <div className="space-y-3">
      <div className="space-y-1.5">
        <Label htmlFor="pix-texto">{t("Mensagem")}</Label>
        <Textarea id="pix-texto" rows={3} value={config.texto} onChange={(e) => onChange({ ...config, texto: e.target.value })} />
      </div>
      <div className="space-y-1.5">
        <Label htmlFor="pix-chave">{t("Chave PIX")}</Label>
        <Input id="pix-chave" value={config.chave} onChange={(e) => onChange({ ...config, chave: e.target.value })} />
      </div>
      <div className="space-y-1.5">
        <Label htmlFor="pix-valor">{t("Valor (opcional)")}</Label>
        <Input id="pix-valor" placeholder="47,00" value={config.valor ?? ""} onChange={(e) => onChange({ ...config, valor: e.target.value })} />
      </div>
      <div className="space-y-1.5">
        <Label htmlFor="pix-botao">{t("Texto do botão")}</Label>
        <Input id="pix-botao" maxLength={20} value={config.nome_botao ?? ""} onChange={(e) => onChange({ ...config, nome_botao: e.target.value })} />
      </div>
      <p className="text-xs text-text-muted">{t("Só sai por número conectado pela API (Conexões › Números pela API).")}</p>
    </div>
  );
}
