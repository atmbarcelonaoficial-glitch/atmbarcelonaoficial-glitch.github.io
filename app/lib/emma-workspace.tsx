"use client";

import { Fragment, useEffect, useRef, useState, type FormEvent, type HTMLAttributes, type ReactNode } from "react";
import {
  changeDemoPassword, demoLibrary, editDemoProject, moveDemoFolder, removeDemoFolder, renameDemoAccount, writeDemoFolder,
  type DemoAccount, type LocalWorkspace,
} from "./emma-demo";
import { cloudLibrary, editCloudProject, listCloudFolders, moveCloudFolder, removeCloudFolder, writeCloudFolder, type CloudAccount, type WorkspaceFolder, type WorkspaceProject } from "./emma-cloud";
import { canMoveFolder, folderTrail } from "./emma-folders";

export type FolderScope = string | null;
type ProjectWorkspace = CloudAccount | LocalWorkspace;
type IconName = "folder" | "folder-solid" | "file" | "download" | "search" | "plus" | "grid" | "more" | "user" | "ghost" | "help" | "about" | "logout" | "trash";
const paths: Record<IconName, ReactNode> = {
  folder: <path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2Z" />,
  "folder-solid": <path fill="currentColor" stroke="none" d="M2 7a2 2 0 0 1 2-2h5l2 2h9a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2Z" />,
  file: <><path d="M7 3h7l4 4v14H6V4a1 1 0 0 1 1-1Z" /><path d="M14 3v5h4M9 13h6m-6 4h6" /></>,
  download: <path d="M12 4v12m-4-4 4 4 4-4M4 16v3a1 1 0 0 0 1 1h14a1 1 0 0 0 1-1v-3" />,
  search: <><circle cx="10.5" cy="10.5" r="5.5" /><path d="m15 15 4 4" /></>,
  plus: <path d="M12 5v14M5 12h14" />,
  grid: <path d="M4 4h6v6H4zM14 4h6v6h-6zM4 14h6v6H4zM14 14h6v6h-6z" />,
  more: <g fill="currentColor" stroke="none"><circle cx="12" cy="6" r="1.5" /><circle cx="12" cy="12" r="1.5" /><circle cx="12" cy="18" r="1.5" /></g>,
  user: <><circle cx="12" cy="8" r="3" /><path d="M5 21v-2a7 7 0 0 1 14 0v2" /></>,
  ghost: <><path d="M4.5 11a7.5 7.5 0 0 1 15 0v8l-2.5 1-2.5-2-2.5 2-2.5-2L7 20l-2.5-1Z" /><path d="M9 11h.01m5.99 0h.01" /></>,
  help: <><circle cx="12" cy="12" r="9" /><path d="M9.3 9a2.8 2.8 0 1 1 4.7 2c-1.1.8-2 1.3-2 3m0 2.8h.01" /></>,
  about: <><circle cx="12" cy="12" r="9" /><path d="M12 11v5m0-8.5h.01" /></>,
  logout: <><path d="M11 4H5v16h6M10 12h10m-3-3 3 3-3 3" /></>,
  trash: <path d="M4 7h16M9 7V4h6v3m3 0-1 13H7L6 7m4 4v5m4-5v5" />,
};

export function EmmaIcon({ name }: { name: IconName }) {
  return <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{paths[name]}</svg>;
}

function message(error: unknown) {
  return error instanceof Error ? error.message : "No s’ha pogut completar l’operació.";
}

export function EmmaPanel({ title, children, onClose, busy = false }: { title: string; children: ReactNode; onClose: () => void; busy?: boolean }) {
  return <div className="modal-backdrop" onMouseDown={() => { if (!busy) onClose(); }} role="presentation">
    <section className="emma-workspace-dialog" role="dialog" aria-modal="true" aria-label={title} onMouseDown={(event) => event.stopPropagation()}
      onKeyDown={(event) => { if (event.key === "Escape" && !busy) onClose(); }}>
      <header><h2>{title}</h2><button className="emma-ui-plain" type="button" aria-label="Tanca" disabled={busy} onClick={onClose}>×</button></header>
      {children}
    </section>
  </div>;
}

type MoveAction = { kind: "move-folder"; folder: WorkspaceFolder } | { kind: "move-project"; project: WorkspaceProject };
type Action = { kind: "new-folder" } | { kind: "rename-folder"; folder: WorkspaceFolder } | { kind: "delete-folder"; folder: WorkspaceFolder }
  | { kind: "rename-project"; project: WorkspaceProject } | { kind: "delete-project"; project: WorkspaceProject } | MoveAction;
const titles: Record<Action["kind"], string> = {
  "new-folder": "Nova carpeta", "rename-folder": "Canvia el nom de la carpeta", "move-folder": "Mou la carpeta", "delete-folder": "Elimina la carpeta",
  "rename-project": "Canvia el nom del projecte", "move-project": "Mou el projecte", "delete-project": "Elimina el projecte",
};
type ItemDrag = Pick<HTMLAttributes<HTMLButtonElement>, "onPointerDown" | "onPointerMove" | "onPointerUp" | "onPointerCancel" | "onLostPointerCapture" | "onClickCapture"> & { "data-move-source": boolean };
type ItemDrop = { "data-folder-drop-target": string; "data-drop-active": boolean };
type PointerMove = { item: MoveAction; pointerId: number; x: number; y: number; active: boolean };
function currentParent(item: MoveAction) { return item.kind === "move-folder" ? item.folder.parentId ?? null : item.project.folderId; }

export function normalizeLibrarySearch(value: string) {
  return value.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().trim();
}

export function EmmaFolderGrid<T extends WorkspaceFolder>({ folders, onOpen, renderActions, dragItem, dropItem, draggingId, disabled }: {
  folders: T[]; onOpen: (folder: T) => void; renderActions?: (folder: T) => ReactNode;
  dragItem?: (folder: T) => ItemDrag; dropItem?: (folder: T) => ItemDrop; draggingId?: string; disabled?: boolean;
}) {
  return <ul className="emma-library-grid">{folders.map((item) => <li className="emma-folder-card" key={item.id} data-dragging={draggingId === item.id || undefined} {...dropItem?.(item)}>
    <button className="emma-folder-open" type="button" aria-label={`Obre la carpeta ${item.name}`} title={item.name} disabled={disabled} onClick={() => onOpen(item)} {...dragItem?.(item)}>
      <EmmaIcon name="folder-solid" /><span>{item.name}</span>
    </button>
    {renderActions?.(item)}
  </li>)}</ul>;
}

export function EmmaProjectGrid<T extends { id: string; title: string; updated_at: string }>({ projects, onOpen, subtitle, renderActions, disabled, dragItem, draggingId }: {
  projects: T[]; onOpen: (project: T) => void; subtitle?: (project: T) => string; renderActions?: (project: T) => ReactNode; disabled?: boolean;
  dragItem?: (project: T) => ItemDrag; draggingId?: string;
}) {
  return <ul className="emma-library-grid">{projects.map((item) => {
    const detail = subtitle?.(item);
    return <li className="emma-project-card-local" key={item.id} data-dragging={draggingId === item.id || undefined}>
      <button className="emma-project-open" type="button" aria-label={`Obre ${item.title}`} title={item.title} disabled={disabled} onClick={() => onOpen(item)} {...dragItem?.(item)}>
        <span className="emma-file-mark"><EmmaIcon name="file" /></span>
        <span><b>{item.title}</b>{detail && <small title={detail}>{detail}</small>}
          <time dateTime={item.updated_at}>{new Date(item.updated_at).toLocaleDateString("ca-ES")}</time>
        </span>
      </button>
      {renderActions?.(item)}
    </li>;
  })}</ul>;
}

function loadLibrary(account: ProjectWorkspace) {
  return "demo" in account ? demoLibrary(account) : cloudLibrary(account);
}

export function EmmaSaveProject({ account, suggestedName, suggestedFolder, saving, error, onSave, onClose }: {
  account: ProjectWorkspace; suggestedName: string; suggestedFolder: FolderScope; saving: boolean; error: string;
  onSave: (name: string, folder: FolderScope) => void; onClose: () => void;
}) {
  const [name, setName] = useState(suggestedName);
  const [folder, setFolder] = useState(suggestedFolder ?? "");
  const [folders, setFolders] = useState<WorkspaceFolder[] | null>(null);
  const [folderError, setFolderError] = useState("");

  useEffect(() => {
    let active = true;
    const request = "demo" in account ? demoLibrary(account).then((value) => value.folders) : listCloudFolders(account);
    request.then((value) => {
      if (!active) return;
      setFolders(value);
      setFolder((current) => value.some((entry) => entry.id === current) ? current : "");
    }, () => {
      if (!active) return;
      setFolders([]);
      setFolder("");
      setFolderError("No s’han pogut carregar les carpetes. Pots desar a la vista principal.");
    });
    return () => { active = false; };
  }, [account]);

  const byId = new Map(folders?.map((item) => [item.id, item]));
  return <EmmaPanel title="Desa el projecte" busy={saving} onClose={onClose}>
    <form className="emma-settings-form" onSubmit={(event) => {
      event.preventDefault();
      if (!saving && folders && name.trim()) onSave(name.trim(), folder || null);
    }}>
      <label>Nom del projecte<input autoFocus required maxLength={100} disabled={saving} value={name} onChange={(event) => setName(event.target.value)} /></label>
      <label>Carpeta<select value={folder} disabled={saving || !folders} onChange={(event) => setFolder(event.target.value)}>
        <option value="">{folders ? "Els meus projectes (sense carpeta)" : "Carregant carpetes…"}</option>
        {folders?.map((item) => <option value={item.id} key={item.id}>{(folderTrail(byId, item.id) || [item]).map((part) => part.name).join(" / ")}</option>)}
      </select></label>
      {folderError && <p className="emma-profile-note" role="status">{folderError}</p>}
      {error && <p className="emma-inline-error" role="alert">{error}</p>}
      <div className="emma-form-actions">
        <button type="button" className="emma-ui-plain" disabled={saving} onClick={onClose}>Cancel·la</button>
        <button type="submit" className="emma-ui-primary" disabled={saving || !folders || !name.trim()}>{saving ? "Desant…" : "Desa"}</button>
      </div>
    </form>
  </EmmaPanel>;
}

export function EmmaLibrary({ account, scope, onScope, onNew, onOpen, onDelete, onBackToEditor, busy, error }: {
  account: ProjectWorkspace; scope: FolderScope; onScope: (scope: FolderScope) => void; onNew: () => void; onBackToEditor?: () => void;
  onOpen: (project: WorkspaceProject) => void; onDelete: (id: string) => void; busy: boolean; error: string;
}) {
  const [data, setData] = useState<Awaited<ReturnType<typeof loadLibrary>> | null>(null);
  const [failure, setFailure] = useState("");
  const [query, setQuery] = useState("");
  const [action, setAction] = useState<Action | null>(null);
  const [menu, setMenu] = useState("");
  const [draft, setDraft] = useState("");
  const [actionError, setActionError] = useState("");
  const [working, setWorking] = useState(false);
  const [moveNotice, setMoveNotice] = useState("");
  const dragSource = useRef<PointerMove | null>(null);
  const cancelDragClick = useRef(false);
  const libraryRef = useRef<HTMLDivElement>(null);
  const [dragging, setDragging] = useState<MoveAction | null>(null);
  const [dropTarget, setDropTarget] = useState<{ id: FolderScope } | null>(null);

  useEffect(() => {
    let active = true;
    loadLibrary(account).then((value) => { if (active) { setData(value); setFailure(""); } },
      (error) => { if (active) setFailure(message(error)); });
    return () => { active = false; };
  }, [account]);

  const byId = new Map(data?.folders.map((item) => [item.id, item]));
  const folder = scope === null ? undefined : byId.get(scope);
  const folderPath = folder ? folderTrail(byId, folder.id) || [folder] : [];
  const scopeId = folder?.id ?? null;
  const search = normalizeLibrarySearch(query);
  const children = (data?.folders || []).filter((item) => (item.parentId ?? null) === scopeId);
  const folders = children.filter((item) => normalizeLibrarySearch(item.name).includes(search));
  const projects = (data?.projects || []).filter((item) => item.folderId === scopeId
    && normalizeLibrarySearch(`${item.title} ${item.source?.name ?? ""}`).includes(search));
  const blocked = working || busy;
  const moveAction = action?.kind === "move-folder" || action?.kind === "move-project" ? action : null;
  const deleting = action?.kind === "delete-folder" || action?.kind === "delete-project";

  function chooseScope(next: FolderScope) { onScope(next); setQuery(""); setMenu(""); setMoveNotice(""); }

  function isMoveAllowed(item: MoveAction, target: FolderScope) {
    if (target === currentParent(item)) return false;
    return item.kind === "move-folder" ? canMoveFolder(byId, item.folder.id, target) : target === null || byId.has(target);
  }

  function folderLabel(item: WorkspaceFolder) {
    return (folderTrail(byId, item.id) || [item]).map((part) => part.name).join(" / ");
  }

  async function moveItem(item: MoveAction, target: FolderScope) {
    if (!isMoveAllowed(item, target)) throw new Error("Tria una altra carpeta de destinació.");
    if (item.kind === "move-folder") {
      if ("demo" in account) await moveDemoFolder(account, item.folder.id, target);
      else await moveCloudFolder(account, item.folder.id, target);
    } else if ("demo" in account) await editDemoProject(account, item.project.id, { folderId: target });
    else await editCloudProject(account, item.project, { folderId: target });
    const destination = target === null ? "Els meus projectes" : byId.get(target)?.name;
    const name = item.kind === "move-folder" ? item.folder.name : item.project.title;
    setMoveNotice(`S’ha mogut «${name}» a «${destination}».`);
  }

  async function refreshLibrary() {
    try { setData(await loadLibrary(account)); }
    catch { setFailure("S’ha aplicat el canvi, però no s’ha pogut actualitzar la llista. Torna a obrir els projectes."); }
  }

  function endDrag() { dragSource.current = null; setDragging(null); setDropTarget(null); }

  function targetAt(x: number, y: number, item: MoveAction): FolderScope | undefined {
    const target = document.elementFromPoint(x, y)?.closest<HTMLElement>("[data-folder-drop-target]");
    if (!target || !libraryRef.current?.contains(target)) return undefined;
    const id = target.dataset.folderDropTarget || null;
    return isMoveAllowed(item, id) ? id : undefined;
  }

  async function dropItem(item: MoveAction, target: FolderScope) {
    if (blocked || !isMoveAllowed(item, target)) return;
    setWorking(true);
    setFailure("");
    setMoveNotice("");
    try { await moveItem(item, target); await refreshLibrary(); }
    catch (error) { setFailure(message(error)); }
    finally { setWorking(false); }
  }

  function sourceEvents(item: MoveAction): ItemDrag {
    return {
      "data-move-source": !blocked,
      onPointerDown(event) {
        cancelDragClick.current = false;
        // Keep touch scrolling native. The action menu works with touch and keyboard.
        if (blocked || !event.isPrimary || event.button !== 0 || event.pointerType === "touch") return;
        dragSource.current = { item, pointerId: event.pointerId, x: event.clientX, y: event.clientY, active: false };
        event.currentTarget.setPointerCapture(event.pointerId);
      },
      onPointerMove(event) {
        const drag = dragSource.current;
        if (!drag || drag.pointerId !== event.pointerId) return;
        if (!drag.active) {
          if (Math.hypot(event.clientX - drag.x, event.clientY - drag.y) < 6) return;
          drag.active = true;
          cancelDragClick.current = true;
          setDragging(drag.item);
          setMenu("");
        }
        const target = targetAt(event.clientX, event.clientY, drag.item);
        setDropTarget((previous) => previous?.id === target ? previous : target === undefined ? null : { id: target });
      },
      onPointerUp(event) {
        const drag = dragSource.current;
        if (!drag || drag.pointerId !== event.pointerId) return;
        const target = drag.active ? targetAt(event.clientX, event.clientY, drag.item) : undefined;
        endDrag();
        if (target !== undefined) void dropItem(drag.item, target);
      },
      onPointerCancel: endDrag,
      onLostPointerCapture: endDrag,
      onClickCapture(event) {
        if (cancelDragClick.current && event.detail > 0) {
          event.preventDefault();
          event.stopPropagation();
        }
        cancelDragClick.current = false;
      },
    };
  }

  function targetEvents(target: FolderScope): ItemDrop {
    return { "data-folder-drop-target": target ?? "", "data-drop-active": dropTarget?.id === target };
  }

  function show(next: Action) {
    setMenu("");
    setMoveNotice("");
    setAction(next);
    setActionError("");
    setDraft(next.kind === "move-folder" || next.kind === "move-project" ? currentParent(next) ?? ""
      : "folder" in next ? next.folder.name : "project" in next ? next.project.title : "");
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!action || working) return;
    setWorking(true);
    setActionError("");
    setFailure("");
    try {
      switch (action.kind) {
        case "new-folder":
        case "rename-folder": {
          const id = action.kind === "rename-folder" ? action.folder.id : undefined;
          if ("demo" in account) await writeDemoFolder(account, draft, id, scopeId);
          else await writeCloudFolder(account, draft, id, scopeId);
          setQuery("");
          break;
        }
        case "delete-folder":
          if ("demo" in account) await removeDemoFolder(account, action.folder.id);
          else await removeCloudFolder(account, action.folder.id);
          if (scope === action.folder.id) chooseScope(null);
          break;
        case "move-folder":
        case "move-project":
          await moveItem(action, draft || null);
          break;
        case "rename-project":
        case "delete-project": {
          const change = action.kind === "rename-project" ? { title: draft } : "delete";
          if ("demo" in account) await editDemoProject(account, action.project.id, change);
          else {
            const warning = await editCloudProject(account, action.project, change);
            if (warning) setFailure(warning);
          }
          if (action.kind === "delete-project") onDelete(action.project.id);
          break;
        }
      }
      setAction(null);
      await refreshLibrary();
    } catch (error) { setActionError(message(error)); }
    finally { setWorking(false); }
  }

  return <>
    <div ref={libraryRef} className="emma-library" data-moving-item={Boolean(dragging)} inert={Boolean(action) || busy} onClick={() => { if (menu) setMenu(""); }}
      onKeyDown={(event) => { if (event.key === "Escape") { setMenu(""); endDrag(); } }}>
      <section className="emma-library-main" aria-labelledby="emma-library-title">
        {folder && <nav className="emma-library-breadcrumb" aria-label="Ubicació dels projectes">
          <button type="button" disabled={blocked} onClick={() => chooseScope(null)} {...targetEvents(null)}>Els meus projectes</button>
          {folderPath.map((item) => <Fragment key={item.id}>
            <span aria-hidden="true">/</span>
            {item.id === scopeId ? <span aria-current="location">{item.name}</span>
              : <button type="button" disabled={blocked} onClick={() => chooseScope(item.id)} {...targetEvents(item.id)}>{item.name}</button>}
          </Fragment>)}
        </nav>}
        <header className="emma-library-header">
          <div>
            <h1 id="emma-library-title">{folder?.name || "Els meus projectes"}</h1>
            {!folder && <p>Crea un horari a partir d’un GTFS o continua un projecte desat.</p>}
          </div>
          <div className="emma-library-header-actions">
            {onBackToEditor && <button type="button" className="emma-ui-plain" onClick={onBackToEditor} disabled={blocked}>Torna a l’editor</button>}
            <button type="button" className="emma-ui-primary" onClick={onNew} disabled={!data || blocked}><EmmaIcon name="plus" /> Nou projecte</button>
          </div>
        </header>
        <div className="emma-library-toolbar">
          <label className="emma-project-search"><EmmaIcon name="search" /><input aria-label={folder ? "Cerca en aquesta carpeta" : "Cerca carpetes i projectes"}
            placeholder={folder ? "Cerca en aquesta carpeta" : "Cerca carpetes i projectes"} type="search" value={query} onChange={(event) => setQuery(event.target.value)} /></label>
        </div>
        {(failure || error) && <p className="emma-inline-error" role="alert">{failure || error}</p>}
        {moveNotice && <p className="emma-inline-success emma-library-move-notice" role="status">{moveNotice}</p>}
        {!data && !failure ? <p role="status">{busy ? "Obrint el projecte…" : "Carregant els projectes…"}</p> : null}
        {data && <section className="emma-library-section" aria-labelledby="emma-folders-title">
          <div className="emma-library-section-head">
            <h2 id="emma-folders-title">Carpetes</h2>
            {children.length > 0 && <button className="emma-ui-plain emma-folder-add" type="button" disabled={blocked} onClick={() => show({ kind: "new-folder" })}>
              <EmmaIcon name="plus" /> Nova carpeta
            </button>}
          </div>
          {folders.length > 0 ? <EmmaFolderGrid folders={folders} onOpen={(item) => chooseScope(item.id)} disabled={blocked}
            dragItem={(item) => sourceEvents({ kind: "move-folder", folder: item })} dropItem={(item) => targetEvents(item.id)}
            draggingId={dragging?.kind === "move-folder" ? dragging.folder.id : undefined} renderActions={(item) => <>
              <button className="emma-icon-button" type="button" aria-label={`Accions de la carpeta ${item.name}`} aria-expanded={menu === item.id} disabled={blocked}
                onClick={(event) => { event.stopPropagation(); setMenu(menu === item.id ? "" : item.id); }}><EmmaIcon name="more" /></button>
              {menu === item.id && <div className="emma-action-popover">
                <button onClick={() => show({ kind: "rename-folder", folder: item })}>Canvia el nom</button>
                <button onClick={() => show({ kind: "move-folder", folder: item })}>Mou a una carpeta</button>
                <button className="emma-danger-text" onClick={() => show({ kind: "delete-folder", folder: item })}>Elimina la carpeta</button>
              </div>}
          </>} /> : children.length === 0 ? <div className="emma-library-grid">
            <button className="emma-folder-create" type="button" disabled={blocked} onClick={() => show({ kind: "new-folder" })}><EmmaIcon name="plus" /> Crea una carpeta</button>
          </div> : <p className="emma-library-empty">Cap carpeta no coincideix amb la cerca.</p>}
        </section>}
        {data && <section className="emma-library-section" aria-labelledby="emma-projects-title">
          <div className="emma-library-section-head"><h2 id="emma-projects-title">Projectes</h2></div>
          {projects.length > 0 ? <EmmaProjectGrid projects={projects} onOpen={onOpen} subtitle={(item) => item.source?.name || "Edició manual"} disabled={blocked}
            dragItem={(item) => sourceEvents({ kind: "move-project", project: item })}
            draggingId={dragging?.kind === "move-project" ? dragging.project.id : undefined} renderActions={(item) => <>
              <button className="emma-icon-button" type="button" aria-label={`Accions de ${item.title}`} aria-expanded={menu === item.id} disabled={blocked}
                onClick={(event) => { event.stopPropagation(); setMenu(menu === item.id ? "" : item.id); }}><EmmaIcon name="more" /></button>
              {menu === item.id && <div className="emma-action-popover">
                <button onClick={() => show({ kind: "rename-project", project: item })}>Canvia el nom</button>
                <button onClick={() => show({ kind: "move-project", project: item })}>Mou a una carpeta</button>
                <button className="emma-danger-text" onClick={() => show({ kind: "delete-project", project: item })}>Elimina el projecte</button>
              </div>}
          </>} /> : <p className="emma-library-empty">{search ? "Cap projecte no coincideix amb la cerca."
            : folder ? "Encara no hi ha projectes en aquesta carpeta. Si en crees un aquí, es desarà a dins."
              : "Aquí trobaràs els horaris desats fora de les carpetes."}</p>}
        </section>}
      </section>
    </div>
    {busy && <div className="emma-library-progress" role="status">Obrint el projecte…</div>}
    {action && <EmmaPanel title={titles[action.kind]} busy={working} onClose={() => setAction(null)}>
      <form className="emma-settings-form" onSubmit={submit}>
        {deleting ? <p>{action.kind === "delete-folder"
          ? <>Eliminaràs <b>{action.folder.name}</b>. Els projectes i les subcarpetes que conté directament passaran a la vista principal d’«Els meus projectes».</>
          : <>Eliminaràs <b>{action.project.title}</b>, incloent-hi les edicions i el GTFS original. No es pot desfer.</>}</p>
          : moveAction ? <label>Destinació<select autoFocus value={draft} onChange={(event) => setDraft(event.target.value)}>
            <option value="">Els meus projectes</option>{data?.folders.filter((item) => moveAction.kind !== "move-folder" || canMoveFolder(byId, moveAction.folder.id, item.id))
              .map((item) => <option value={item.id} key={item.id}>{folderLabel(item)}</option>)}
          </select></label> : <label>Nom<input autoFocus required maxLength={100} value={draft} onChange={(event) => setDraft(event.target.value)} /></label>}
        {actionError && <p className="emma-inline-error" role="alert">{actionError}</p>}
        <div className="emma-form-actions">
          <button className="emma-ui-plain" type="button" disabled={working} onClick={() => setAction(null)}>Cancel·la</button>
          <button className={deleting ? "emma-ui-danger" : "emma-ui-primary"} type="submit" disabled={working || Boolean(moveAction && !isMoveAllowed(moveAction, draft || null))}>{working ? "Un moment…" : deleting ? "Elimina" : moveAction ? titles[moveAction.kind] : action.kind === "new-folder" ? "Crea la carpeta" : "Desa el nom"}</button>
        </div>
      </form>
    </EmmaPanel>}
  </>;
}

export function EmmaInfoHeading({ label, title, titleId, description, children }: {
  label: string; title: string; titleId?: string; description?: string; children?: ReactNode;
}) {
  return <header className="emma-library-header emma-info-heading">
    <div><p className="emma-workspace-kicker">{label}</p>
      <h1 id={titleId}>{title}</h1>
      {description && <p>{description}</p>}
    </div>
    {children}
  </header>;
}

export function EmmaProfileHeading({ name, description = "Gestiona el teu perfil i la manera com accedeixes a l’Emma." }: { name?: string; description?: string }) {
  const displayName = name?.trim();
  return <EmmaInfoHeading label="EL MEU COMPTE" title={displayName ? `Hola, ${displayName}` : "Hola!"}
    description={description}>
    {displayName && <span className="emma-profile-avatar" aria-hidden="true">{displayName.slice(0, 1).toUpperCase()}</span>}
  </EmmaInfoHeading>;
}

export function EmmaProfile({ account, onAccount }: { account: DemoAccount; onAccount: (account: DemoAccount) => void }) {
  const [name, setName] = useState(account.name);
  const [current, setCurrent] = useState("");
  const [password, setPassword] = useState("");
  const [repeat, setRepeat] = useState("");
  const [busy, setBusy] = useState("");
  const [feedback, setFeedback] = useState<{ section: string; text: string; error: boolean } | null>(null);

  async function run(section: string, operation: () => Promise<void>, success: string) {
    setFeedback(null);
    setBusy(section);
    try { await operation(); setFeedback({ section, text: success, error: false }); }
    catch (error) { setFeedback({ section, text: message(error), error: true }); }
    finally { setBusy(""); }
  }

  function notice(section: string) {
    return feedback?.section === section && <p role={feedback.error ? "alert" : "status"} className={feedback.error ? "emma-inline-error" : "emma-inline-success"}>{feedback.text}</p>;
  }
  return <div className="emma-info-page">
    <div className="emma-profile-body">
      <EmmaProfileHeading name={account.name} />
      <section className="emma-profile-card" aria-labelledby="emma-profile-title">
        <h2 id="emma-profile-title">Dades personals</h2>
        <form className="emma-settings-form" onSubmit={(event) => {
          event.preventDefault();
          void run("name", async () => { const updated = await renameDemoAccount(account, name); onAccount(updated); setName(updated.name); }, "Nom actualitzat.");
        }}>
          <label>Nom<input required autoComplete="name" value={name} onChange={(event) => setName(event.target.value)} maxLength={100} /></label>
          <label>Correu electrònic<input readOnly value={account.email} /></label>
          <p className="emma-profile-note">Mètode d’accés: {account.provider === "google" ? "Google (simulat)" : "Correu i contrasenya"}</p>
          {notice("name")}
          <div className="emma-form-actions"><button className="emma-ui-primary" disabled={Boolean(busy) || name.trim() === account.name}>Desa el nom</button></div>
        </form>
      </section>
      {account.provider === "email" ? <section className="emma-profile-card" aria-labelledby="emma-password-title">
        <h2 id="emma-password-title">Canvia la contrasenya</h2>
        <form className="emma-settings-form" onSubmit={(event) => {
          event.preventDefault();
          void run("password", async () => {
            if (password !== repeat) throw new Error("Les contrasenyes noves no coincideixen.");
            await changeDemoPassword(account, current, password);
            setCurrent(""); setPassword(""); setRepeat("");
          }, "Contrasenya canviada.");
        }}>
          <label>Contrasenya actual<input type="password" autoComplete="current-password" value={current} required onChange={(event) => setCurrent(event.target.value)} /></label>
          <label>Contrasenya nova<input type="password" autoComplete="new-password" value={password} required minLength={8} maxLength={128} onChange={(event) => setPassword(event.target.value)} /></label>
          <label>Repeteix la contrasenya nova<input type="password" autoComplete="new-password" value={repeat} required minLength={8} maxLength={128} onChange={(event) => setRepeat(event.target.value)} /></label>
          {notice("password")}
          <div className="emma-form-actions"><button className="emma-ui-primary" disabled={Boolean(busy)}>Canvia la contrasenya</button></div>
        </form>
      </section> : <section className="emma-profile-card"><h2>Accés amb Google</h2><p>Els comptes de Google no tenen una contrasenya pròpia a l’Emma.</p></section>}
    </div>
  </div>;
}
