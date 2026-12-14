import { randomUUID } from "node:crypto";
import type { NextRequest, NextResponse } from "next/server";
import { z } from "zod";

import { fail, ok } from "@/lib/api/wrappers";
import { audit } from "@/lib/audit";
import { requireRole } from "@/lib/auth/require-role";
import { conectarNumeroApi, listarNumerosApi, ROTULO_DO_CANAL } from "@/lib/channels/numero-api/connect";
import { requireSupportWrite } from "@/lib/impersonate/support";
import { createAdminClient } from "@/lib/supabase/admin";
import { basePublicaDaInstalacao } from "@/lib/webhooks/url-publica";

/**
 * GET  /api/v1/channels/numero-api — números conectados pela API do fornecedor.
 * POST /api/v1/channels/numero-api — confere a sessão, aponta a entrega para o CRM e grava.
 *
 * O número é pareado no painel do fornecedor; aqui não há QR Code. Quem é o
 * fornecedor, as colunas e a configuração do webhook moram em `lib/channels/numero-api/`
 * (`lint:channels`). Nenhuma resposta devolve a chave nem o segredo.
 */
export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const conectarSchema = z.object({
  session_id: z.string().trim().min(1).max(200),
  api_key: z.string().trim().min(10).max(500),
  signing_secret: z.string().trim().min(16).max(500),
  assumir_entrega: z.literal(true),
  /** A oferta (funil de entrada) do número. Ausente ou nulo = sem oferta escolhida. */
  pipeline_id: z.uuid().nullish(),
});

export async function GET(): Promise<NextResponse> {
  const requestId = randomUUID();
  const authz = await requireRole("admin", { requestId, resource: "channels_numero_api" });
  if (!authz.ok) return authz.response;
  try {
    const numeros = await listarNumerosApi(createAdminClient(), authz.org.orgId);
    return ok(
      {
        label: ROTULO_DO_CANAL,
        numbers: numeros.map((n) => ({
          channel_session_id: n.id,
          session_id: n.sessionId,
          display_name: n.displayName,
          phone_number: n.phoneNumber,
          status: n.status,
        })),
      },
      { requestId },
    );
  } catch (err) {
    return fail("internal_error", err instanceof Error ? err.message : "lookup_failed", 500, { requestId });
  }
}

export async function POST(req: NextRequest): Promise<NextResponse> {
  const supportDenied = await requireSupportWrite();
  if (supportDenied) return supportDenied;

  const requestId = randomUUID();
  // Conectar um número expõe a conta da empresa: decisão de dono.
  const authz = await requireRole("admin", { requestId, resource: "channels_numero_api" });
  if (!authz.ok) return authz.response;

  const parsed = conectarSchema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) {
    return fail("invalid_request", "Informe o ID da sessão, a chave, o segredo de assinatura e confirme a troca de entrega.", 422, { requestId });
  }

  const orgId = authz.org.orgId;
  const resultado = await conectarNumeroApi(createAdminClient(), {
    organizationId: orgId,
    sessionId: parsed.data.session_id,
    apiKey: parsed.data.api_key,
    segredoDeAssinatura: parsed.data.signing_secret,
    assumirEntrega: parsed.data.assumir_entrega,
    webhookUrlBase: basePublicaDaInstalacao(req),
    userId: authz.user.id,
    requestId,
    pipelineId: parsed.data.pipeline_id ?? null,
  });
  if (!resultado.ok) return fail("invalid_request", resultado.reason, resultado.status, { requestId });

  void audit({
    action: "channel.connected",
    actorUserId: authz.user.id,
    organizationId: orgId,
    resourceType: "channel_session",
    resourceId: resultado.channelSessionId,
    requestId,
    // NUNCA a chave nem o segredo.
    metadata: { canal: "numero_api", session_id: parsed.data.session_id, entry_pipeline_id: parsed.data.pipeline_id ?? null },
  });

  return ok({ connected: true, channel_session_id: resultado.channelSessionId, phone_number: resultado.phoneNumber }, { requestId });
}
