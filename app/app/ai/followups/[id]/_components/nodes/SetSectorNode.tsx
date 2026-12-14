"use client";

import type { NodeProps } from "@xyflow/react";

import type { RFNode } from "@/lib/followup/graph-mappers";
import { useT } from "@/hooks/i18n/useT";
import { NODE_VISUALS, describeNodeConfig } from "./nodeVisuals";
import { NodeCard } from "./NodeCard";

/** O bloco Departamento no canvas. */
export function SetSectorNode({ id, data, selected }: NodeProps<RFNode>) {
  const t = useT();
  return (
    <NodeCard
      id={id}
      visual={NODE_VISUALS.set_sector}
      label={data.label}
      subtitle={describeNodeConfig("set_sector", data.config, t)}
      selected={selected}
      errors={data.errors}
    />
  );
}
