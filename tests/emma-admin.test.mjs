import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

const admin = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const owner = "20000000-0000-4000-8000-000000000001";
const other = "20000000-0000-4000-8000-000000000002";
const activeSession = "10000000-0000-4000-8000-000000000001";
const folder = "30000000-0000-4000-8000-000000000001";
const project = "40000000-0000-4000-8000-000000000001";

test("admin navigation is read-only and audited without weakening workspace ownership", {
  skip: !process.env.EMMA_TEST_PGLITE && "Set EMMA_TEST_PGLITE to the PGlite module for the PostgreSQL integration test",
}, async () => {
  const { PGlite } = await import(process.env.EMMA_TEST_PGLITE);
  const db = new PGlite();
  try {
    await db.exec(`
      create role anon;
      create role authenticated;
      create role service_role;
      create schema auth;
      create schema storage;
      create table auth.users (
        id uuid primary key, email text, email_confirmed_at timestamptz, is_anonymous boolean default false,
        banned_until timestamptz, raw_user_meta_data jsonb default '{}', created_at timestamptz default now()
      );
      create table auth.identities (user_id uuid references auth.users, provider text, identity_data jsonb);
      create table auth.sessions (id uuid primary key, user_id uuid references auth.users, not_after timestamptz, created_at timestamptz default now());
      create function auth.uid() returns uuid language sql stable as $$
        select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid
      $$;
      create function auth.jwt() returns jsonb language sql stable as $$
        select coalesce(nullif(current_setting('request.jwt.claims', true), ''), '{}')::jsonb
      $$;
      create table storage.buckets (id text primary key, name text, public boolean, file_size_limit bigint, allowed_mime_types text[]);
      create table storage.objects (bucket_id text references storage.buckets, name text, primary key (bucket_id, name));
      create function storage.foldername(name text) returns text[] language sql immutable as $$
        select (string_to_array(name, '/'))[1:cardinality(string_to_array(name, '/'))-1]
      $$;
      grant usage on schema auth,storage to anon,authenticated;
      grant select,insert,update,delete on storage.objects to authenticated;
      alter table storage.objects enable row level security;
      insert into auth.users (id,email,email_confirmed_at) values
        ('${admin}','organitzacio@example.com',now()), ('${owner}','usuari@example.com',now()),
        ('${other}','extern@example.com',now());
      insert into auth.sessions (id,user_id) values ('${activeSession}','${admin}');
      insert into auth.identities values ('${admin}','google','{"email":"organitzacio@example.com","email_verified":true}');
    `);
    for (const filename of ["20261214090631_emma_private_projects.sql", "20261214111238_emma_workspace_and_admin.sql", "20261214111824_emma_account_removal.sql", "20261218093114_emma_nested_folders.sql"]) {
      await db.exec(await readFile(new URL(`../supabase/migrations/${filename}`, import.meta.url), "utf8"));
    }

    await db.exec(`set role authenticated; set request.jwt.claim.sub = '${owner}';`);
    await db.query("insert into public.emma_folders (user_id,name) values ($1,'Rutes')", [owner]);
    await db.exec("reset role");
    await db.query("insert into public.emma_folders (id,user_id,name) values ($1,$2,'Proves')", [folder, owner]);
    await db.exec("set role authenticated");
    await db.query("insert into public.emma_projects (id,user_id,title,snapshot,folder_id) values ($1,$2,'L1','{}',$3)", [project, owner, folder]);
    const child = (await db.query("insert into public.emma_folders (user_id,name,parent_id) values ($1,'Subcarpeta',$2) returning id", [owner, folder])).rows[0].id;
    const dest = (await db.query("select id from public.emma_folders where name = 'Rutes'")).rows[0].id;
    await assert.rejects(db.query("update public.emma_folders set parent_id = $1 where id = $1", [folder]), { code: "23514" });
    await assert.rejects(db.query("update public.emma_folders set parent_id = $1 where id = $2", [child, folder]), { code: "23514" });
    await db.query("update public.emma_projects set folder_id = $1 where id = $2", [child, project]);
    await db.query("update public.emma_folders set parent_id = $1 where id = $2", [dest, folder]);
    assert.equal((await db.query("select parent_id from public.emma_folders where id = $1", [folder])).rows[0].parent_id, dest);
    assert.equal((await db.query("select parent_id from public.emma_folders where id = $1", [child])).rows[0].parent_id, folder);
    assert.equal((await db.query("select folder_id from public.emma_projects where id = $1", [project])).rows[0].folder_id, child);
    await db.query("update public.emma_folders set parent_id = null where id = $1", [folder]);
    await db.query("update public.emma_projects set folder_id = $1 where id = $2", [folder, project]);
    await assert.rejects(db.query("insert into emma_private.admins values ($1, 'usuari@example.com')", [owner]), /permission denied/);
    await assert.rejects(db.query("select public.emma_admin_read('users')"), /Administrator access required/);

    await db.exec(`set request.jwt.claim.sub = '${other}';`);
    assert.equal((await db.query("select * from public.emma_folders")).rows.length, 0);
    await assert.rejects(db.query("insert into public.emma_projects (user_id,title,snapshot,folder_id) values ($1,'L2','{}',$2)", [other, folder]), /foreign key/);
    await assert.rejects(db.query("insert into public.emma_folders (user_id,name,parent_id) values ($1,'Altre compte',$2)", [other, folder]), { code: "23503" });

    await db.exec("reset role");
    const seed = await readFile(new URL("../supabase/provision-emma-admin.sql", import.meta.url), "utf8");
    await db.exec(seed.replace("ADRECA_ADMIN_VERIFICADA", "organitzacio@example.com"));
    await db.exec(`set role authenticated; set request.jwt.claim.sub = '${admin}'; set request.jwt.claims = '{"session_id":"${activeSession}"}';`);
    assert.equal((await db.query("select public.emma_admin_status() as allowed")).rows[0].allowed, true);
    assert.equal((await db.query("select public.emma_admin_read('users', query => 'usuari') as data")).rows[0].data.users[0].project_count, 1);
    const workspace = (await db.query("select public.emma_admin_read('workspace', $1) as data", [owner])).rows[0].data;
    assert.equal(workspace.folders.length, 3);
    assert.deepEqual(workspace.projects.map(({ id, folder_id }) => [id, folder_id]), [[project, folder]]);
    assert.equal((await db.query("select public.emma_admin_read('project', $1, $2) as data", [owner, project])).rows[0].data.title, "L1");
    await assert.rejects(db.query("select public.emma_admin_read('project', $1, $2)", [other, project]), /Project not found/);
    assert.equal((await db.query("update public.emma_projects set title = 'No' returning id")).rows.length, 0);
    assert.equal((await db.query("select * from public.emma_projects")).rows.length, 0);
    await assert.rejects(db.query("select * from emma_private.support_audit"), /permission denied/);
    assert.equal((await db.query("select public.emma_begin_closure() as status")).rows[0].status, "protected");
    await assert.rejects(db.query("select public.emma_closure_paths($1)", [owner]), /permission denied/);

    await db.exec("reset role");
    assert.deepEqual((await db.query("select action from emma_private.support_audit order by id")).rows.map(({ action }) => action), ["workspace", "project"]);
    await db.query("delete from auth.sessions where id = $1", [activeSession]);
    await db.exec("set role authenticated");
    await assert.rejects(db.query("select public.emma_admin_read('users')"), /Administrator access required/);
    await db.exec(`set request.jwt.claim.sub = '${owner}';`);
    await db.query("delete from public.emma_folders where id = $1", [folder]);
    assert.equal((await db.query("select folder_id from public.emma_projects where id = $1", [project])).rows[0].folder_id, null);
    assert.equal((await db.query("select parent_id from public.emma_folders where id = $1", [child])).rows[0].parent_id, null);
    assert.equal((await db.query("select public.emma_begin_closure() as status")).rows[0].status, "reauthenticate");
    await db.exec("reset role");
    await db.query("insert into auth.sessions (id,user_id) values ($1,$2)", [activeSession, owner]);
    const file = `${owner}/${project}/source/0.part`;
    await db.query("insert into storage.objects values ('emma-gtfs',$1)", [file]);
    await db.exec("set role authenticated");
    assert.equal((await db.query("select public.emma_begin_closure() as status")).rows[0].status, "ready");
    assert.equal((await db.query("select * from public.emma_projects")).rows.length, 0);
    assert.equal((await db.query("select * from storage.objects")).rows.length, 0);
    await assert.rejects(db.query("insert into storage.objects values ('emma-gtfs',$1)", [`${owner}/new/1.part`]), /row-level security/);
    await db.exec("set role service_role");
    assert.equal((await db.query("select public.emma_closure_paths($1) as path", [owner])).rows[0].path, file);
    assert.equal((await db.query("select public.emma_closure_paths($1) as path", [other])).rows.length, 0);
    await db.exec("set role anon");
    await assert.rejects(db.query("select public.emma_admin_status()"), /permission denied/);
  } finally { await db.close(); }
});
