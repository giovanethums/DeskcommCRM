"use client";

import type { NodeProps } from "@xyflow/react";

import type { RFNode } from "@/lib/followup/graph-mappers";
import { useT } from "@/hooks/i18n/useT";
import { NODE_VISUALS, describeNodeConfig } from "./nodeVisuals";
import { NodeCard } from "./NodeCard";

/** O bloco Operações de campos no canvas. */
export function FieldOpsNode({ id, data, selected }: NodeProps<RFNode>) {
  const t = useT();
  return (
    <NodeCard
      id={id}
      visual={NODE_VISUALS.field_ops}
      label={data.label}
      subtitle={describeNodeConfig("field_ops", data.config, t)}
      selected={selected}
      errors={data.errors}
    />
  );
}
