import assert from "node:assert/strict";
import test from "node:test";
import { demoAdminMembers, demoAdminProject, demoAdminWorkspace } from "../app/lib/emma-admin-demo.ts";

test("the admin preview has separate fictional users, folders and sample projects", () => {
  const [aina, pau, nuria] = demoAdminMembers("", 0, 25);
  assert.deepEqual(demoAdminMembers("nuria", 0, 25), [nuria]);
  assert.deepEqual(demoAdminMembers("", 1, 1), [pau]);

  const { projects, folders } = demoAdminWorkspace(aina.id, 0, 50);
  assert.equal(aina.project_count, projects.length);
  assert.ok(aina.email.endsWith(".invalid"));
  assert.ok(folders.some(({ id }) => id === projects[0].folder_id));
  assert.deepEqual(demoAdminWorkspace(nuria.id, 0, 50).projects, []);
  assert.throws(() => demoAdminProject(pau.id, projects[0].id), /no disponible/);
  assert.equal(demoAdminProject(aina.id, projects[0].id).snapshot.stops.length, 5);
});
