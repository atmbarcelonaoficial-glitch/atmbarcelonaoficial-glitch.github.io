type Settings = { origin: string; url: string; publishableKey: string; serverKey: string };
const uuid = /^[a-f0-9]{8}(-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i;

export function createEmmaRemovalHandler(settings: Settings, send: typeof fetch = fetch) {
  const url = settings.url.replace(/\/$/, "");
  return async (request: Request): Promise<Response> => {
    const allowed = settings.origin && request.headers.get("origin") === settings.origin;
    const headers: Record<string, string> = { "cache-control": "no-store", vary: "Origin" };
    if (allowed) {
      headers["access-control-allow-origin"] = settings.origin;
      headers["access-control-allow-headers"] = "authorization, x-client-info, apikey, content-type";
      headers["access-control-allow-methods"] = "POST, OPTIONS";
    }
    const reply = (status: number, code: string) => Response.json({ ok: status === 200, code }, { status, headers });
    if (!allowed) return reply(403, "origin");
    if (request.method === "OPTIONS") return new Response(null, { status: 204, headers });
    if (request.method !== "POST") return reply(405, "method");
    if (!url || !settings.publishableKey || !settings.serverKey) return reply(503, "unavailable");
    const token = request.headers.get("authorization") || "";
    if (!/^Bearer \S+$/i.test(token)) return reply(401, "reauthenticate");
    const length = Number(request.headers.get("content-length"));
    if (length > 512 || !request.body) return reply(400, "confirmation");

    try {
      const reader = request.body.getReader();
      const decoder = new TextDecoder();
      let payload = "";
      let size = 0;
      try {
        while (true) {
          const part = await reader.read();
          if (part.done) break;
          size += part.value.byteLength;
          if (size > 512) { await reader.cancel(); return reply(400, "confirmation"); }
          payload += decoder.decode(part.value, { stream: true });
        }
        if (JSON.parse(payload + decoder.decode())?.confirmation !== "ELIMINA") return reply(400, "confirmation");
      } catch { return reply(400, "confirmation"); }
      finally { reader.releaseLock(); }

      const userHeaders = { apikey: settings.publishableKey, authorization: token, "content-type": "application/json" };
      const identity = await send(`${url}/auth/v1/user`, { headers: userHeaders, signal: AbortSignal.timeout(6000) });
      if (!identity.ok) return reply(identity.status === 401 || identity.status === 403 ? 401 : 502, "reauthenticate");
      const user = await identity.json() as { id?: string; is_anonymous?: boolean; email_confirmed_at?: string };
      if (!user.id || !uuid.test(user.id) || user.is_anonymous || !user.email_confirmed_at) return reply(401, "reauthenticate");
      const closure = await send(`${url}/rest/v1/rpc/emma_begin_closure`, {
        method: "POST", headers: userHeaders, body: "{}", signal: AbortSignal.timeout(6000),
      });
      if (!closure.ok) return reply(502, "unavailable");
      const status = await closure.json();
      if (status !== "ready") return reply(status === "protected" ? 403 : 401, status === "protected" ? "protected" : "reauthenticate");

      const serverHeaders: Record<string, string> = { apikey: settings.serverKey, "content-type": "application/json" };
      // Only legacy service-role keys are JWTs. Modern secret keys go in apikey.
      if (!settings.serverKey.startsWith("sb_secret_")) serverHeaders.authorization = `Bearer ${settings.serverKey}`;
      for (let batch = 0; batch < 10; batch++) {
        const files = await send(`${url}/rest/v1/rpc/emma_closure_paths`, {
          method: "POST", headers: serverHeaders, body: JSON.stringify({ target_user: user.id }), signal: AbortSignal.timeout(6000),
        });
        if (!files.ok) return reply(502, "retry");
        const paths: unknown = await files.json();
        if (!Array.isArray(paths) || paths.some((path) => typeof path !== "string" || !path.startsWith(`${user.id}/`))) return reply(502, "retry");
        if (!paths.length) {
          const removed = await send(`${url}/auth/v1/admin/users/${user.id}`, {
            method: "DELETE", headers: serverHeaders, body: JSON.stringify({ should_soft_delete: false }), signal: AbortSignal.timeout(6000),
          });
          return removed.ok ? reply(200, "removed") : reply(502, "retry");
        }
        const removed = await send(`${url}/storage/v1/object/emma-gtfs`, {
          method: "DELETE", headers: serverHeaders, body: JSON.stringify({ prefixes: paths }), signal: AbortSignal.timeout(6000),
        });
        if (!removed.ok) return reply(502, "retry");
      }
      return reply(503, "retry");
    } catch { return reply(502, "retry"); }
  };
}

declare const Deno: {
  env: { get(name: string): string | undefined };
  serve(handler: (request: Request) => Promise<Response>): void;
};

if (typeof Deno !== "undefined") {
  const env = (key: string) => Deno.env.get(key) || "";
  const key = (json: string, fallback: string) => {
    try { return (json && JSON.parse(json).default) || fallback; } catch { return fallback; }
  };
  Deno.serve(createEmmaRemovalHandler({
    origin: env("EMMA_SUPPORT_ORIGIN"), url: env("SUPABASE_URL"),
    publishableKey: key(env("SUPABASE_PUBLISHABLE_KEYS"), env("SUPABASE_ANON_KEY")),
    serverKey: key(env("SUPABASE_SECRET_KEYS"), env("SUPABASE_SERVICE_ROLE_KEY")),
  }));
}
