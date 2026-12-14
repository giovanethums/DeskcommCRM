import { describe, expect, it } from "vitest";

import type { OutboundEnvelope } from "../types";
import { dapiAdapter, dapiMessageId, dapiSendPlan } from "./dapi";

const base = { organizationId: "org", sessionRef: "s1", to: "5511999999999" } as const;
const env = (e: Partial<OutboundEnvelope>) => ({ ...base, kind: "text", ...e }) as OutboundEnvelope;
const midia = { url: "https://x/a.ogg", mime: "audio/ogg", caption: "oi", filename: "a.pdf" };

describe("dapiSendPlan", () => {
  it("texto vai para send/text e recusa corpo vazio", () => {
    expect(dapiSendPlan(env({ body: "olá" }))).toEqual({ path: "/api/v1/messages/send/text", body: { text: "olá" } });
    expect(dapiSendPlan(env({ body: "  " }))).toBeNull();
  });

  it("áudio sai como nota de voz", () => {
    expect(dapiSendPlan(env({ kind: "audio", media: midia }))?.body).toEqual({ audio: midia.url, ptt: true });
  });

  it("documento leva nome, mime e legenda", () => {
    expect(dapiSendPlan(env({ kind: "document", media: midia }))).toEqual({
      path: "/api/v1/messages/send/document",
      body: { document: midia.url, mimetype: "audio/ogg", fileName: "a.pdf", caption: "oi" },
    });
  });

  it("mídia sem anexo e tipo não suportado não viram envio", () => {
    expect(dapiSendPlan(env({ kind: "image" }))).toBeNull();
    expect(dapiSendPlan(env({ kind: "location" }))).toBeNull();
  });
});

describe("dapiMessageId", () => {
  it("lê o messageId no topo ou dentro de data", () => {
    expect(dapiMessageId({ messageId: "A1" })).toBe("A1");
    expect(dapiMessageId({ data: { messageId: "B2" } })).toBe("B2");
    expect(dapiMessageId({ success: true })).toBeNull();
    expect(dapiMessageId(null)).toBeNull();
  });
});

describe("dapiAdapter.resolveRecipient", () => {
  it("telefone vira só dígitos; grupo e vazio não têm endereço", () => {
    const r = { groupChatId: null, waIdentity: null };
    expect(dapiAdapter.resolveRecipient({ ...r, isGroup: false, phoneNumber: "+55 (11) 99999-9999" })).toBe("5511999999999");
    expect(dapiAdapter.resolveRecipient({ ...r, isGroup: true, phoneNumber: "5511" })).toBeNull();
    expect(dapiAdapter.resolveRecipient({ ...r, isGroup: false, phoneNumber: null })).toBeNull();
  });
});
