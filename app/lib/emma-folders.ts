export type FolderNode = { id: string; parentId?: string | null };

export function folderTrail<T extends FolderNode>(folders: ReadonlyMap<string, T>, id: string | null) {
  const trail: T[] = [];
  const seen = new Set<string>();
  while (id !== null) {
    const folder = folders.get(id);
    if (!folder || seen.has(id)) return null;
    seen.add(id);
    trail.push(folder);
    id = folder.parentId ?? null;
  }
  return trail.reverse();
}

export function canMoveFolder(folders: ReadonlyMap<string, FolderNode>, id: string, parentId: string | null) {
  const trail = folderTrail(folders, parentId);
  return folders.has(id) && trail !== null && !trail.some((folder) => folder.id === id);
}
