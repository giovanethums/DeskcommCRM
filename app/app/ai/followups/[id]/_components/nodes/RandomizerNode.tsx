"use client";

import type { NodeProps } from "@xyflow/react";

import type { RFNode } from "@/lib/followup/graph-mappers";
import { useT } from "@/hooks/i18n/useT";
import { NODE_VISUALS, describeNodeConfig } from "./nodeVisuals";
import { NodeCard } from "./NodeCard";

/** O randomizador no canvas: uma saída por caminho, desenhada pelo `nodeBranches`. */
export function RandomizerNode({ id, data, selected }: NodeProps<RFNode>) {
  const t = useT();
  return (
    <NodeCard
      id={id}
      visual={NODE_VISUALS.randomizer}
      label={data.label}
      subtitle={describeNodeConfig("randomizer", data.config, t)}
      selected={selected}
      errors={data.errors}
    />
  );
}
