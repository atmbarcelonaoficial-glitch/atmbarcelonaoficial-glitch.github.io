import assert from "node:assert/strict";
import test from "node:test";
import { createEmmaRemovalHandler } from "../supabase/functions/emma-account-remove/index.ts";

const config = {
  origin: "https://emma.example.invalid", url: "https://auth.example.invalid",
  publishableKey: "publishable-test", serverKey: "server-test",
};
const uid = "01000000-0000-4000-8000-000000000001";
const other = "02000000-0000-4000-8000-000000000001";
const request = (confirmation = "ELIMINA") => new Request(`${config.url}/functions/v1/emma-account-remove`, {
  method: "POST", headers: { origin: config.origin, authorization: "Bearer session", "content-type": "application/json" },
  body: JSON.stringify({ confirmation, id: other }),
});
const identity = () => Response.json({ id: uid, email_confirmed_at: "2026-01-01T10:00:00Z" });

test("closure deletes only authenticated owner's assets and then their account", async () => {
  let batch = 0;
  const seen = [];
  const handler = createEmmaRemovalHandler(config, async (url, init) => {
    seen.push(url);
    if (url.endsWith("/auth/v1/user")) return identity();
    if (url.endsWith("/emma_begin_closure")) {
      assert.equal(init.headers.authorization, "Bearer session");
      return Response.json("ready");
    }
    if (url.endsWith("/emma_closure_paths")) {
      assert.equal(JSON.parse(init.body).target_user, uid);
      return Response.json(batch++ ? [] : [`${uid}/file`]);
    }
    if (url.includes("/storage/v1/object/")) {
      assert.deepEqual(JSON.parse(init.body).prefixes, [`${uid}/file`]);
      return Response.json([]);
    }
    assert.ok(url.endsWith(`/admin/users/${uid}`));
    assert.equal(init.method, "DELETE");
    return Response.json({});
  });
  assert.equal((await handler(request("cancel"))).status, 400);
  assert.equal(seen.length, 0);
  assert.deepEqual(await (await handler(request())).json(), { ok: true, code: "removed" });
  assert.equal(batch, 2);
});

test("no asset or user can be removed for protected accounts or a foreign asset prefix", async () => {
  for (const condition of ["protected", "foreign"]) {
    const handler = createEmmaRemovalHandler(config, async (url) => {
      if (url.endsWith("/auth/v1/user")) return identity();
      if (url.endsWith("/emma_begin_closure")) return Response.json(condition === "protected" ? "protected" : "ready");
      if (url.endsWith("/emma_closure_paths")) return Response.json([`${other}/file`]);
      assert.fail("Closure did not stop");
    });
    const response = await handler(request());
    assert.equal(response.status, condition === "protected" ? 403 : 502);
  }
});

test("modern Supabase secret keys are sent only as apikey in server requests", async () => {
  const serverKey = "sb_secret_test";
  const handler = createEmmaRemovalHandler({ ...config, serverKey }, async (url, init) => {
    if (url.endsWith("/auth/v1/user")) return identity();
    if (url.endsWith("/emma_begin_closure")) return Response.json("ready");
    assert.equal(init.headers.apikey, serverKey);
    assert.equal(init.headers.authorization, undefined);
    if (url.endsWith("/emma_closure_paths")) return Response.json([]);
    assert.ok(url.endsWith(`/admin/users/${uid}`));
    assert.equal(init.method, "DELETE");
    return Response.json({});
  });
  assert.equal((await handler(request())).status, 200);
});
