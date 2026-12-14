/**
 * GET/PUT /api/v1/pipelines/[id]/membros — quem trabalha nesta oferta (funil).
 *
 * Lista vazia = oferta aberta a toda a equipe (comportamento de antes). Com
 * nomes, o atendente fora da lista não vê os negócios, as conversas dos números
 * desta oferta nem o funil (migration 9719, `fn_pode_ver_funil`). Gerente e
 * admin veem tudo sempre.
 *
 * Escrita: admin (decide quem vê o quê). O PUT é total: o corpo é a lista inteira.
 * `organization_id` vem da sessão, nunca do corpo; a escrita é pelo service role
 * porque `pipeline_members` não dá escrita a `authenticated`.
 */
import { randomUUID } from "node:crypto";
import { type NextRequest } from "next/server";
import { z } from "zod";

import { fail, ok } from "@/lib/api/wrappers";
import { audit } from "@/lib/audit";
import { requireRole } from "@/lib/auth/require-role";
import { requireSupportWrite } from "@/lib/impersonate/support";
import { createAdminClient } from "@/lib/supabase/admin";

export const dynamic = "force-dynamic";

interface RouteCtx {
  params: Promise<{ id: string }>;
}

const corpo = z.object({ user_ids: z.array(z.string().uuid()).max(200) });

export async function GET(_req: NextRequest, ctx: RouteCtx) {
  const requestId = randomUUID();
  const authz = await requireRole("manager", { requestId, resource: "pipeline_members" });
  if (!authz.ok) return authz.response;
  const { id } = await ctx.params;
  const { data, error } = await createAdminClient()
    .from("pipeline_members")
    .select("user_id")
    .eq("organization_id", authz.org.orgId)
    .eq("pipeline_id", id);
  if (error) return fail("internal_error", error.message, 500, { requestId });
  return ok({ user_ids: (data ?? []).map((r: { user_id: string }) => r.user_id) }, { requestId });
}

export async function PUT(req: NextRequest, ctx: RouteCtx) {
  const supportDenied = await requireSupportWrite();
  if (supportDenied) return supportDenied;
  const requestId = randomUUID();
  const authz = await requireRole("admin", { requestId, resource: "pipeline_members" });
  if (!authz.ok) return authz.response;
  const { id } = await ctx.params;
  const parsed = corpo.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return fail("invalid_request", "Lista de pessoas inválida.", 422, { requestId });

  const orgId = authz.org.orgId;
  const admin = createAdminClient();
  const { data: funil, error: funilErr } = await admin
    .from("crm_pipelines")
    .select("id")
    .eq("organization_id", orgId)
    .eq("id", id)
    .maybeSingle();
  if (funilErr) return fail("internal_error", funilErr.message, 500, { requestId });
  if (!funil) return fail("not_found", "Funil não encontrado.", 404, { requestId });

  const ids = [...new Set(parsed.data.user_ids)];
  if (ids.length > 0) {
    // Só membros desta organização: id de fora é recusado nomeando quem ficou de fora.
    const { data: membros, error: memErr } = await admin
      .from("user_organizations")
      .select("user_id")
      .eq("organization_id", orgId)
      .in("user_id", ids);
    if (memErr) return fail("internal_error", memErr.message, 500, { requestId });
    const daOrg = new Set((membros ?? []).map((m: { user_id: string }) => m.user_id));
    const fora = ids.filter((u) => !daOrg.has(u));
    if (fora.length > 0) return fail("invalid_request", `Pessoas fora da equipe: ${fora.join(", ")}`, 422, { requestId });
  }

  const { error: delErr } = await admin.from("pipeline_members").delete().eq("organization_id", orgId).eq("pipeline_id", id);
  if (delErr) return fail("internal_error", delErr.message, 500, { requestId });
  if (ids.length > 0) {
    const { error: insErr } = await admin
      .from("pipeline_members")
      .insert(ids.map((user_id) => ({ organization_id: orgId, pipeline_id: id, user_id })));
    if (insErr) return fail("internal_error", insErr.message, 500, { requestId });
  }

  void audit({
    action: "pipeline.members_updated",
    actorUserId: authz.user.id,
    organizationId: orgId,
    resourceType: "pipeline",
    resourceId: id,
    requestId,
    metadata: { membros: ids.length },
  });
  return ok({ user_ids: ids }, { requestId });
}
