import assert from "node:assert/strict";
import test from "node:test";
import {
  changeDemoPassword, deleteDemoAccount, demoLibrary, editDemoProject, endDemoSession, enterDemoEmail, enterDemoGoogle, guestWorkspace, moveDemoFolder,
  readDemoFooterLogos, readDemoProject, removeDemoFolder, renameDemoAccount, restoreDemoAccount, storeDemoProject,
  writeDemoFolder, writeDemoFooterLogos,
} from "../app/lib/emma-demo.ts";
import { discoverGtfsFeeds, parseGtfsFeed } from "../app/lib/gtfs.ts";
import { sampleGtfs } from "../app/lib/emma-sample.ts";

test("the built-in sample is a valid GTFS with both weekday and Saturday service", async () => {
  const file = sampleGtfs();
  const [feed] = discoverGtfsFeeds(await file.arrayBuffer(), file.name);
  const parsed = parseGtfsFeed(feed);
  assert.equal(parsed.routes[0].shortName, "L1");
  assert.equal(parsed.diagnostics.trips, 10);
  assert.equal(parsed.diagnostics.stops, 5);
});

test("local accounts own their folders, original GTFS and exact saved editor state", {
  skip: !process.env.EMMA_TEST_INDEXEDDB && "Set EMMA_TEST_INDEXEDDB to the fake-indexeddb module for the local data integration test",
}, async () => {
  const { indexedDB } = await import(process.env.EMMA_TEST_INDEXEDDB);
  const session = new Map();
  Object.defineProperties(globalThis, {
    indexedDB: { value: indexedDB, configurable: true },
    localStorage: { value: {
      getItem: (key) => session.get(key) ?? null,
      setItem: (key, value) => session.set(key, value),
      removeItem: (key) => session.delete(key),
    }, configurable: true },
  });
  const owner = await enterDemoEmail("mostra@exemple.cat", "Prova-local-1", "Compte de prova");
  await renameDemoAccount(owner, "Nom actualitzat");
  assert.equal((await restoreDemoAccount()).name, "Nom actualitzat");
  await assert.rejects(changeDemoPassword(owner, "No-correcta", "Prova-local-2"), /actual no és correcta/);
  await changeDemoPassword(owner, "Prova-local-1", "Prova-local-2");
  endDemoSession();
  assert.equal(await restoreDemoAccount(), null);
  await assert.rejects(enterDemoEmail(owner.email, "Prova-local-1"), /no són correctes/);
  assert.equal((await enterDemoEmail(owner.email, "Prova-local-2")).id, owner.id);
  const logos = { left: "data:image/svg+xml;base64,PHN2Zy8+", right: "" };
  assert.deepEqual(await readDemoFooterLogos(owner), { left: "", right: "" });
  await writeDemoFooterLogos(owner, logos);
  assert.deepEqual(await readDemoFooterLogos(owner), logos);

  const folder = await writeDemoFolder(owner, "Horaris de mostra");
  await assert.rejects(writeDemoFolder(owner, "horaris de mostra"), /Ja tens una carpeta/);
  const id = crypto.randomUUID();
  const file = sampleGtfs();
  const source = { id: crypto.randomUUID(), name: file.name, bytes: file.size };
  const snapshot = {
    stops: [{ code: "P01", name: "Accés nord", times: ["08:22", "08:52"] }],
    selectedService: "S", lineColor: "#123456", generalView: true, zoom: 88, activeTab: "design",
  };
  const saved = await storeDemoProject(owner, id, null, "Horari editat", snapshot, source, file, folder.id);
  assert.equal(saved.folderId, folder.id);
  assert.deepEqual((await readDemoProject(owner, id)).snapshot, snapshot);

  const google = await enterDemoGoogle();
  const guestFolder = await writeDemoFolder(guestWorkspace, "Horaris del navegador");
  const guestId = crypto.randomUUID();
  await assert.rejects(storeDemoProject(guestWorkspace, guestId, null, "Horari", snapshot, source, file, folder.id), /destinació no està disponible/);
  const guestSaved = await storeDemoProject(guestWorkspace, guestId, null, "Horari del navegador", snapshot, source, file, guestFolder.id);
  const guestEdit = await storeDemoProject(guestWorkspace, guestId, guestSaved, "Títol automàtic", { ...snapshot, zoom: 70 }, source, file, null);
  assert.equal(guestEdit.title, "Horari del navegador");
  assert.equal(guestEdit.folderId, guestFolder.id);
  assert.deepEqual(await (await readDemoProject(guestWorkspace, guestId)).original.arrayBuffer(), await file.arrayBuffer());
  assert.equal((await demoLibrary(guestWorkspace)).projects.length, 1);
  await assert.rejects(readDemoProject(owner, guestId), /no està disponible/);
  assert.equal((await restoreDemoAccount()).id, google.id);
  assert.deepEqual(await readDemoFooterLogos(google), { left: "", right: "" });
  assert.equal((await demoLibrary(google)).projects.length, 0);
  await assert.rejects(readDemoProject(google, id), /no està disponible/);
  await assert.rejects(editDemoProject(google, id, "delete"), /no està disponible/);
  await assert.rejects(removeDemoFolder(google, folder.id), /no està disponible/);
  const keep = await writeDemoFolder(google, "Carpeta d’un altre compte");
  const child = await writeDemoFolder(owner, "Subcarpeta", undefined, folder.id);
  const dest = await writeDemoFolder(owner, "Destinació");

  await assert.rejects(moveDemoFolder(owner, folder.id, folder.id), /ella mateixa/);
  await assert.rejects(moveDemoFolder(owner, folder.id, child.id), /subcarpeta/);
  await assert.rejects(moveDemoFolder(owner, folder.id, keep.id), /no està disponible/);
  await editDemoProject(owner, id, { folderId: child.id });
  await moveDemoFolder(owner, folder.id, dest.id);
  const nested = await demoLibrary(owner);
  assert.equal(nested.folders.find((item) => item.id === folder.id).parentId, dest.id);
  assert.equal(nested.folders.find((item) => item.id === child.id).parentId, folder.id);
  assert.equal(nested.projects[0].folderId, child.id);
  await moveDemoFolder(owner, folder.id, null);
  assert.equal((await demoLibrary(owner)).folders.find((item) => item.id === folder.id).parentId, null);

  await editDemoProject(owner, id, { title: "Línia de dissabte" });
  await editDemoProject(owner, id, { folderId: null });
  assert.equal((await demoLibrary(owner)).projects[0].folderId, null);
  await editDemoProject(owner, id, { folderId: folder.id });
  await removeDemoFolder(owner, folder.id);
  assert.equal((await demoLibrary(owner)).folders.find((item) => item.id === child.id).parentId, null);
  const after = await readDemoProject(owner, id);
  assert.equal(after.folderId, null);
  assert.equal(after.title, "Línia de dissabte");
  assert.deepEqual(after.snapshot, snapshot);
  assert.deepEqual(await after.original.arrayBuffer(), await file.arrayBuffer());
  const edited = { ...snapshot, zoom: 98 };
  const updated = await storeDemoProject(owner, id, saved, "Títol automàtic", edited, source, file, null);
  assert.equal(updated.title, "Línia de dissabte");
  assert.deepEqual((await readDemoProject(owner, id)).snapshot, edited);
  await assert.rejects(storeDemoProject(owner, id, saved, "Canvi antic", snapshot, source, file, null), /altra sessió/);
  await enterDemoEmail(owner.email, "Prova-local-2");
  await deleteDemoAccount(owner);
  assert.equal(await restoreDemoAccount(), null);
  await assert.rejects(readDemoProject(owner, id), /no està disponible/);
  await assert.rejects(readDemoFooterLogos(owner), /ja no existeix/);
  await assert.rejects(enterDemoEmail(owner.email, "Prova-local-2"), /no són correctes/);
  assert.equal((await demoLibrary(google)).folders[0].id, keep.id);
});
