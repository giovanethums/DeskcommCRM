import { describe, expect, it } from "vitest";

import { configDoWebhook, EVENTOS_DO_CRM } from "./connect";

describe("configDoWebhook", () => {
  it("aponta só os eventos que o CRM lê, um endereço por evento", () => {
    const c = configDoWebhook("https://crm.exemplo/api/v1/webhooks/channel/tok");
    expect(c).toMatchObject({ enabled: true, type: "per_event" });
    const eventos = c.events as Record<string, { enabled: boolean; webhookUrl: string }>;
    expect(Object.keys(eventos).sort()).toEqual([...EVENTOS_DO_CRM].sort());
    for (const e of Object.values(eventos)) expect(e).toEqual({ enabled: true, webhookUrl: "https://crm.exemplo/api/v1/webhooks/channel/tok" });
  });
});

// ── conectarNumeroApi: a oferta escolhida (fork do Giovane) ────────────────────
import { vi } from "vitest";

vi.mock("../dapi/credentials", () => ({ dapiRequest: vi.fn(async () => ({ profile: { phone: "5544999990000" } })) }));
vi.mock("@/lib/webhooks/secrets", () => ({ encryptWebhookSecret: vi.fn(async () => "\\x00") }));
vi.mock("@/lib/ai/elegibilidade/pre-go-live", () => ({ metadataInicialDoCanal: () => ({}) }));

import { dapiRequest } from "../dapi/credentials";
import { conectarNumeroApi } from "./connect";

/** Banco falso: responde por tabela e guarda o que foi inserido. */
function bancoFalso(opcoes: { funilExiste: boolean }) {
  const inseridos: Record<string, unknown>[] = [];
  const cadeia = (tabela: string) => {
    const filtros: Record<string, unknown> = {};
    const c: Record<string, unknown> = {};
    for (const m of ["select", "is", "order", "limit"]) c[m] = () => c;
    c.eq = (col: string, v: unknown) => ((filtros[col] = v), c);
    c.maybeSingle = async () =>
      tabela === "crm_pipelines" ? { data: opcoes.funilExiste ? { id: filtros.id } : null, error: null } : { data: { id: "novo-canal" }, error: null };
    c.insert = (linha: Record<string, unknown>) => (inseridos.push(linha), c);
    c.then = (ok: (r: unknown) => unknown) => ok({ data: [], error: null });
    return c;
  };
  return { admin: { from: (t: string) => cadeia(t) } as never, inseridos };
}

const BASE = {
  organizationId: "org-1",
  sessionId: "sess-1",
  apiKey: "chave-secreta-123",
  segredoDeAssinatura: "whsec_1234567890abcdef",
  assumirEntrega: true,
  webhookUrlBase: "https://crm.exemplo",
  userId: null,
  requestId: "req-1",
};

describe("conectarNumeroApi — oferta", () => {
  it("grava a oferta escolhida como funil de entrada do número", async () => {
    const { admin, inseridos } = bancoFalso({ funilExiste: true });
    const r = await conectarNumeroApi(admin, { ...BASE, pipelineId: "funil-a" });
    expect(r).toMatchObject({ ok: true, channelSessionId: "novo-canal" });
    expect(inseridos[0]).toMatchObject({ entry_pipeline_id: "funil-a", entry_stage_id: null });
    // O aviso para a Dashfull: o evento do número conectado, com a oferta no payload.
    expect(inseridos[1]).toMatchObject({
      event_type: "channel.connected",
      entity_kind: "channel_session",
      entity_id: "novo-canal",
      payload: { pipeline_id: "funil-a", session_id: "sess-1", reconectado: false },
    });
  });

  it("oferta de outra organização ou arquivada: recusa ANTES de mexer na entrega do fornecedor", async () => {
    vi.mocked(dapiRequest).mockClear();
    const { admin, inseridos } = bancoFalso({ funilExiste: false });
    const r = await conectarNumeroApi(admin, { ...BASE, pipelineId: "funil-alheio" });
    expect(r).toMatchObject({ ok: false, status: 422 });
    expect(vi.mocked(dapiRequest).mock.calls.filter((c) => c[1] === "POST")).toEqual([]);
    expect(inseridos).toHaveLength(0);
  });

  it("sem oferta: não escreve funil de entrada (não apaga o que o número já tinha)", async () => {
    const { admin, inseridos } = bancoFalso({ funilExiste: true });
    await conectarNumeroApi(admin, BASE);
    expect(inseridos[0]).not.toHaveProperty("entry_pipeline_id");
  });
});
