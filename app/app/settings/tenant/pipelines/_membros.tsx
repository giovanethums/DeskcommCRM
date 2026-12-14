"use client";
import { useEffect, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { useTeamMembers } from "@/hooks/team/useTeamMembers";
import { useT } from "@/hooks/i18n/useT";
import { apiClient } from "@/lib/api/client";

/**
 * Quem trabalha nesta oferta (migration 9719). Ninguém marcado = toda a equipe
 * vê. Gerentes e admins veem todas as ofertas sempre, por isso nem aparecem.
 */
export function MembrosDaOferta({ pipelineId, podeEditar }: { pipelineId: string; podeEditar: boolean }) {
  const t = useT();
  // Montado só ao abrir: a lista da equipe e a do acesso não são lidas para cada funil da página.
  const [aberto, setAberto] = useState(false);
  if (!aberto) {
    return (
      <section className="space-y-2">
        <h3 className="text-sm font-semibold">{t("Quem trabalha nesta oferta")}</h3>
        <Button size="sm" variant="outline" onClick={() => setAberto(true)}>
          {t("Ver e definir o acesso")}
        </Button>
      </section>
    );
  }
  return <MembrosDaOfertaAberto pipelineId={pipelineId} podeEditar={podeEditar} />;
}

function MembrosDaOfertaAberto({ pipelineId, podeEditar }: { pipelineId: string; podeEditar: boolean }) {
  const t = useT();
  const qc = useQueryClient();
  const chave = ["pipeline-membros", pipelineId];
  const { data } = useQuery({
    queryKey: chave,
    queryFn: async () => (await apiClient.get<{ data: { user_ids: string[] } }>(`/api/v1/pipelines/${pipelineId}/membros`)).data,
  });
  const { data: equipe } = useTeamMembers();
  const atendentes = (Array.isArray(equipe?.data) ? equipe.data : []).filter((m) => !m.revoked_at && m.role !== "admin" && m.role !== "manager");
  const [marcados, setMarcados] = useState<string[]>([]);
  const [salvando, setSalvando] = useState(false);
  useEffect(() => setMarcados(data?.user_ids ?? []), [data]);

  const salvar = async () => {
    setSalvando(true);
    try {
      await apiClient.put(`/api/v1/pipelines/${pipelineId}/membros`, { user_ids: marcados });
      toast.success(t("Acesso à oferta salvo."));
      await qc.invalidateQueries({ queryKey: chave });
    } catch (e) {
      toast.error(e instanceof Error ? t(e.message) : t("Não foi possível salvar."));
    } finally {
      setSalvando(false);
    }
  };

  return (
    <section className="space-y-3" data-testid={`membros-da-oferta-${pipelineId}`}>
      <div>
        <h3 className="text-sm font-semibold">{t("Quem trabalha nesta oferta")}</h3>
        <p className="text-xs text-text-muted">
          {t("Ninguém marcado: toda a equipe vê esta oferta. Com pessoas marcadas, só elas veem os negócios, as conversas dos números desta oferta e o próprio funil. Gerentes e admins veem todas.")}
        </p>
      </div>
      {atendentes.length === 0 ? (
        <p className="text-xs text-text-muted">{t("Nenhum atendente na equipe ainda.")}</p>
      ) : (
        <div className="grid gap-2 sm:grid-cols-2">
          {atendentes.map((m) => (
            <label key={m.user_id} className="flex items-center gap-2 text-sm">
              <input
                type="checkbox"
                disabled={!podeEditar}
                checked={marcados.includes(m.user_id)}
                onChange={(e) =>
                  setMarcados((atual) => (e.target.checked ? [...atual, m.user_id] : atual.filter((u) => u !== m.user_id)))
                }
              />
              {m.full_name ?? m.email ?? m.user_id}
            </label>
          ))}
        </div>
      )}
      {podeEditar && (
        <Button size="sm" variant="outline" onClick={salvar} disabled={salvando}>
          {salvando ? t("Salvando…") : t("Salvar acesso")}
        </Button>
      )}
    </section>
  );
}
