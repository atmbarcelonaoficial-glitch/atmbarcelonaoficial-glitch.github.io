import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import test from "node:test";
import { makeGoogleNonce, signInWithGoogleCredential } from "../app/lib/emma-google-auth.ts";

test("Google and Supabase receive different forms of the same fresh nonce", async () => {
  const first = await makeGoogleNonce();
  const second = await makeGoogleNonce();
  assert.match(first.raw, /^[0-9a-f]{64}$/);
  assert.notEqual(first.raw, second.raw);
  assert.equal(first.hashed, createHash("sha256").update(first.raw).digest("hex"));
  assert.notEqual(first.raw, first.hashed);
});

test("exchanges the Google credential only with Supabase and waits for a session", async () => {
  const { raw } = await makeGoogleNonce();
  const auth = { signInWithIdToken: async (params) => {
    assert.deepEqual(params, { provider: "google", token: "credential-stub", nonce: raw });
    return { data: { session: {} }, error: null };
  } };
  await signInWithGoogleCredential(auth, "credential-stub", raw);
  await assert.rejects(signInWithGoogleCredential(auth, "", raw), /Falta la credencial/);
  await assert.rejects(signInWithGoogleCredential(auth, "credential-stub", ""), /Falta la credencial/);
  await assert.rejects(signInWithGoogleCredential({ signInWithIdToken: async () => ({
    data: { session: null }, error: null,
  }) }, "credential-stub", raw), /cap sessió/);
});
