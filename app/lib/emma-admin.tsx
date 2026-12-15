"use client";

import { useEffect, useState, type ReactNode } from "react";
import type { CloudAccount, WorkspaceFolder } from "./emma-cloud";
import { EmmaIcon, EmmaInfoHeading } from "./emma-workspace";

type Member = { id: string; email: string; name: string; created_at: string; project_count: number };
type Project = { id: string; title: string; updated_at: string; folder_id: string | null };
type Workspace = { folders: WorkspaceFolder[]; projects: Project[] };
type Preview = { title: string; snapshot: unknown };
const usersPerPage = 25;
const projectsPerPage = 50;

export async function checkEmmaAdmin(account: CloudAccount) {
  const { data, error } = await account.client.rpc("emma_admin_status");
  return !error && data === true;
}

export function EmmaAdmin({ account, renderProject }: { account: CloudAccount; renderProject: (snapshot: unknown) => ReactNode }) {
  const [filter, setFilter] = useState("");
  const [query, setQuery] = useState("");
  const [usersPage, setUsersPage] = useState(0);
  const [projectsPage, setProjectsPage] = useState(0);
  const [members, setMembers] = useState<Member[] | null>(null);
  const [member, setMember] = useState<Member | null>(null);
  const [workspace, setWorkspace] = useState<Workspace | null>(null);
  const [project, setProject] = useState<Preview | null>(null);
  const [pending, setPending] = useState(false);
  const [failure, setFailure] = useState("");

  useEffect(() => {
    let active = true;
    const request = async () => {
      try {
        const { data, error } = await account.client.rpc("emma_admin_read", {
          kind: "users", query, page_offset: usersPage * usersPerPage,
        });
        if (error || !Array.isArray(data?.users)) throw new Error();
        if (active) setMembers(data.users as Member[]);
      } catch {
        if (active) setFailure("No s’han pogut carregar els usuaris. Comprova que la sessió conserva els permisos d’administració.");
      }
    };
    void request();
    return () => { active = false; };
  }, [account, usersPage, query]);

  useEffect(() => {
    if (!member) return;
    let active = true;
    const request = async () => {
      try {
        const { data, error } = await account.client.rpc("emma_admin_read", {
          kind: "workspace", target_user: member.id, page_offset: projectsPage * projectsPerPage,
        });
        if (error || !Array.isArray(data?.projects) || !Array.isArray(data?.folders)) throw new Error();
        if (active) setWorkspace(data as Workspace);
      } catch {
        if (active) setFailure("No s’ha pogut obrir l’espai de suport d’aquest usuari.");
      }
    };
    void request();
    return () => { active = false; };
  }, [account, member, projectsPage]);

  const open = async (item: Project) => {
    if (!member || pending) return;
    setPending(true);
    setFailure("");
    try {
      const { data, error } = await account.client.rpc("emma_admin_read", {
        kind: "project", target_user: member.id, target_project: item.id,
      });
      if (error || typeof data?.title !== "string" || !data.snapshot) throw new Error();
      setProject(data as Preview);
    } catch { setFailure("No s’ha pogut obrir el projecte en mode de consulta."); }
    finally { setPending(false); }
  };

  const clearMember = () => { setProject(null); setMember(null); setWorkspace(null); setProjectsPage(0); setFailure(""); };

  return <section className="emma-info-page emma-admin-page" aria-label="Administració">
    <EmmaInfoHeading label="ADMINISTRACIÓ" title="Panell d’Emma" description="Consulta els comptes i els horaris desats per donar suport." />
    {failure && <p role="alert" className="emma-inline-error">{failure}</p>}
    {member ? <>
      <nav className="emma-library-breadcrumb" aria-label="Vista de suport">
        <button type="button" disabled={pending} onClick={clearMember}>Usuaris</button><span aria-hidden="true">/</span>
        {project ? <button type="button" onClick={() => setProject(null)}>{member.email || member.name || "Usuari"}</button>
          : <span aria-current="location">{member.email || member.name || "Usuari"}</span>}
        {project && <><span aria-hidden="true">/</span><span aria-current="location">{project.title}</span></>}
      </nav>
      <p className="emma-demo-notice"><b>Només lectura.</b> Continues amb el teu compte d’administració. L’accés queda registrat i no modifica les dades de l’usuari.</p>
      {project ? renderProject(project.snapshot) : workspace ? <>
        {workspace.folders.length > 0 && <p className="emma-profile-note">Carpetes: {workspace.folders.map(({ name }) => name).join(" · ")}</p>}
        {workspace.projects.length ? <ul className="emma-admin-list">
          {workspace.projects.map((item) => <li key={item.id}>
            <button type="button" className="emma-admin-row" disabled={pending} onClick={() => open(item)}>
              <EmmaIcon name="file" /><span><b>{item.title}</b><small>{workspace.folders.find((folder) => folder.id === item.folder_id)?.name || "Projecte independent"}</small></span>
              <span className="emma-admin-meta">{new Date(item.updated_at).toLocaleDateString("ca-ES")}</span>
            </button>
          </li>)}
        </ul> : <p>No hi ha projectes en aquesta pàgina.</p>}
        <div className="emma-form-actions">
          <button type="button" className="emma-ui-plain" disabled={projectsPage === 0 || pending}
            onClick={() => { setWorkspace(null); setFailure(""); setProjectsPage(projectsPage - 1); }}>Anterior</button>
          <button type="button" className="emma-ui-plain" disabled={workspace.projects.length < projectsPerPage || pending}
            onClick={() => { setWorkspace(null); setFailure(""); setProjectsPage(projectsPage + 1); }}>Següent</button>
        </div>
      </> : !failure && <p role="status">Carregant els projectes…</p>}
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
            setFailure(""); setProjectsPage(0); setWorkspace(null); setMember(user);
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
    {pending && <p role="status">Obrint el projecte…</p>}
  </section>;
}
