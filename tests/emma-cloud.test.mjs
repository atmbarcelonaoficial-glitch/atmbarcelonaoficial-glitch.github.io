import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { createClient } from "@supabase/supabase-js";
import {
  downloadOriginal, GTFS_PART_BYTES, MAX_GTFS_BYTES, readCloudFooterLogos, removeCloudOriginal, sourcePartSizes,
  storeCloudProject, uploadOriginal, writeCloudFooterLogos,
} from "../app/lib/emma-cloud.ts";

const owner = "10000000-0000-4000-8000-000000000001";
const other = "10000000-0000-4000-8000-000000000002";
const project = "20000000-0000-4000-8000-000000000001";
const sourceId = "30000000-0000-4000-8000-000000000001";

test("stores reusable footer logos under the private account prefix, separate from GTFS files", async () => {
  const uploaded = new Map();
  const makeAccount = (id) => ({ id, client: { storage: { from: (bucket) => {
    assert.equal(bucket, "emma-gtfs");
    return {
      exists: async (path) => ({ data: uploaded.has(path), error: null }),
      upload: async (path, data, options) => {
        assert.equal(path, `${id}/_settings/footer-logos.json`);
        assert.equal(options.contentType, "application/octet-stream");
        assert.equal(options.upsert, true);
        uploaded.set(path, data);
        return { error: null };
      },
      download: async (path) => ({ data: uploaded.get(path), error: null }),
      remove: async (paths) => {
        assert.deepEqual(paths, [`${id}/${project}/${sourceId}/0.part`]);
        paths.forEach((path) => uploaded.delete(path));
        return { error: null };
      },
    };
  } } } });
  const a = makeAccount(owner), b = makeAccount(other);
  const empty = { left: "", right: "" };
  const logos = { left: "data:image/svg+xml;base64,PHN2Zy8+", right: "" };
  assert.deepEqual(await readCloudFooterLogos(a), empty);
  await writeCloudFooterLogos(a, logos);
  assert.deepEqual(await readCloudFooterLogos(a), logos);
  assert.deepEqual(await readCloudFooterLogos(b), empty);
  await assert.rejects(() => writeCloudFooterLogos(a, { ...logos, right: "https://example.test/logo.svg" }), /format compatible/);
  await removeCloudOriginal(a, project, { id: sourceId, name: "GTFS.zip", bytes: 42 });
  assert.deepEqual(await readCloudFooterLogos(a), logos);
  await writeCloudFooterLogos(a, empty);
  assert.deepEqual(await readCloudFooterLogos(a), empty);
});

test("saves the original GTFS in private bounded chunks and restores its exact bytes", async () => {
  const uploaded = new Map();
  const account = {
    id: owner,
    client: { storage: { from: (bucket) => {
      assert.equal(bucket, "emma-gtfs");
      return {
        upload: async (path, blob, options) => {
          assert.ok(path.startsWith(`${owner}/${project}/${sourceId}/`));
          assert.equal(options.upsert, true);
          uploaded.set(path, blob);
          return { error: null };
        },
        download: async (path) => ({ data: uploaded.get(path), error: null }),
      };
    } } },
  };
  const prefix = new Uint8Array(GTFS_PART_BYTES).fill(19);
  const suffix = new Uint8Array([33, 75, 210]);
  const file = new File([prefix, suffix], "GTFS d’exemple.zip", { type: "application/zip" });
  const source = await uploadOriginal(account, project, { id: sourceId, name: file.name, file });
  assert.deepEqual([...uploaded.values()].map(({ size }) => size), [GTFS_PART_BYTES, 3]);
  assert.equal(source.bytes, file.size);
  const result = await downloadOriginal(account, project, source);
  assert.equal(result.name, file.name);
  assert.deepEqual(new Uint8Array(await result.arrayBuffer()), new Uint8Array(await file.arrayBuffer()));
  uploaded.delete(`${owner}/${project}/${sourceId}/1.part`);
  await assert.rejects(() => downloadOriginal(account, project, source), /original complet/);
  assert.equal(sourcePartSizes(MAX_GTFS_BYTES).reduce((a, b) => a + b), MAX_GTFS_BYTES);
  assert.throws(() => sourcePartSizes(MAX_GTFS_BYTES + 1), /128 MiB/);
});

test("saves an edited snapshot without overwriting a newer edit in another session", async () => {
  const updated_at = "2026-12-14T09:10:01.123456+00:00";
  const requests = [];
  const client = createClient("https://example.supabase.co", "sb_publishable_test", {
    auth: { persistSession: false, autoRefreshToken: false },
    global: { fetch: async (url, options) => {
      requests.push({ url: new URL(url), method: options.method, body: JSON.parse(options.body) });
      return Response.json(options.method === "POST" ? { id: project, updated_at } : null);
    } },
  });
  const account = { client, id: owner };
  const snapshot = { version: 1, stops: [{ name: "Parada editada", times: ["07:02"] }] };
  const folder = "50000000-0000-4000-8000-000000000001";
  const saved = await storeCloudProject(account, project, null, "Títol triat", snapshot, null, folder);
  assert.deepEqual(saved, { id: project, updated_at });
  assert.equal(requests[0].body.user_id, owner);
  assert.equal(requests[0].body.title, "Títol triat");
  assert.equal(requests[0].body.folder_id, folder);
  assert.deepEqual(requests[0].body.snapshot, snapshot);
  await assert.rejects(() => storeCloudProject(account, project, saved, "Títol nou", snapshot, null), /altra sessió/);
  assert.equal(requests[1].method, "PATCH");
  assert.deepEqual(requests[1].body, { snapshot, source: null });
  assert.equal(requests[1].url.searchParams.get("updated_at"), `eq.${updated_at}`);
  assert.equal(requests[1].url.searchParams.get("user_id"), `eq.${owner}`);
});

test("the SQL migration isolates projects and original GTFS parts by authenticated owner", {
  skip: !process.env.EMMA_TEST_PGLITE && "Set EMMA_TEST_PGLITE to the PGlite module to run this PostgreSQL integration test",
}, async () => {
  const { PGlite } = await import(process.env.EMMA_TEST_PGLITE);
  const db = new PGlite();
  const migration = new URL("../supabase/migrations/20261214090631_emma_private_projects.sql", import.meta.url);
  const path = `${owner}/${project}/${sourceId}/0.part`;
  try {
    await db.exec(`
      create role anon;
      create role authenticated;
      create schema auth;
      create table auth.users (id uuid primary key);
      create function auth.uid() returns uuid language sql stable as $$
        select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid
      $$;
      create function auth.jwt() returns jsonb language sql stable as $$
        select coalesce(nullif(current_setting('request.jwt.claims', true), ''), '{}')::jsonb
      $$;
      create schema storage;
      create table storage.buckets (id text primary key, name text, public boolean, file_size_limit bigint, allowed_mime_types text[]);
      create table storage.objects (bucket_id text references storage.buckets, name text, content text, primary key (bucket_id, name));
      create function storage.foldername(name text) returns text[] language sql immutable as $$
        select (string_to_array(name, '/'))[1:cardinality(string_to_array(name, '/'))-1]
      $$;
      grant usage on schema auth, storage to anon, authenticated;
      grant select, insert, update, delete on storage.objects to anon, authenticated;
      alter table storage.objects enable row level security;
      insert into auth.users values ('${owner}'), ('${other}');
    `);
    await db.exec(await readFile(migration, "utf8"));
    const bucket = await db.query("select public, file_size_limit from storage.buckets where id = 'emma-gtfs'");
    assert.equal(bucket.rows[0].public, false);
    assert.equal(Number(bucket.rows[0].file_size_limit), GTFS_PART_BYTES);
    await db.exec(`set role authenticated; set request.jwt.claim.sub = '${owner}';`);
    await db.query("insert into public.emma_projects (id, user_id, title, snapshot) values ($1,$2,'Prova','{}')", [project, owner]);
    await db.query("insert into storage.objects values ('emma-gtfs', $1, 'gtfs')", [path]);
    assert.equal((await db.query("select * from public.emma_projects")).rows.length, 1);
    assert.equal((await db.query("select * from storage.objects")).rows.length, 1);
    assert.equal((await db.query("update public.emma_projects set title = 'Editat' returning id")).rows.length, 1);
    assert.equal((await db.query("update storage.objects set content = 'Reintent' returning name")).rows.length, 1);
    const logosPath = `${owner}/_settings/footer-logos.json`;
    await db.query("insert into storage.objects values ('emma-gtfs', $1, 'logos')", [logosPath]);
    assert.equal((await db.query("select name from storage.objects where name = $1", [logosPath])).rows.length, 1);

    await db.exec(`set request.jwt.claim.sub = '${other}';`);
    assert.equal((await db.query("select * from public.emma_projects")).rows.length, 0);
    assert.equal((await db.query("select * from storage.objects")).rows.length, 0);
    await assert.rejects(db.query("insert into storage.objects values ('emma-gtfs', $1, 'logos')", [`${owner}/_settings/override.json`]), /row-level security/);
    assert.equal((await db.query("update public.emma_projects set title = 'No' returning id")).rows.length, 0);
    assert.equal((await db.query("update storage.objects set content = 'No' returning name")).rows.length, 0);
    await assert.rejects(db.query("insert into storage.objects values ('emma-gtfs', $1, 'No')", [`${owner}/${project}/${sourceId}/1.part`]), /row-level security/);
    await assert.rejects(db.query("insert into public.emma_projects (user_id,title,snapshot) values ($1,'No','{}')", [owner]), /row-level security/);

    await db.exec(`set request.jwt.claim.sub = '${owner}'; set request.jwt.claims = '{"is_anonymous":true}';`);
    assert.equal((await db.query("select * from public.emma_projects")).rows.length, 0);
    assert.equal((await db.query("select * from storage.objects")).rows.length, 0);
    await db.exec("set role anon");
    await assert.rejects(db.query("select * from public.emma_projects"), /permission denied/);
    assert.equal((await db.query("select * from storage.objects")).rows.length, 0);
  } finally {
    await db.close();
  }
});
