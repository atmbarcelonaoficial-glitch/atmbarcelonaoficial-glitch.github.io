import assert from "node:assert/strict";
import test from "node:test";
import { submitEmmaEmail } from "../app/lib/emma-email-auth.ts";

const credentials = { email: "  prova@example.test  ", password: "frase de prova" };

test("registers the email and password with Supabase and waits for confirmation", async () => {
  const redirectTo = "https://emma.example.test/";
  const auth = { signUp: async (params) => {
    assert.deepEqual(params, { email: "prova@example.test", password: credentials.password,
      options: { data: { name: "Nom de prova" }, emailRedirectTo: redirectTo } });
    return { data: { session: null }, error: null };
  } };
  assert.equal(await submitEmmaEmail(auth, credentials, { name: " Nom de prova ", redirectTo }), "confirm");
});

test("uses the password flow when an email account already exists", async () => {
  const auth = { signInWithPassword: async (params) => {
    assert.deepEqual(params, { email: "prova@example.test", password: credentials.password });
    return { error: null };
  } };
  assert.equal(await submitEmmaEmail(auth, credentials), "signed-in");
});

test("does not report successful signup or sign-in when Supabase returns an error", async () => {
  const error = new Error("Unavailable");
  const fail = async () => ({ error });
  await assert.rejects(submitEmmaEmail({ signInWithPassword: fail }, credentials), error);
  await assert.rejects(submitEmmaEmail({ signUp: fail }, credentials, {
    name: "Nom de prova", redirectTo: "https://emma.example.test/",
  }), error);
});
