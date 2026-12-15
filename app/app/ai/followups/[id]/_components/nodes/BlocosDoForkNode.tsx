"use client";

import type { NodeProps } from "@xyflow/react";

import type { RFNode } from "@/lib/followup/graph-mappers";
import { useT } from "@/hooks/i18n/useT";
import { NODE_VISUALS, describeNodeConfig } from "./nodeVisuals";
import { NodeCard } from "./NodeCard";

type TipoDoFork = "distribute" | "notify_team" | "sale_approved" | "pixel" | "flow_jump" | "menu" | "carousel" | "pix_button";

/** Card no canvas dos blocos do fork (Distribuidor, Notificar equipe, Venda aprovada, Pixel, Conexão de fluxo). */
function cardDoBloco(tipo: TipoDoFork) {
  return function BlocoDoForkNode({ id, data, selected }: NodeProps<RFNode>) {
    const t = useT();
    return (
      <NodeCard
        id={id}
        visual={NODE_VISUALS[tipo]}
        label={data.label}
        subtitle={describeNodeConfig(tipo, data.config, t)}
        selected={selected}
        errors={data.errors}
        // Conexão de fluxo termina este fluxo, como o Fim: sem saída.
        showSource={tipo !== "flow_jump"}
      />
    );
  };
}

export const DistributeNode = cardDoBloco("distribute");
export const NotifyTeamNode = cardDoBloco("notify_team");
export const SaleApprovedNode = cardDoBloco("sale_approved");
export const PixelNode = cardDoBloco("pixel");
export const FlowJumpNode = cardDoBloco("flow_jump");
export const MenuNode = cardDoBloco("menu");
export const CarouselNode = cardDoBloco("carousel");
export const PixButtonNode = cardDoBloco("pix_button");
