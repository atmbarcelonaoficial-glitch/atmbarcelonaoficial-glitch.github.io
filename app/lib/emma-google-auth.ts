import type { SupabaseClient } from "@supabase/supabase-js";

const hex = (bytes: Uint8Array) => Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join("");

export async function makeGoogleNonce(cryptoImpl: Crypto = globalThis.crypto) {
  const raw = hex(cryptoImpl.getRandomValues(new Uint8Array(32)));
  const hash = await cryptoImpl.subtle.digest("SHA-256", new TextEncoder().encode(raw));
  return { raw, hashed: hex(new Uint8Array(hash)) };
}

export async function signInWithGoogleCredential(
  auth: Pick<SupabaseClient["auth"], "signInWithIdToken">,
  token: string,
  nonce: string,
) {
  if (!token || !/^[0-9a-f]{64}$/.test(nonce)) throw new Error("Falta la credencial de Google o el codi de verificació.");
  const { data, error } = await auth.signInWithIdToken({ provider: "google", token, nonce });
  if (error || !data.session) throw error ?? new Error("Google no ha retornat cap sessió d’Emma.");
}
