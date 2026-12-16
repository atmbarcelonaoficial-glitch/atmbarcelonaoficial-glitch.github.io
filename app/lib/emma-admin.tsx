"use client";

import { useEffect, useState, type ReactNode } from "react";
import type { CloudAccount, WorkspaceFolder } from "./emma-cloud";
import type { EmmaAccount } from "./emma-auth";
import { demoAdminMembers, demoAdminProject, demoAdminWorkspace } from "./emma-admin-demo";
import { EmmaFolderGrid, EmmaIcon, EmmaInfoHeading, EmmaProfileHeading, EmmaProjectGrid, normalizeLibrarySearch } from "./emma-workspace";

export type AdminMember = { id: string; email: string; name: string; created_at: string; project_count: number };
type Project = { id: string; title: string; updated_at: string; folder_id: string | null };
export type AdminWorkspace = { folders: WorkspaceFolder[]; projects: Project[] };
export type AdminPreview = { title: string; snapshot: unknown };
const usersPerPage = 25;
const projectsPerPage = 50;
const memberSince = new Intl.DateTimeFormat("ca-ES", { dateStyle: "long", timeZone: "Europe/Madrid" });

export async function checkEmmaAdmin(account: CloudAccount) {
  const { data, error } = await account.client.rpc("emma_admin_status");
  return !error && data === true;
}

function memberLabel(member: AdminMember) {
  return member.name || member.email || "Usuari";
}

function EmmaMemberDetails({ member }: { member: AdminMember }) {
  const registration = new Date(member.created_at);
  return <dl className="emma-admin-member-details">
    <div><dt>Correu electrònic</dt><dd>{member.email || "No disponible"}</dd></div>
    <div><dt>Usuari des de</dt><dd>{Number.isFinite(registration.getTime())
      ? <time dateTime={member.created_at}>{memberSince.format(registration)}</time> : "No disponible"}</dd></div>
    <div><dt>Projectes desats</dt><dd>{member.project_count}</dd></div>
  </dl>;
}

export function EmmaSupportIndicator({ member, onExit }: { member: AdminMember; onExit: () => void }) {
  return <button className="emma-support-indicator" type="button" onClick={onExit}
    aria-label={`Estàs navegant com a: ${memberLabel(member)}. Surt del mode de suport`}>
    <span className="emma-support-indicator-icon"><EmmaIcon name="user" /></span>
    <span className="emma-support-indicator-text"><span>Estàs navegant com a:</span><strong>{memberLabel(member)}</strong>
      <small>Només lectura</small></span>
    <span className="emma-support-indicator-exit">Surt</span>
  </button>;
}

export function EmmaSupportedProfile({ member }: { member: AdminMember }) {
  return <section className="emma-info-page" aria-label="El meu compte">
    <EmmaProfileHeading name={member.name} description="Consulta les dades del compte en mode de suport." />
    <section className="emma-profile-card">
      <h2>Dades personals</h2>
      <div className="emma-settings-form"><label>Nom<input readOnly value={member.name || "No disponible"} /></label></div>
      <EmmaMemberDetails member={member} />
    </section>
  </section>;
}

export function EmmaAdmin({ account, member, onMember, onSupport }: {
  account: EmmaAccount; member: AdminMember | null; onMember: (member: AdminMember | null) => void; onSupport: (member: AdminMember) => void;
}) {
  const demo = "demo" in account;
  const [filter, setFilter] = useState("");
  const [query, setQuery] = useState("");
  const [usersPage, setUsersPage] = useState(0);
  const [members, setMembers] = useState<AdminMember[] | null>(null);
  const [failure, setFailure] = useState("");

  useEffect(() => {
    let active = true;
    const request = async () => {
      try {
        if ("demo" in account) {
          if (active) setMembers(demoAdminMembers(query, usersPage * usersPerPage, usersPerPage));
          return;
        }
        const { data, error } = await account.client.rpc("emma_admin_read", {
          kind: "users", query, page_offset: usersPage * usersPerPage,
        });
        if (error || !Array.isArray(data?.users)) throw new Error();
        if (active) setMembers(data.users as AdminMember[]);
      } catch {
        if (active) setFailure("No s’han pogut carregar els usuaris. Comprova que la sessió conserva els permisos d’administració.");
      }
    };
    void request();
    return () => { active = false; };
  }, [account, usersPage, query]);

  const memberName = member ? memberLabel(member) : "";

  return <section className="emma-info-page emma-admin-page" aria-label="Administració">
    <EmmaInfoHeading label="ADMINISTRACIÓ" title="Panell d’Emma" description="Consulta els comptes i els horaris desats per donar suport." />
    {demo && <p className="emma-demo-notice"><b>Demo local.</b> Els usuaris i els projectes són ficticis. No es consulta ni es modifica cap compte real.</p>}
    {failure && <p role="alert" className="emma-inline-error">{failure}</p>}
    {member ? <>
      <button type="button" className="emma-ui-plain emma-admin-back" onClick={() => { onMember(null); setFailure(""); }}>
        <span aria-hidden="true">←</span> Torna als usuaris
      </button>
      <section className="emma-profile-card emma-admin-member" aria-labelledby="emma-admin-member-name">
        <div className="emma-admin-member-heading">
          <span className="emma-profile-avatar" aria-hidden="true">{memberName.slice(0, 1).toUpperCase()}</span>
          <h2 id="emma-admin-member-name">{memberName}</h2>
        </div>
        <EmmaMemberDetails member={member} />
        <button type="button" className="emma-ui-primary" onClick={() => onSupport(member)}>
          <EmmaIcon name="user" /> Navega com aquest usuari
        </button>
      </section>
    </> : <>
      <form className="emma-admin-search" onSubmit={(event) => {
        event.preventDefault();
        if (query === filter.trim() && usersPage === 0) return;
        setMembers(null); setFailure(""); setQuery(filter.trim()); setUsersPage(0);
      }}>
        <label className="emma-project-search"><EmmaIcon name="search" /><input value={filter} maxLength={120} type="search"
          onChange={(event) => setFilter(event.target.value)} aria-label="Cerca per nom o correu" placeholder="Cerca per nom o correu" /></label>
        <button className="emma-ui-plain" type="submit">Cerca</button>
      </form>
      {members ? <>
        {members.length ? <ul className="emma-admin-list">{members.map((user) => <li key={user.id}>
          <button type="button" className="emma-admin-row" onClick={() => {
            setFailure(""); onMember(user);
          }}>
            <EmmaIcon name="user" /><span><b>{user.name || user.email || "Usuari"}</b><small>{user.name ? user.email : new Date(user.created_at).toLocaleDateString("ca-ES")}</small></span>
            <span className="emma-admin-meta">{user.project_count} {user.project_count === 1 ? "projecte" : "projectes"}</span>
          </button>
        </li>)}</ul> : <p>No s’han trobat usuaris.</p>}
        <div className="emma-form-actions">
          <button type="button" className="emma-ui-plain" disabled={usersPage === 0}
            onClick={() => { setMembers(null); setFailure(""); setUsersPage(usersPage - 1); }}>Anterior</button>
          <button type="button" className="emma-ui-plain" disabled={members.length < usersPerPage}
            onClick={() => { setMembers(null); setFailure(""); setUsersPage(usersPage + 1); }}>Següent</button>
        </div>
      </> : !failure && <p role="status">Carregant els usuaris…</p>}
    </>}
  </section>;
}

export function EmmaSupportWorkspace({ account, member, renderProject }: {
  account: EmmaAccount; member: AdminMember; renderProject: (snapshot: unknown) => ReactNode;
}) {
  const [workspace, setWorkspace] = useState<AdminWorkspace | null>(null);
  const [folder, setFolder] = useState<WorkspaceFolder | null>(null);
  const [project, setProject] = useState<AdminPreview | null>(null);
  const [query, setQuery] = useState("");
  const [pending, setPending] = useState(false);
  const [failure, setFailure] = useState("");

  useEffect(() => {
    let active = true;
    const request = async () => {
      const projects = new Map<string, Project>();
      for (let offset = 0; active && offset <= 100_000; offset += projectsPerPage) {
        let page: AdminWorkspace;
        if ("demo" in account) page = demoAdminWorkspace(member.id, offset, projectsPerPage);
        else {
          const { data, error } = await account.client.rpc("emma_admin_read", {
            kind: "workspace", target_user: member.id, page_offset: offset,
          });
          if (error || !Array.isArray(data?.projects) || !Array.isArray(data?.folders)) throw new Error();
          page = data as AdminWorkspace;
        }
        if (!active) return;
        for (const item of page.projects) projects.set(item.id, item);
        if (page.projects.length < projectsPerPage) {
          setWorkspace({ folders: page.folders, projects: [...projects.values()] });
          return;
        }
      }
      if (active) throw new Error();
    };
    void request().catch(() => { if (active) setFailure("No s’ha pogut carregar l’espai d’aquest usuari. Surt del mode de suport i torna-hi a entrar."); });
    return () => { active = false; };
  }, [account, member.id]);

  async function open(item: Project) {
    if (pending) return;
    setPending(true);
    setFailure("");
    try {
      if ("demo" in account) setProject(demoAdminProject(member.id, item.id));
      else {
        const { data, error } = await account.client.rpc("emma_admin_read", {
          kind: "project", target_user: member.id, target_project: item.id,
        });
        if (error || typeof data?.title !== "string" || !data.snapshot) throw new Error();
        setProject(data as AdminPreview);
      }
    } catch { setFailure("No s’ha pogut obrir el projecte en mode de consulta."); }
    finally { setPending(false); }
  }

  function chooseFolder(next: WorkspaceFolder | null) {
    setFolder(next); setQuery(""); setFailure("");
  }

  const search = normalizeLibrarySearch(query);
  const folders = (workspace?.folders ?? []).filter((item) => normalizeLibrarySearch(item.name).includes(search));
  const projects = (workspace?.projects ?? []).filter((item) => item.folder_id === (folder?.id ?? null)
    && normalizeLibrarySearch(item.title).includes(search));
  const placeholder = folder ? "Cerca en aquesta carpeta" : "Cerca carpetes i projectes";

  return <div className="emma-library"><section className="emma-library-main" aria-label={`Espai de suport: ${memberLabel(member)}`}>
    {failure && <p role="alert" className="emma-inline-error">{failure}</p>}
    {pending && <p role="status">Obrint el projecte…</p>}
    {project ? <>
      <button type="button" className="emma-ui-plain emma-admin-back" onClick={() => setProject(null)}>
        <span aria-hidden="true">←</span> {folder ? "Torna a la carpeta" : "Torna als projectes"}
      </button>
      <header className="emma-library-header"><h1>{project.title}</h1></header>
      {renderProject(project.snapshot)}
    </> : <>
      {folder && <button className="emma-ui-plain emma-admin-back" type="button" disabled={pending} onClick={() => chooseFolder(null)}>
        <span aria-hidden="true">←</span> Torna als projectes
      </button>}
      <header className="emma-library-header"><h1>{folder?.name || "Els meus projectes"}</h1></header>
      {workspace ? <>
        <div className="emma-library-toolbar">
          <label className="emma-project-search"><EmmaIcon name="search" /><input aria-label={placeholder} placeholder={placeholder} type="search"
            value={query} onChange={(event) => setQuery(event.target.value)} /></label>
        </div>
        {!folder && <section className="emma-library-section" aria-labelledby="emma-admin-folders">
          <div className="emma-library-section-head"><h2 id="emma-admin-folders">Carpetes</h2></div>
          {folders.length ? <EmmaFolderGrid folders={folders} onOpen={(item) => { if (!pending) chooseFolder(item); }} />
            : <p className="emma-library-empty">{search ? "Cap carpeta no coincideix amb la cerca." : "No hi ha carpetes."}</p>}
        </section>}
        <section className="emma-library-section" aria-labelledby="emma-admin-projects">
          <div className="emma-library-section-head"><h2 id="emma-admin-projects">Projectes</h2></div>
          {projects.length ? <EmmaProjectGrid projects={projects} onOpen={open} disabled={pending} />
            : <p className="emma-library-empty">{search ? "Cap projecte no coincideix amb la cerca."
              : folder ? "Aquesta carpeta és buida." : "No hi ha projectes en aquesta vista."}</p>}
        </section>
      </> : !failure && <p role="status">Carregant els projectes…</p>}
    </>}
  </section></div>;
}
