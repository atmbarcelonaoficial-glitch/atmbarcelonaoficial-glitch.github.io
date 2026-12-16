import type { AdminMember, AdminPreview, AdminWorkspace } from "./emma-admin";

type DemoProject = { id: string; title: string; folder: string | null; code: string; color: string; stops: string[] };
type DemoMember = { id: string; name: string; email: string; projects: DemoProject[] };

const updatedAt = "2026-12-14T11:00:00Z";
const people: DemoMember[] = [
  { id: "aina", name: "Aina Serra", email: "aina@example.invalid", projects: [
    { id: "aina-l1", title: "L1 · Estació – Parc de la Riera", folder: "Línies urbanes", code: "L1", color: "#17745E",
      stops: ["Estació de la Vila", "Plaça dels Til·lers", "Biblioteca", "Mercat del Nord", "Parc de la Riera"] },
    { id: "aina-l2", title: "L2 · Mercat – Centre Cívic", folder: null, code: "L2", color: "#4977AA",
      stops: ["Mercat del Nord", "Ronda del Bosc", "Centre Cívic"] },
  ] },
  { id: "pau", name: "Pau Vidal", email: "pau@example.invalid", projects: [
    { id: "pau-l3", title: "L3 · Vila Alta – Pavelló", folder: "Horaris dels dissabtes", code: "L3", color: "#A65B20",
      stops: ["Vila Alta", "Pont Vell", "Ateneu", "Pavelló"] },
  ] },
  { id: "nuria", name: "Núria Costa", email: "nuria@example.invalid", projects: [] },
];

const searchText = (value: string) => value.normalize("NFD").replace(/\p{Diacritic}/gu, "").toLowerCase().trim();

export function demoAdminMembers(query: string, offset: number, limit: number): AdminMember[] {
  const search = searchText(query);
  return people.filter((person) => searchText(`${person.name} ${person.email}`).includes(search))
    .slice(offset, offset + limit)
    .map(({ id, name, email, projects }) => ({ id, name, email, project_count: projects.length, created_at: updatedAt }));
}

export function demoAdminWorkspace(id: string, offset: number, limit: number): AdminWorkspace {
  const person = people.find((candidate) => candidate.id === id);
  if (!person) throw new Error("Compte de prova no disponible.");
  const folders = [...new Set(person.projects.flatMap(({ folder }) => folder ? [folder] : []))];
  return {
    folders: folders.map((name) => ({ id: name, name })),
    projects: person.projects.slice(offset, offset + limit).map(({ id, title, folder }) =>
      ({ id, title, folder_id: folder, updated_at: updatedAt })),
  };
}

export function demoAdminProject(member: string, project: string): AdminPreview {
  const item = people.find(({ id }) => id === member)?.projects.find(({ id }) => id === project);
  if (!item) throw new Error("Projecte de prova no disponible.");
  const times = (offset: number) => [7 * 60, 7 * 60 + 35, 8 * 60 + 10, 8 * 60 + 45, 9 * 60 + 20].map((start) => {
    const minute = start + offset;
    return `${String(Math.floor(minute / 60)).padStart(2, "0")}:${String(minute % 60).padStart(2, "0")}`;
  });
  return {
    title: item.title,
    snapshot: {
      version: 1, layout: "map-table", routeShape: "normal", scheduleMode: "exact", generalView: true,
      lineCode: item.code, lineTitle: item.title.split(" · ")[1], lineColor: item.color, badgeInk: "white",
      operator: "Xarxa de mostra", origin: item.stops[0], destination: item.stops.at(-1), period: "Dilluns a divendres feiners",
      validity: "Vigència: gener–juny de 2027", accessible: true, gradient: true,
      importTripStarts: times(0), importNotes: ["Horari fictici per a la demo. No és un servei real."],
      stops: item.stops.map((name, index) => ({ name, code: String(100 + index), times: times(index * 4) })),
    },
  };
}
