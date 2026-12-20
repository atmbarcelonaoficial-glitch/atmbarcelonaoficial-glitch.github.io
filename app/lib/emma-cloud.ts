import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { checkedFooterLogos, emptyFooterLogos, type FooterLogos } from "./emma-brand.ts";

const supabaseUrl = process.env.NEXT_PUBLIC_EMMA_SUPABASE_URL;
const publishableKey = process.env.NEXT_PUBLIC_EMMA_SUPABASE_PUBLISHABLE_KEY;
export const cloudEnabled = Boolean(supabaseUrl || publishableKey);
export const cloudEmailAuthEnabled = process.env.NEXT_PUBLIC_EMMA_EMAIL_AUTH === "1";
export const cloudSupportEnabled = process.env.NEXT_PUBLIC_EMMA_SUPPORT_MAIL === "1";
export const GTFS_PART_BYTES = 5 * 1024 * 1024;
export const MAX_GTFS_BYTES = 128 * 1024 * 1024;
const BUCKET = "emma-gtfs";
const uuid = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i;
let client: SupabaseClient | undefined;

export function getCloudClient() {
  if (!supabaseUrl?.startsWith("https://") || !publishableKey?.startsWith("sb_publishable_")) {
    throw new Error("Falta configurar la connexió pública d’Emma.");
  }
  return client ??= createClient(supabaseUrl, publishableKey, {
    auth: { flowType: "pkce", detectSessionInUrl: true, storageKey: "emma-auth" },
  });
}

export type CloudAccount = { client: SupabaseClient; id: string; email: string; name?: string; provider?: string };
export type CloudProject = { id: string; updated_at: string };
export type CloudProjectSummary = CloudProject & { title: string; source: SourceInfo | null };
export type WorkspaceProject = CloudProjectSummary & { folderId: string | null };
export type WorkspaceFolder = { id: string; name: string; parentId?: string | null };
export type SourceInfo = { id: string; name: string; bytes: number };
export type SourceDraft = SourceInfo & { file: File };

export function sourcePartSizes(bytes: number) {
  if (!Number.isSafeInteger(bytes) || bytes <= 0 || bytes > MAX_GTFS_BYTES) {
    throw new Error("El ZIP ha de tenir una mida entre 1 byte i 128 MiB.");
  }
  return Array.from({ length: Math.ceil(bytes / GTFS_PART_BYTES) }, (_, index) =>
    Math.min(GTFS_PART_BYTES, bytes - index * GTFS_PART_BYTES));
}

function sourcePath(owner: string, project: string, sourceId: string, index: number) {
  if (![owner, project, sourceId].every((part) => uuid.test(part))) throw new Error("Identificador de fitxer no vàlid.");
  return `${owner}/${project}/${sourceId}/${index}.part`;
}

function brandPath(owner: string) {
  if (!uuid.test(owner)) throw new Error("Identificador de compte no vàlid.");
  return `${owner}/_settings/footer-logos.json`;
}

export async function readCloudFooterLogos(account: CloudAccount) {
  const bucket = account.client.storage.from(BUCKET);
  const path = brandPath(account.id);
  const present = await bucket.exists(path);
  if (present.error && present.data !== false) throw new Error("No s’han pogut carregar els logos per defecte.");
  if (present.data === false) return emptyFooterLogos;
  const { data, error } = await bucket.download(path);
  if (error || !data || data.size > GTFS_PART_BYTES) throw new Error("No s’han pogut carregar els logos per defecte.");
  return checkedFooterLogos(JSON.parse(await data.text()));
}

export async function writeCloudFooterLogos(account: CloudAccount, logos: FooterLogos) {
  const data = new Blob([JSON.stringify(checkedFooterLogos(logos))], { type: "application/octet-stream" });
  const { error } = await account.client.storage.from(BUCKET).upload(brandPath(account.id), data, {
    contentType: data.type, cacheControl: "0", upsert: true,
  });
  if (error) throw new Error("No s’han pogut desar els logos per defecte.");
}

export async function removeCloudOriginal(account: CloudAccount, project: string, source: SourceInfo) {
  const keys = sourcePartSizes(source.bytes).map((_, index) => sourcePath(account.id, project, source.id, index));
  const { error } = await account.client.storage.from(BUCKET).remove(keys);
  return !error;
}

export async function uploadOriginal(account: CloudAccount, projectId: string, source: SourceDraft) {
  const parts = sourcePartSizes(source.file.size);
  for (const [index, size] of parts.entries()) {
    const offset = index * GTFS_PART_BYTES;
    const path = sourcePath(account.id, projectId, source.id, index);
    const part = source.file.slice(offset, offset + size, "application/octet-stream");
    const { error } = await account.client.storage.from(BUCKET).upload(path, part, {
      contentType: "application/octet-stream",
      upsert: true,
    });
    if (error) throw new Error(`No s’ha pogut desar el GTFS original: ${error.message}`);
  }
  return { id: source.id, name: source.name, bytes: source.file.size } satisfies SourceInfo;
}

export async function downloadOriginal(account: CloudAccount, projectId: string, source: SourceInfo) {
  if (!source.name || typeof source.name !== "string") throw new Error("Nom de GTFS no vàlid.");
  const sizes = sourcePartSizes(source.bytes);
  const chunks: Blob[] = [];
  for (const [index, expectedSize] of sizes.entries()) {
    const { data, error } = await account.client.storage.from(BUCKET).download(sourcePath(account.id, projectId, source.id, index));
    if (error || data?.size !== expectedSize) throw new Error("No s’ha pogut recuperar el GTFS original complet.");
    chunks.push(data);
  }
  return new File(chunks, source.name, { type: "application/zip" });
}

export async function storeCloudProject(
  account: CloudAccount, id: string, previous: CloudProject | null, title: string, snapshot: object, source: SourceInfo | null, folderId: string | null = null,
) {
  const fields = { snapshot, source };
  const table = account.client.from("emma_projects");
  const query = previous
    ? table.update(fields).eq("id", id).eq("user_id", account.id).eq("updated_at", previous.updated_at)
    : table.insert({ id, user_id: account.id, folder_id: folderId, title: title.trim().slice(0, 200) || "Horari sense títol", ...fields });
  const { data, error } = await query.select("id,updated_at").maybeSingle();
  if (error) throw new Error(`No s’ha pogut desar el projecte: ${error.message}`);
  if (!data) throw new Error("Aquest projecte s’ha modificat en una altra sessió. Obre’n la versió desada abans de continuar.");
  return data as CloudProject;
}

async function listCloudProjects(account: CloudAccount) {
  const projects: WorkspaceProject[] = [];
  const batchSize = 100;
  for (let offset = 0; ; offset += batchSize) {
    const { data, error } = await account.client.from("emma_projects").select("id,title,custom_title,updated_at,source,folder_id")
      .eq("user_id", account.id).order("updated_at", { ascending: false }).order("id").range(offset, offset + batchSize - 1);
    if (error) throw new Error(`No s’han pogut carregar els projectes: ${error.message}`);
    for (const { id, title, custom_title, updated_at, source, folder_id } of data) {
      projects.push({ id, title: custom_title || title, updated_at, source, folderId: folder_id });
    }
    if (data.length < batchSize) return projects;
  }
}

export async function readCloudProject(account: CloudAccount, id: string) {
  const { data, error } = await account.client.from("emma_projects").select("id,updated_at,title,custom_title,source,snapshot,folder_id")
    .eq("id", id).eq("user_id", account.id).single();
  if (error) throw new Error(`No s’ha pogut obrir aquest projecte: ${error.message}`);
  return { ...data, title: data.custom_title || data.title, folderId: data.folder_id } as WorkspaceProject & { snapshot: unknown };
}

export async function listCloudFolders(account: CloudAccount) {
  const folders: WorkspaceFolder[] = [];
  const batchSize = 100;
  for (let offset = 0; ; offset += batchSize) {
    const { data, error } = await account.client.from("emma_folders").select("id,name,parent_id")
      .eq("user_id", account.id).order("name").order("id").range(offset, offset + batchSize - 1);
    if (error) throw new Error("No s’han pogut carregar les carpetes.");
    for (const { id, name, parent_id } of data) folders.push({ id, name, parentId: parent_id });
    if (data.length < batchSize) return folders;
  }
}

export async function cloudLibrary(account: CloudAccount) {
  const [folders, projects] = await Promise.all([listCloudFolders(account), listCloudProjects(account)]);
  return { folders, projects };
}

export async function writeCloudFolder(account: CloudAccount, name: string, id?: string, parentId: string | null = null) {
  const table = account.client.from("emma_folders");
  const fields = { name: name.trim() };
  const result = await (id ? table.update(fields).eq("id", id).eq("user_id", account.id)
    : table.insert({ user_id: account.id, parent_id: parentId, ...fields })).select("id").single();
  if (result.error) {
    if (result.error.code === "23505") throw new Error("Ja tens una carpeta amb aquest nom.");
    throw new Error("No s’ha pogut desar la carpeta.");
  }
}

export async function moveCloudFolder(account: CloudAccount, id: string, parentId: string | null) {
  const { error } = await account.client.from("emma_folders").update({ parent_id: parentId })
    .eq("id", id).eq("user_id", account.id).select("id").single();
  if (error?.code === "23514") throw new Error("No pots moure una carpeta dins d’ella mateixa ni d’una subcarpeta seva.");
  if (error?.code === "23503") throw new Error("La carpeta de destinació no està disponible.");
  if (error) throw new Error("No s’ha pogut moure la carpeta. Torna-ho a provar.");
}

export async function removeCloudFolder(account: CloudAccount, id: string) {
  const { error } = await account.client.from("emma_folders").delete().eq("id", id).eq("user_id", account.id).select("id").single();
  if (error) throw new Error("No s’ha pogut eliminar la carpeta.");
}

export async function editCloudProject(account: CloudAccount, project: WorkspaceProject, change: { title: string } | { folderId: string | null } | "delete") {
  const table = account.client.from("emma_projects");
  if (change !== "delete") {
    const fields = "title" in change ? { custom_title: change.title.trim() } : { folder_id: change.folderId };
    const { error } = await table.update(fields).eq("id", project.id).eq("user_id", account.id).select("id").single();
    if (error) throw new Error("No s’ha pogut actualitzar el projecte.");
    return;
  }
  const { data, error } = await table.delete().eq("id", project.id).eq("user_id", account.id).select("source").single();
  if (error) throw new Error("No s’ha pogut eliminar el projecte.");
  if (data.source) {
    const source = data.source as SourceInfo;
    const keys = sourcePartSizes(source.bytes).map((_, index) => sourcePath(account.id, project.id, source.id, index));
    const { error: storageError } = await account.client.storage.from(BUCKET).remove(keys);
    if (storageError) return "El projecte s’ha eliminat, però no s’ha pogut retirar el GTFS original. Contacta amb suport.";
  }
}
