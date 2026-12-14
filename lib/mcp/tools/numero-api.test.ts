import { beforeEach, describe, expect, it, vi } from "vitest";

const conectar = vi.fn();
const base = vi.fn<() => string | null>(() => "https://crm.exemplo");
vi.mock("@/lib/channels/numero-api/connect", () => ({ conectarNumeroApi: (...a: unknown[]) => conectar(...a) }));
vi.mock("@/lib/webhooks/url-publica", () => ({ basePublicaConfiguradaDaInstalacao: () => base() }));
vi.mock("@/lib/audit", () => ({ audit: vi.fn() }));

import { crmConnectApiNumber } from "./numero-api";

const ctx = {
  organizationId: "org-1",
  role: "admin",
  actor: { type: "ai_agent", id: "tok-1" },
  apiTokenId: "tok-1",
  requestId: "req-1",
  supabase: {},
} as never;

const input = {
  session_id: "sess-1",
  api_key: "chave-secreta-123",
  signing_secret: "whsec_1234567890abcdef",
  assumir_entrega: true as const,
  pipeline_id: "11111111-1111-4111-8111-111111111111",
};

describe("crm_connect_api_number", () => {
  beforeEach(() => {
    conectar.mockReset();
    base.mockReturnValue("https://crm.exemplo");
  });

  it("só administrador, escrita, e a chave e o segredo saem da auditoria", () => {
    expect(crmConnectApiNumber).toMatchObject({ requiresRole: "admin", requiresScope: "mcp:write", category: "write" });
    const limpo = crmConnectApiNumber.redigirParaAuditoria!({ ...input });
    expect(limpo).not.toHaveProperty("api_key");
    expect(limpo).not.toHaveProperty("signing_secret");
    expect(limpo).toMatchObject({ session_id: "sess-1", pipeline_id: input.pipeline_id });
  });

  it("passa a oferta e não inventa pessoa quando quem chama é um token", async () => {
    conectar.mockResolvedValue({ ok: true, channelSessionId: "cs-1", webhookUrl: "x", phoneNumber: "5544" });
    const r = await crmConnectApiNumber.handler(input, ctx);
    expect(r).toMatchObject({ connected: true, channel_session_id: "cs-1", pipeline_id: input.pipeline_id });
    expect(conectar.mock.calls[0]![1]).toMatchObject({ pipelineId: input.pipeline_id, userId: null, webhookUrlBase: "https://crm.exemplo" });
    expect(JSON.stringify(r)).not.toContain("chave-secreta");
  });

  it("sem endereço público configurado: recusa sem chamar o fornecedor", async () => {
    base.mockReturnValue(null);
    await expect(crmConnectApiNumber.handler(input, ctx)).rejects.toMatchObject({ status: 422 });
    expect(conectar).not.toHaveBeenCalled();
  });

  it("sessão já ligada em outra conta vira 409", async () => {
    conectar.mockResolvedValue({ ok: false, reason: "Esta sessão já está conectada em outra conta.", status: 409 });
    await expect(crmConnectApiNumber.handler(input, ctx)).rejects.toMatchObject({ status: 409, code: "state_conflict" });
  });
});
