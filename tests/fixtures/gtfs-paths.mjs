import { strToU8, zipSync } from "fflate";

const stops = {
  J: "Barri Joncarets",
  S: "Barri Santa Maria",
  C: "Centre Urbà (c. González Solesio)",
  E: "Estació d'Autobusos",
  I: "Institut Mig-món",
  F: "Escoles Francesc Macià – FEDAC",
  B: "Barri Salipota - Escola",
};

// Synthetic reproduction of the reported issue, not a published service timetable.
export const suriaExample = [
  { id: "school", times: [["J", "7:35:00"], ["S", "7:40:00"], ["C", "7:45:00"], ["E", "7:48:00"], ["I", "7:51:00"], ["B", "7:55:00"]] },
  { id: "station", times: [["E", "8:45:00"], ["F", "8:50:00"], ["B", "8:55:00"], ["J", "9:00:00"], ["S", "9:05:00"], ["C", "9:10:00"]] },
  { id: "regular", times: [["J", "9:50:00"], ["S", "9:55:00"], ["C", "10:00:00"], ["E", "10:05:00"], ["F", "10:10:00"], ["B", "10:15:00"]] },
  { id: "regular2", times: [["J", "14:20:00"], ["S", "14:25:00"], ["C", "14:30:00"], ["E", "14:35:00"], ["F", "14:40:00"], ["B", "14:45:00"]] },
];

export function timetableFeed(trips) {
  const csv = (name, header, rows) => [name, strToU8([header, ...rows, ""].join("\n"))];
  const serviceIds = [...new Set(trips.map((trip) => trip.service || "S1"))];
  const files = [
    csv("agency.txt", "agency_id,agency_name,agency_url,agency_timezone", ["A1,Operador de prova,https://example.com,Europe/Madrid"]),
    csv("routes.txt", "route_id,agency_id,route_short_name,route_long_name,route_type,route_color", ["R1,A1,Prova,Dilluns a divendres curs escolar,3,BD2B21"]),
    csv("trips.txt", "route_id,service_id,trip_id,trip_headsign,direction_id", trips.map((trip) => `R1,${trip.service || "S1"},${trip.id},,${trip.direction ?? ""}`)),
    csv("stops.txt", "stop_id,stop_code,stop_name", Object.entries(stops).map(([id, name]) => `${id},${id},${name}`)),
    csv("stop_times.txt", "trip_id,arrival_time,departure_time,stop_id,stop_sequence", trips.flatMap((trip) =>
      trip.times.map(([id, departure, arrival], index) => `${trip.id},${arrival ?? departure},${departure},${id},${index * 2}`).reverse())),
    csv("calendar.txt", "service_id,monday,tuesday,wednesday,thursday,friday,saturday,sunday,start_date,end_date,name", serviceIds.map((id) =>
      `${id},1,1,1,1,1,0,0,20260101,20261231,${id === "S1" ? "Dilluns a divendres curs escolar" : "Calendari " + id}`)),
  ];
  return { name: "emma-gtfs-prova.zip", bytes: zipSync(Object.fromEntries(files)) };
}
