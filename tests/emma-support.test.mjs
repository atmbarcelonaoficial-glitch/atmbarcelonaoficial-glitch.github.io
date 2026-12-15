import assert from "node:assert/strict";
import test from "node:test";
import { createEmmaSupportHandler } from "../supabase/functions/emma-support/index.ts";

const settings = {
  origin: "https://emma.example.invalid", supabaseUrl: "https://auth.example.invalid",
  publishableKey: "publishable-test", recipient: "private-inbox@example.invalid",
  sender: "Emma <sender@example.invalid>", mailKey: "mail-key-test",
};
const id = "05427ad5-4eb6-429e-af0b-871d05f5616a";
const message = { subject: "Problema amb un PDF", message: "No apareix l’última parada quan exporto el PDF." };

function request(body = message, options = {}) {
  return new Request("https://auth.example.invalid/functions/v1/emma-support", {
    method: "POST",
    headers: { origin: settings.origin, authorization: "Bearer session-token", "content-type": "application/json", ...options },
    body: JSON.stringify(body),
  });
}

test("the support handler sends only to its private server-side recipient, using the verified account for replies", async () => {
  let mailRequest;
  const handler = createEmmaSupportHandler(settings, async (url, init) => {
    if (url === `${settings.supabaseUrl}/auth/v1/user`) {
      assert.equal(init.headers.authorization, "Bearer session-token");
      return Response.json({ id, email: "rider@example.invalid", email_confirmed_at: "2026-04-04T00:00:00Z" });
    }
    assert.equal(url, "https://api.resend.com/emails");
    mailRequest = { headers: init.headers, ...JSON.parse(init.body) };
    return Response.json({ id: "email-id" });
  }, () => 600_000);
  const response = await handler(request({ ...message, to: ["unknown@example.invalid"], reply_to: "someone-else@example.invalid" }));
  assert.deepEqual(await response.json(), { ok: true });
  assert.equal(response.headers.get("access-control-allow-origin"), settings.origin);
  assert.deepEqual(mailRequest.to, [settings.recipient]);
  assert.equal(mailRequest.reply_to, "rider@example.invalid");
  assert.equal(mailRequest.headers["idempotency-key"], `emma-support/${id}/2`);
  assert.match(mailRequest.text, /última parada/);
});

test("the support handler rejects foreign origins, invalid content and callers without verified email", async () => {
  let authCalls = 0;
  const handler = createEmmaSupportHandler(settings, async (url) => {
    authCalls++;
    assert.equal(url, `${settings.supabaseUrl}/auth/v1/user`);
    return Response.json({ id, email: "someone@example.invalid", is_anonymous: true });
  });
  assert.equal((await handler(request(message, { origin: "https://other.example.invalid" }))).status, 403);
  assert.equal((await handler(request(message, { authorization: "" }))).status, 401);
  assert.equal((await handler(request({ ...message, subject: "PDF\nControl" }))).status, 400);
  assert.equal((await handler(request({ ...message, message: "x".repeat(26_000) }))).status, 400);
  assert.equal(authCalls, 0);
  assert.equal((await handler(request())).status, 401);
  assert.equal(authCalls, 1);
});

test("mail provider errors never reveal secrets or the destination in the response", async () => {
  const handler = createEmmaSupportHandler(settings, async (url) =>
    url.startsWith(settings.supabaseUrl)
      ? Response.json({ id, email: "rider@example.invalid", email_confirmed_at: "2026-04-04T00:00:00Z" })
      : Response.json({ message: `Do not expose ${settings.recipient} or ${settings.mailKey}` }, { status: 409 }));
  const preflight = await handler(new Request(`${settings.supabaseUrl}/functions/v1/emma-support`, {
    method: "OPTIONS", headers: { origin: settings.origin },
  }));
  assert.equal(preflight.status, 204);
  assert.match(preflight.headers.get("access-control-allow-headers"), /authorization/);
  const response = await handler(request());
  assert.equal(response.status, 429);
  assert.deepEqual(await response.json(), { ok: false });
});
