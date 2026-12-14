"use client";

import type { NodeProps } from "@xyflow/react";

import type { RFNode } from "@/lib/followup/graph-mappers";
import { useT } from "@/hooks/i18n/useT";
import { NODE_VISUALS, describeNodeConfig } from "./nodeVisuals";
import { NodeCard } from "./NodeCard";

/** O bloco API no canvas: saídas Sucesso e Erro, desenhadas pelo `nodeBranches`. */
export function HttpRequestNode({ id, data, selected }: NodeProps<RFNode>) {
  const t = useT();
  return (
    <NodeCard
      id={id}
      visual={NODE_VISUALS.http_request}
      label={data.label}
      subtitle={describeNodeConfig("http_request", data.config, t)}
      selected={selected}
      errors={data.errors}
    />
  );
}
