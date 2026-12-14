import { createHmac } from "node:crypto";

import { describe, expect, it } from "vitest";

import { parseDapiWebhook, verifyDapiSignature } from "./webhook";

const recebida = (data: Record<string, unknown>, event = "messages.received") => ({
  event,
  sessionId: "s1",
  timestamp: "2026-12-14T15:00:00.000Z",
  data: {
    id: "AC98",
    type: "text",
    message: "quero o kit",
    timestamp: 1769295155000,
    fromMe: false,
    is_group: false,
    from: { jid: "5511999999999@s.whatsapp.net", lid: "123@lid", name: "João" },
    from_name: "João",
    to: { jid: "558005915338@s.whatsapp.net", name: "Empresa" },
    ...data,
  },
});

describe("verifyDapiSignature", () => {
  const corpo = '{"event":"messages.received"}';
  const assinatura = createHmac("sha256", "whsec_abc").update(corpo).digest("hex");
  it("confere o HMAC hex do corpo cru e recusa o resto", () => {
    expect(verifyDapiSignature(corpo, assinatura, "whsec_abc")).toBe(true);
    expect(verifyDapiSignature(corpo, assinatura.toUpperCase(), "whsec_abc")).toBe(true);
    expect(verifyDapiSignature(corpo + " ", assinatura, "whsec_abc")).toBe(false);
    expect(verifyDapiSignature(corpo, assinatura, "whsec_outro")).toBe(false);
    expect(verifyDapiSignature(corpo, null, "whsec_abc")).toBe(false);
  });
});

describe("parseDapiWebhook", () => {
  it("mensagem recebida vira inbound_message com telefone e nome", () => {
    const [e] = parseDapiWebhook(recebida({}));
    expect(e).toMatchObject({ kind: "inbound_message", phoneNumberId: "s1", externalId: "AC98", from: "5511999999999", profileName: "João", type: "text", text: "quero o kit", media: null });
  });

  it("nota de voz leva o link da D-API como mídia", () => {
    const [e] = parseDapiWebhook(recebida({ type: "audio", message: "", media_url: "https://media.d-api.cloud/v1/t.ogg", media_data: { mimetype: "audio/ogg", is_ptt: true } }));
    expect(e).toMatchObject({ type: "audio", media: { id: "https://media.d-api.cloud/v1/t.ogg", mime: "audio/ogg", voice: true } });
  });

  it("anúncio de origem vira referral que a atribuição lê", () => {
    const [e] = parseDapiWebhook(recebida({ context_info: { external_ad_reply: { sourceId: "120", sourceUrl: "https://fb.me/x", ctwaClid: "clid1", title: "Kit" } } }));
    expect(e).toMatchObject({ referral: { source_type: "ad", sourceId: "120", ctwaClid: "clid1", headline: "Kit" } });
  });

  it("tipo fora do vocabulário entra como texto com o tipo cru", () => {
    const [e] = parseDapiWebhook(recebida({ type: "list_response", message: "Opção 2" }));
    expect(e).toMatchObject({ type: "text", rawType: "list_response", text: "Opção 2" });
  });

  it("fromMe vira eco para o cliente", () => {
    const [e] = parseDapiWebhook(recebida({ fromMe: true, to: { jid: "5511888888888@s.whatsapp.net" } }, "messages.sent"));
    expect(e).toMatchObject({ kind: "outbound_echo", to: "5511888888888" });
  });

  it("entregue e lida viram status; lida não é rebaixada pela entrada", () => {
    const st = (event: string) => parseDapiWebhook({ event, sessionId: "s1", data: { message_id: "M1", remote_jid: "5511999999999@s.whatsapp.net", timestamp: 1 } })[0];
    expect(st("message.delivered")).toMatchObject({ kind: "message_status", externalId: "M1", status: "delivered" });
    expect(st("message.read")).toMatchObject({ status: "read" });
  });

  it("grupo, edição, @lid sem telefone e eventos que o CRM não usa ficam de fora", () => {
    expect(parseDapiWebhook(recebida({ is_group: true }))).toEqual([]);
    expect(parseDapiWebhook(recebida({ type: "edited_message" }))).toEqual([]);
    expect(parseDapiWebhook(recebida({ from: { jid: "123@lid" } }))).toEqual([]);
    expect(parseDapiWebhook({ event: "presence", sessionId: "s1", data: {} })).toEqual([]);
    expect(parseDapiWebhook("lixo")).toEqual([]);
  });
});
