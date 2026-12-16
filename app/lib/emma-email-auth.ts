import type { SupabaseClient } from "@supabase/supabase-js";

type EmailAuth = Pick<SupabaseClient["auth"], "signUp" | "signInWithPassword">;

export async function submitEmmaEmail(
  auth: EmailAuth,
  { email, password }: { email: string; password: string },
  registration?: { name: string; redirectTo: string },
): Promise<"confirm" | "signed-in"> {
  const credentials = { email: email.trim(), password };
  if (!registration) {
    const { error } = await auth.signInWithPassword(credentials);
    if (error) throw error;
    return "signed-in";
  }

  const name = registration.name.trim();
  if (!name) throw new Error("Cal indicar el nom.");
  const { data, error } = await auth.signUp({ ...credentials, options: {
    data: { name }, emailRedirectTo: registration.redirectTo,
  } });
  if (error) throw error;
  return data.session ? "signed-in" : "confirm";
}
