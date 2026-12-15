type Settings = {
  origin: string; supabaseUrl: string; publishableKey: string; recipient: string; sender: string; mailKey: string;
};
type VerifiedUser = { id?: string; email?: string; email_confirmed_at?: string; is_anonymous?: boolean };
type Message = { subject: string; message: string };
const maxBodyBytes = 24 * 1024;
const supportWindowMs = 5 * 60 * 1000;

async function readMessage(request: Request): Promise<Message | null> {
  if (!request.headers.get("content-type")?.toLowerCase().startsWith("application/json") || !request.body) return null;
  const reader = request.body.getReader();
  const decoder = new TextDecoder("utf-8", { fatal: true });
  let bytes = 0;
  let json = "";
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      bytes += value.byteLength;
      if (bytes > maxBodyBytes) { await reader.cancel(); return null; }
      json += decoder.decode(value, { stream: true });
    }
    const data = JSON.parse(json + decoder.decode());
    if (!data || typeof data.subject !== "string" || typeof data.message !== "string") return null;
    const subject = data.subject.trim();
    const message = data.message.trim();
    if (subject.length < 3 || subject.length > 120 || /[\u0000-\u001f\u007f]/.test(subject) || message.length < 10 || message.length > 4000) return null;
    return { subject, message };
  } catch {
    return null;
  } finally { reader.releaseLock(); }
}

export function createEmmaSupportHandler(settings: Settings, send: typeof fetch = fetch, now = Date.now) {
  return async (request: Request): Promise<Response> => {
    const allowed = Boolean(settings.origin && request.headers.get("origin") === settings.origin);
    const headers: Record<string, string> = { "cache-control": "no-store", vary: "Origin" };
    if (allowed) {
      headers["access-control-allow-origin"] = settings.origin;
      headers["access-control-allow-headers"] = "authorization, x-client-info, apikey, content-type";
      headers["access-control-allow-methods"] = "POST, OPTIONS";
    }
    const reply = (status: number) => Response.json({ ok: status === 200 }, { status, headers });
    if (!allowed) return reply(403);
    if (request.method === "OPTIONS") return new Response(null, { status: 204, headers });
    if (request.method !== "POST") return reply(405);
    if (!settings.supabaseUrl || !settings.publishableKey || !settings.sender || !settings.recipient || !settings.mailKey) return reply(503);
    const token = request.headers.get("authorization") || "";
    if (!/^Bearer \S+$/i.test(token)) return reply(401);
    const body = await readMessage(request);
    if (!body) return reply(400);

    try {
      const profile = await send(`${settings.supabaseUrl.replace(/\/$/, "")}/auth/v1/user`, {
        headers: { authorization: token, apikey: settings.publishableKey },
        signal: AbortSignal.timeout(8000),
      });
      if (!profile.ok) return reply(profile.status === 401 || profile.status === 403 ? 401 : 502);
      const user = await profile.json() as VerifiedUser;
      if (user.is_anonymous || !user.email_confirmed_at || !user.email || typeof user.email !== "string"
        || !user.id || !/^[a-f0-9-]{36}$/i.test(user.id) || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(user.email)) return reply(401);
      // Repeated clicks deduplicate and different messages from the same
      // account cannot be sent within the same five-minute window.
      const delivery = await send("https://api.resend.com/emails", {
        method: "POST",
        headers: {
          authorization: `Bearer ${settings.mailKey}`, "content-type": "application/json",
          "idempotency-key": `emma-support/${user.id}/${Math.floor(now() / supportWindowMs)}`,
        },
        signal: AbortSignal.timeout(8000),
        body: JSON.stringify({
          from: settings.sender, to: [settings.recipient], reply_to: user.email,
          subject: `[Emma] ${body.subject}`, text: `Missatge rebut des d’Emma.\n\n${body.message}`,
        }),
      });
      if (!delivery.ok) return reply(delivery.status === 409 || delivery.status === 429 ? 429 : 502);
      return reply(200);
    } catch { return reply(502); }
  };
}

declare const Deno: {
  env: { get(name: string): string | undefined };
  serve(handler: (request: Request) => Promise<Response>): void;
};

if (typeof Deno !== "undefined") {
  const env = (key: string) => Deno.env.get(key) || "";
  const keys = env("SUPABASE_PUBLISHABLE_KEYS");
  let publishableKey = env("SUPABASE_ANON_KEY");
  if (keys) {
    try { publishableKey = JSON.parse(keys).default || publishableKey; } catch { /* Fail closed if there is no fallback. */ }
  }
  Deno.serve(createEmmaSupportHandler({
    origin: env("EMMA_SUPPORT_ORIGIN"), recipient: env("EMMA_SUPPORT_TO"), sender: env("EMMA_SUPPORT_FROM"),
    mailKey: env("RESEND_API_KEY"), supabaseUrl: env("SUPABASE_URL"), publishableKey,
  }));
}
