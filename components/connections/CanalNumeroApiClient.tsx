"use client";
import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { apiClient } from "@/lib/api/client";
import { useT } from "@/hooks/i18n/useT";
import { useFunis } from "@/hooks/campanhas/useDestinoDaCampanha";
import { ChannelAiAccess } from "./ChannelAiAccess";

/**
 * Conectar número pela API do fornecedor (fork do Giovane). O número já está
 * pareado no painel do fornecedor: aqui NÃO há QR Code — um aparelho pareado em
 * dois lugares derruba o número. O nome do serviço vem do servidor
 * (`lint:channels`). Ver `app/api/v1/channels/numero-api/route.ts`.
 */

const ROTA = "/api/v1/channels/numero-api";

interface Numero {
  channel_session_id: string;
  session_id: string;
  display_name: string | null;
  phone_number: string | null;
  status: string | null;
}

export function CanalNumeroApiClient() {
  const t = useT();
  const qc = useQueryClient();
  const { data } = useQuery({
    queryKey: ["canal-numero-api"],
    queryFn: async () => (await apiClient.get<{ data: { label: string; numbers: Numero[] } }>(ROTA)).data,
  });
  const [sessao, setSessao] = useState("");
  const [chave, setChave] = useState("");
  const [segredo, setSegredo] = useState("");
  const [assumir, setAssumir] = useState(false);
  const [oferta, setOferta] = useState<string | null>(null);
  const { data: funis } = useFunis();
  const [ocupado, setOcupado] = useState<string | null>(null);

  const carregar = () => qc.invalidateQueries({ queryKey: ["canal-numero-api"] });
  const podeConectar = sessao.trim() && chave.trim().length >= 10 && segredo.trim().length >= 16 && assumir;

  const conectar = async () => {
    setOcupado("conectar");
    try {
      await apiClient.post(ROTA, { session_id: sessao, api_key: chave, signing_secret: segredo, assumir_entrega: assumir, pipeline_id: oferta });
      // Chave e segredo saem da memória da tela assim que gravados: não voltam num GET.
      setSessao("");
      setChave("");
      setSegredo("");
      setAssumir(false);
      toast.success(t("Número conectado. As mensagens dele chegam ao Inbox."));
      await carregar();
    } catch (e) {
      toast.error(e instanceof Error ? t(e.message) : t("Não foi possível conectar."));
    } finally {
      setOcupado(null);
    }
  };

  const desconectar = async (id: string) => {
    setOcupado(id);
    try {
      await apiClient.delete(`/api/v1/channel-sessions/${id}`);
      toast.success(t("Número desconectado do CRM. Ele continua pareado no painel do fornecedor."));
      await carregar();
    } catch (e) {
      toast.error(e instanceof Error ? t(e.message) : t("Não foi possível desconectar."));
    } finally {
      setOcupado(null);
    }
  };

  return (
    <div className="flex flex-col gap-4" data-testid="canal-numero-api">
      {(data?.numbers ?? []).map((n) => (
        <Card key={n.channel_session_id} className="flex flex-col gap-3 p-4">
          <div className="flex items-center justify-between gap-3">
            <div>
              <p className="text-sm font-medium">{n.phone_number ?? n.display_name ?? n.session_id}</p>
              <p className="text-xs text-muted-foreground">
                {t("Sessão")} {n.session_id}
              </p>
            </div>
            <div className="flex items-center gap-2">
              <Badge variant={n.status === "WORKING" ? "secondary" : "outline"}>{n.status ?? "—"}</Badge>
              <Button variant="outline" size="sm" onClick={() => desconectar(n.channel_session_id)} disabled={ocupado !== null}>
                {ocupado === n.channel_session_id ? t("Desconectando…") : t("Desconectar")}
              </Button>
            </div>
          </div>
          <ChannelAiAccess channelId={n.channel_session_id} phoneTesting={false} />
        </Card>
      ))}

      <Card className="flex flex-col gap-4 p-4">
        <div>
          <h3 className="text-sm font-semibold">
            {t("Conectar número pela API")} {data?.label ? `(${data.label})` : ""}
          </h3>
          <p className="text-xs text-muted-foreground">
            {t("O número já deve estar pareado no painel do fornecedor. Aqui não há QR Code: o CRM só se liga à sessão pela chave.")}
          </p>
        </div>

        <div className="flex flex-col gap-1.5">
          <Label htmlFor="numero-api-sessao">{t("ID da sessão")}</Label>
          <Input id="numero-api-sessao" value={sessao} onChange={(e) => setSessao(e.target.value)} autoComplete="off" />
        </div>
        <div className="flex flex-col gap-1.5">
          <Label htmlFor="numero-api-chave">{t("Chave da API (secreta)")}</Label>
          <Input id="numero-api-chave" type="password" value={chave} onChange={(e) => setChave(e.target.value)} autoComplete="off" />
        </div>
        <div className="flex flex-col gap-1.5">
          <Label htmlFor="numero-api-segredo">{t("Segredo de assinatura dos webhooks (whsec_…)")}</Label>
          <Input id="numero-api-segredo" type="password" value={segredo} onChange={(e) => setSegredo(e.target.value)} autoComplete="off" />
          <p className="text-xs text-muted-foreground">
            {t("Ative a assinatura dos webhooks (HMAC) no painel do fornecedor e cole o segredo aqui. Chave e segredo ficam cifrados e não são mostrados de novo.")}
          </p>
        </div>

        <div className="flex flex-col gap-1.5">
          <Label htmlFor="numero-api-oferta">{t("Oferta (funil de entrada)")}</Label>
          <select
            id="numero-api-oferta"
            className="w-full rounded-md border border-border bg-transparent px-2 py-1.5 text-sm"
            value={oferta ?? ""}
            onChange={(e) => setOferta(e.target.value || null)}
          >
            <option value="">{t("Sem oferta (usa o funil padrão)")}</option>
            {(Array.isArray(funis) ? funis : []).map((f) => (
              <option key={f.id} value={f.id}>
                {f.name}
              </option>
            ))}
          </select>
          <p className="text-xs text-muted-foreground">
            {t("As conversas que chegarem por este número caem nesta oferta, e só quem trabalha nela as vê.")}
          </p>
        </div>

        <label className="flex items-start gap-2 text-sm">
          <input type="checkbox" className="mt-1" checked={assumir} onChange={(e) => setAssumir(e.target.checked)} />
          <span>
            {t("Entendo que, ao conectar, este número passa a entregar as mensagens para este CRM e deixa de entregar para outro sistema que as recebia (por exemplo, o CRM antigo).")}
          </span>
        </label>

        <div>
          <Button onClick={conectar} disabled={ocupado !== null || !podeConectar}>
            {ocupado === "conectar" ? t("Verificando…") : t("Conectar")}
          </Button>
        </div>
      </Card>
    </div>
  );
}
