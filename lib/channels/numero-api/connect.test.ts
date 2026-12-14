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
