import type { CloudProject, CloudProjectSummary, SourceInfo } from "./emma-cloud";
import { checkedFooterLogos, emptyFooterLogos, type FooterLogos } from "./emma-brand.ts";
import { canMoveFolder } from "./emma-folders.ts";

export const demoEnabled = process.env.NEXT_PUBLIC_EMMA_LOCAL_DEMO === "1";
const sessionKey = "emma-demo-session";
const accountStores = ["accounts", "folders", "projects"];
let database: Promise<IDBDatabase> | undefined;

export type DemoAccount = { demo: true; id: string; email: string; name: string; provider: "email" | "google" };
export type LocalWorkspace = Pick<DemoAccount, "demo" | "id">;
export const guestWorkspace: LocalWorkspace = { demo: true, id: "emma-guest-workspace" };
type AccountRecord = DemoAccount & { secret?: { salt: Uint8Array<ArrayBuffer>; hash: number[] }; footerLogos?: FooterLogos };
export type DemoFolder = { id: string; owner: string; name: string; parentId?: string | null };
export type DemoProject = CloudProjectSummary & { folderId: string | null };
type ProjectRecord = DemoProject & { owner: string; original: Blob | null; snapshot: object; customTitle?: string };

function db() {
  return database ??= new Promise<IDBDatabase>((resolve, reject) => {
    const request = indexedDB.open("emma-local-demo", 1);
    request.onupgradeneeded = () => {
      request.result.createObjectStore("accounts", { keyPath: "id" }).createIndex("email", "email", { unique: true });
      for (const name of ["folders", "projects"]) {
        request.result.createObjectStore(name, { keyPath: "id" }).createIndex("owner", "owner");
      }
    };
    request.onerror = () => { database = undefined; reject(request.error); };
    request.onsuccess = () => {
      const connection = request.result;
      connection.onversionchange = () => { connection.close(); database = undefined; };
      resolve(connection);
    };
  });
}

function result<T>(request: IDBRequest<T>) {
  return new Promise<T>((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

async function transaction<T>(names: string[], mode: IDBTransactionMode, action: (store: (name: string) => IDBObjectStore) => Promise<T>) {
  const tx = (await db()).transaction(names, mode);
  const finished = new Promise<void>((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onabort = () => reject(tx.error || new Error("No s’ha pogut completar l’operació local."));
  });
  try {
    const [value] = await Promise.all([action((name) => tx.objectStore(name)), finished]);
    return value;
  } catch (error) {
    try { tx.abort(); } catch { /* The transaction may have already ended. */ }
    throw error;
  }
}

function accountView({ id, email, name, provider }: AccountRecord): DemoAccount {
  return { demo: true, id, email, name, provider };
}

function getAccount(email: string): Promise<AccountRecord | undefined> {
  return transaction(["accounts"], "readonly", (store) => result(store("accounts").index("email").get(email)));
}

async function derive(password: string, salt: Uint8Array<ArrayBuffer>) {
  const base = await crypto.subtle.importKey("raw", new TextEncoder().encode(password), "PBKDF2", false, ["deriveBits"]);
  return Array.from(new Uint8Array(await crypto.subtle.deriveBits({ name: "PBKDF2", salt, iterations: 600_000, hash: "SHA-256" }, base, 256)));
}

async function checkPassword(account: AccountRecord, password: string) {
  if (!account.secret) return false;
  const hash = await derive(password, account.secret.salt);
  return hash.reduce((difference, byte, index) => difference | (byte ^ account.secret!.hash[index]), 0) === 0;
}

async function newSecret(password: string) {
  if (password.length < 8 || password.length > 128) throw new Error("La contrasenya ha de tenir entre 8 i 128 caràcters.");
  const salt = crypto.getRandomValues(new Uint8Array(16));
  return { salt, hash: await derive(password, salt) };
}

function nameFor(value: string) {
  const name = value.trim().slice(0, 100);
  if (!name) throw new Error("Escriu un nom abans de desar.");
  return name;
}

function startSession(account: AccountRecord) {
  localStorage.setItem(sessionKey, account.id);
  return accountView(account);
}

export async function restoreDemoAccount() {
  const id = localStorage.getItem(sessionKey);
  if (!id) return null;
  const row: AccountRecord | undefined = await transaction(["accounts"], "readonly", (store) => result(store("accounts").get(id)));
  if (!row) { endDemoSession(); return null; }
  return accountView(row);
}

export function endDemoSession() { localStorage.removeItem(sessionKey); }

export async function enterDemoGoogle() {
  const email = "google@emma.demo";
  const saved = await getAccount(email);
  if (saved) return startSession(saved);
  const row: AccountRecord = { demo: true, id: crypto.randomUUID(), email, name: "Compte Google de prova", provider: "google" };
  await transaction(["accounts"], "readwrite", (store) => result(store("accounts").add(row)));
  return startSession(row);
}

export async function enterDemoEmail(rawEmail: string, password: string, registrationName?: string) {
  const email = rawEmail.trim().toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length > 254 || email === "google@emma.demo") throw new Error("Fes servir una adreça de prova vàlida, com alex@exemple.cat.");
  const existing = await getAccount(email);
  if (registrationName === undefined) {
    if (existing?.provider !== "email" || !(await checkPassword(existing, password))) throw new Error("El correu o la contrasenya no són correctes.");
    return startSession(existing);
  }
  if (existing) throw new Error("Aquest compte ja existeix. Inicia sessió.");
  const row: AccountRecord = {
    demo: true, id: crypto.randomUUID(), name: nameFor(registrationName), email, provider: "email", secret: await newSecret(password),
  };
  await transaction(["accounts"], "readwrite", (store) => result(store("accounts").add(row)));
  return startSession(row);
}

export function renameDemoAccount(account: DemoAccount, rawName: string) {
  const name = nameFor(rawName);
  return transaction(["accounts"], "readwrite", async (store) => {
    const accounts = store("accounts");
    const row: AccountRecord | undefined = await result(accounts.get(account.id));
    if (!row) throw new Error("El compte ja no existeix.");
    await result(accounts.put({ ...row, name }));
    return accountView({ ...row, name });
  });
}

export async function changeDemoPassword(account: DemoAccount, current: string, next: string) {
  const row = await getAccount(account.email);
  if (!row || row.id !== account.id || row.provider !== "email" || !(await checkPassword(row, current))) {
    throw new Error("La contrasenya actual no és correcta.");
  }
  const secret = await newSecret(next);
  await transaction(["accounts"], "readwrite", async (store) => {
    const accounts = store("accounts");
    const latest: AccountRecord | undefined = await result(accounts.get(account.id));
    if (!latest || String(latest.secret?.hash) !== String(row.secret?.hash)) throw new Error("Torna a validar la contrasenya actual.");
    await result(accounts.put({ ...latest, secret }));
  });
}

export async function deleteDemoAccount(account: DemoAccount) {
  await transaction(accountStores, "readwrite", async (store) => {
    await result(store("accounts").delete(account.id));
    for (const name of ["projects", "folders"]) {
      const collection = store(name);
      const ids = await result(collection.index("owner").getAllKeys(account.id));
      await Promise.all(ids.map((id) => result(collection.delete(id))));
    }
  });
  endDemoSession();
}

export function readDemoFooterLogos(account: DemoAccount) {
  return transaction(["accounts"], "readonly", async (store) => {
    const row: AccountRecord | undefined = await result(store("accounts").get(account.id));
    if (!row) throw new Error("El compte ja no existeix.");
    return checkedFooterLogos(row.footerLogos ?? emptyFooterLogos);
  });
}

export async function writeDemoFooterLogos(account: DemoAccount, logos: FooterLogos) {
  const footerLogos = checkedFooterLogos(logos);
  await transaction(["accounts"], "readwrite", async (store) => {
    const accounts = store("accounts");
    const row: AccountRecord | undefined = await result(accounts.get(account.id));
    if (!row) throw new Error("El compte ja no existeix.");
    await result(accounts.put({ ...row, footerLogos }));
  });
}

function projectSummary({ id, title, source, folderId, updated_at }: ProjectRecord): DemoProject {
  return { id, title, source, folderId, updated_at };
}

export function demoLibrary(account: LocalWorkspace) {
  return transaction(["accounts", "folders", "projects"], "readonly", async (store) => {
    if (account.id !== guestWorkspace.id && !(await result(store("accounts").getKey(account.id)))) throw new Error("El compte ja no existeix.");
    const [folders, projects]: [DemoFolder[], ProjectRecord[]] = await Promise.all([
      result(store("folders").index("owner").getAll(account.id)), result(store("projects").index("owner").getAll(account.id)),
    ]);
    return {
      folders: folders.sort((a, b) => a.name.localeCompare(b.name, "ca")).map((folder) => ({ ...folder, parentId: folder.parentId ?? null })),
      projects: projects.map(projectSummary).sort((a, b) => b.updated_at.localeCompare(a.updated_at)),
    };
  });
}

export function storeDemoProject(account: LocalWorkspace, id: string, previous: CloudProject | null, title: string,
  snapshot: object, source: SourceInfo | null, original: File | null, folderId: string | null,
) {
  return transaction(["accounts", "folders", "projects"], "readwrite", async (store) => {
    if (account.id !== guestWorkspace.id && !(await result(store("accounts").getKey(account.id)))) throw new Error("El compte ja no existeix.");
    const projects = store("projects");
    const row: ProjectRecord | undefined = await result(projects.get(id));
    if ((row && row.owner !== account.id) || row?.updated_at !== previous?.updated_at) {
      throw new Error("Aquest projecte ha canviat en una altra sessió. Torna’l a obrir abans de continuar.");
    }
    const folder: DemoFolder | undefined = !row && folderId ? await result(store("folders").get(folderId)) : undefined;
    if (!row && folderId && folder?.owner !== account.id) throw new Error("La carpeta de destinació no està disponible.");
    if (source && (!original || original.size !== source.bytes)) throw new Error("Falta el fitxer GTFS original.");
    const updated_at = new Date(Math.max(Date.now(), row ? Date.parse(row.updated_at) + 1 : 0)).toISOString();
    const entry: ProjectRecord = {
      id, owner: account.id, snapshot, source, original,
      folderId: row ? row.folderId : folderId,
      title: row?.title || title.trim().slice(0, 200) || "Horari sense títol", customTitle: row?.customTitle, updated_at,
    };
    await result(projects.put(entry));
    return projectSummary(entry);
  });
}

export function readDemoProject(account: LocalWorkspace, id: string) {
  return transaction(["projects"], "readonly", async (store) => {
    const row: ProjectRecord | undefined = await result(store("projects").get(id));
    if (!row || row.owner !== account.id) throw new Error("El projecte no està disponible en aquest compte.");
    return row;
  });
}

export function writeDemoFolder(account: LocalWorkspace, name: string, id: string = crypto.randomUUID(), parentId: string | null = null) {
  return transaction(["accounts", "folders"], "readwrite", async (store) => {
    if (account.id !== guestWorkspace.id && !(await result(store("accounts").getKey(account.id)))) throw new Error("El compte ja no existeix.");
    const folders = store("folders");
    const owner = account.id;
    const existing: DemoFolder[] = await result(folders.index("owner").getAll(owner));
    const entry: DemoFolder | undefined = await result(folders.get(id));
    if (entry && entry.owner !== owner) throw new Error("La carpeta no està disponible.");
    if (!entry && parentId !== null && !existing.some((folder) => folder.id === parentId)) throw new Error("La carpeta de destinació no està disponible.");
    const next = { id, owner, name: nameFor(name), parentId: entry ? entry.parentId ?? null : parentId };
    if (existing.some((folder) => folder.id !== id && folder.name.toLocaleLowerCase("ca") === next.name.toLocaleLowerCase("ca"))) {
      throw new Error("Ja tens una carpeta amb aquest nom.");
    }
    await result(folders.put(next));
    return next;
  });
}

export function moveDemoFolder(account: LocalWorkspace, id: string, parentId: string | null) {
  return transaction(["folders"], "readwrite", async (store) => {
    const folders = store("folders");
    const owned: DemoFolder[] = await result(folders.index("owner").getAll(account.id));
    const byId = new Map(owned.map((folder) => [folder.id, folder]));
    const folder = byId.get(id);
    if (!folder || (parentId !== null && !byId.has(parentId))) throw new Error("La carpeta no està disponible.");
    if (!canMoveFolder(byId, id, parentId)) throw new Error("No pots moure una carpeta dins d’ella mateixa ni d’una subcarpeta seva.");
    await result(folders.put({ ...folder, parentId }));
  });
}

export function removeDemoFolder(account: LocalWorkspace, id: string) {
  return transaction(["folders", "projects"], "readwrite", async (store) => {
    const folders = store("folders");
    const folder: DemoFolder | undefined = await result(folders.get(id));
    if (!folder || folder.owner !== account.id) throw new Error("La carpeta no està disponible.");
    const projects = store("projects");
    const [rows, owned]: [ProjectRecord[], DemoFolder[]] = await Promise.all([
      result(projects.index("owner").getAll(account.id)), result(folders.index("owner").getAll(account.id)),
    ]);
    await Promise.all([
      ...rows.filter((project) => project.folderId === id).map((project) => result(projects.put({ ...project, folderId: null }))),
      ...owned.filter((child) => child.parentId === id).map((child) => result(folders.put({ ...child, parentId: null }))),
    ]);
    await result(folders.delete(id));
  });
}

export function editDemoProject(account: LocalWorkspace, id: string, change: { title: string } | { folderId: string | null } | "delete") {
  return transaction(["folders", "projects"], "readwrite", async (store) => {
    const projects = store("projects");
    const row: ProjectRecord | undefined = await result(projects.get(id));
    if (!row || row.owner !== account.id) throw new Error("El projecte no està disponible.");
    if (change === "delete") {
      await result(projects.delete(id));
    } else if ("title" in change) {
      const title = nameFor(change.title);
      await result(projects.put({ ...row, title, customTitle: title }));
    } else {
      const folder: DemoFolder | undefined = change.folderId ? await result(store("folders").get(change.folderId)) : undefined;
      if (change.folderId && folder?.owner !== account.id) throw new Error("La carpeta no està disponible.");
      await result(projects.put({ ...row, folderId: change.folderId }));
    }
  });
}
