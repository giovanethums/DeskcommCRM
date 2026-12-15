"use client";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { useFollowupFlows } from "@/hooks/followup/useFollowupFlows";
import { useT } from "@/hooks/i18n/useT";
import { useTeamMembers } from "@/hooks/team/useTeamMembers";
import { EVENTOS_DO_PIXEL, EVENTOS_DO_PIXEL_NA_TELA } from "@/lib/followup/vocabulario";

import type { ConfigOf } from "./shared";

const SELECT = "w-full rounded-md border border-border bg-transparent px-2 py-1.5 text-sm";

/** Distribuidor: cada atendente recebe a parte do dia na proporção do peso. */
export function DistributeForm({ config, onChange }: { config: ConfigOf<"distribute">; onChange: (c: ConfigOf<"distribute">) => void }) {
  const t = useT();
  const { data } = useTeamMembers();
  const membros = (Array.isArray(data?.data) ? data.data : []).filter((m) => m.role !== "viewer");
  const lista = config.atendentes;
  const total = lista.reduce((a, x) => a + (x.user_id ? x.peso : 0), 0) || 1;
  const trocar = (i: number, patch: Partial<(typeof lista)[number]>) =>
    onChange({ atendentes: lista.map((a, j) => (j === i ? { ...a, ...patch } : a)) });
  return (
    <div className="space-y-3">
      <p className="text-xs text-text-muted">
        {t("Cada lead que passar aqui vai para um atendente, respeitando a porcentagem de cada um ao longo do dia. A conversa e o negócio passam a ser dele.")}
      </p>
      {lista.map((a, i) => (
        <div key={i} className="flex items-center gap-2">
          <select aria-label={t("Atendente")} className={SELECT} value={a.user_id} onChange={(e) => trocar(i, { user_id: e.target.value })}>
            <option value="">{t("Escolha o atendente")}</option>
            {membros.map((m) => (
              <option key={m.user_id} value={m.user_id}>
                {m.full_name ?? m.user_id}
              </option>
            ))}
          </select>
          <Input
            aria-label={t("Peso")}
            type="number"
            min={1}
            max={100}
            className="w-20"
            value={a.peso}
            onChange={(e) => trocar(i, { peso: Math.min(100, Math.max(1, Number(e.target.value) || 1)) })}
          />
          <span className="w-12 text-right text-xs text-text-muted">{a.user_id ? `${Math.round((a.peso / total) * 100)}%` : ""}</span>
          <Button type="button" variant="ghost" size="sm" onClick={() => onChange({ atendentes: lista.filter((_, j) => j !== i) })}>
            {t("Remover")}
          </Button>
        </div>
      ))}
      {lista.length < 20 && (
        <Button type="button" variant="outline" size="sm" onClick={() => onChange({ atendentes: [...lista, { user_id: "", peso: 50 }] })}>
          {t("Adicionar atendente")}
        </Button>
      )}
    </div>
  );
}

/** Notificar equipe: o aviso vai ao número da equipe de Configurações › Avisos. */
export function NotifyTeamForm() {
  const t = useT();
  return (
    <p className="text-sm text-text-muted">
      {t("Manda à equipe um resumo do negócio (nome, telefone, funil, responsável e o link) pelo WhatsApp da equipe cadastrado em Avisos. O título deste bloco vai como motivo do aviso.")}
    </p>
  );
}

/** Venda aprovada: grava o valor e move o negócio para a etapa de ganho do funil. */
export function SaleApprovedForm({ config, onChange }: { config: ConfigOf<"sale_approved">; onChange: (c: ConfigOf<"sale_approved">) => void }) {
  const t = useT();
  return (
    <div className="space-y-2">
      <Label htmlFor="venda-valor">{t("Valor da venda")}</Label>
      <Input id="venda-valor" value={config.valor} placeholder="197,00" onChange={(e) => onChange({ valor: e.target.value })} />
      <p className="text-xs text-text-muted">
        {t("Pode ser um número ou um campo do negócio, como {{lead.custom_fields.valor}}. Vazio mantém o valor que o negócio já tem. O negócio vai para a etapa de ganho do funil, e a compra segue para a Meta e o Google quando estiverem conectados.")}
      </p>
    </div>
  );
}

/** Pixel: um evento padrão da Meta para quem veio do anúncio. */
export function PixelForm({ config, onChange }: { config: ConfigOf<"pixel">; onChange: (c: ConfigOf<"pixel">) => void }) {
  const t = useT();
  return (
    <div className="space-y-2">
      <Label htmlFor="pixel-evento">{t("Evento da Meta")}</Label>
      <select id="pixel-evento" className={SELECT} value={config.evento} onChange={(e) => onChange({ ...config, evento: e.target.value })}>
        <option value="">{t("Escolha o evento")}</option>
        {EVENTOS_DO_PIXEL.map((ev) => (
          <option key={ev} value={ev}>
            {t(EVENTOS_DO_PIXEL_NA_TELA[ev])}
          </option>
        ))}
      </select>
      <p className="text-xs text-text-muted">
        {t("Vai uma vez por lead, só para quem veio de anúncio da Meta. A compra não precisa deste bloco: ela sai sozinha no bloco Venda aprovada.")}
      </p>
    </div>
  );
}

/** Conexão de fluxo: encerra este fluxo e inscreve o contato no escolhido. */
export function FlowJumpForm({
  config,
  onChange,
  fluxoAtualId,
}: {
  config: ConfigOf<"flow_jump">;
  onChange: (c: ConfigOf<"flow_jump">) => void;
  fluxoAtualId?: string;
}) {
  const t = useT();
  const { data } = useFollowupFlows();
  const fluxos = (Array.isArray(data) ? data : []).filter((f) => f.id !== fluxoAtualId);
  return (
    <div className="space-y-2">
      <Label htmlFor="fluxo-destino">{t("Fluxo de destino")}</Label>
      <select id="fluxo-destino" className={SELECT} value={config.flow_pointer_id} onChange={(e) => onChange({ flow_pointer_id: e.target.value })}>
        <option value="">{t("Escolha o fluxo")}</option>
        {fluxos.map((f) => (
          <option key={f.id} value={f.id}>
            {f.name}
          </option>
        ))}
      </select>
      <p className="text-xs text-text-muted">{t("Este fluxo termina aqui e o contato começa o fluxo escolhido, que precisa estar publicado.")}</p>
    </div>
  );
}
