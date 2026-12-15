import { strToU8, zipSync } from "fflate";

export function sampleGtfs() {
  const stops = [
    ["P01", "Estació de la Vila"], ["P02", "Plaça dels Til·lers"], ["P03", "Biblioteca"],
    ["P04", "Mercat del Nord"], ["P05", "Parc de la Riera"],
  ];
  const services = [["F", "1,1,1,1,1,0,0", "Dilluns a divendres feiners"], ["S", "0,0,0,0,0,1,0", "Dissabtes"]];
  const trips = services.flatMap(([service], index) => Array.from({ length: 5 }, (_, i) => ({ id: `${service}${i}`, service, start: 7 * 60 + index * 75 + i * 30 })));
  const time = (minutes: number) => `${String(Math.floor(minutes / 60)).padStart(2, "0")}:${String(minutes % 60).padStart(2, "0")}:00`;
  const files = {
    "agency.txt": ["agency_id,agency_name,agency_url,agency_timezone", "DEMO,Operador de mostra,https://example.com,Europe/Madrid"],
    "routes.txt": ["route_id,agency_id,route_short_name,route_long_name,route_type,route_color,route_text_color", "L1,DEMO,L1,Estació de la Vila – Parc de la Riera,3,118178,FFFFFF"],
    "stops.txt": ["stop_id,stop_code,stop_name,stop_lat,stop_lon", ...stops.map(([id, name], i) => `${id},${i + 1},${name},${41.40 + i * .002},2.16`)],
    "trips.txt": ["route_id,service_id,trip_id,trip_headsign,direction_id", ...trips.map(({ id, service }) => `L1,${service},${id},Parc de la Riera,0`)],
    "stop_times.txt": ["trip_id,arrival_time,departure_time,stop_id,stop_sequence", ...trips.flatMap(({ id, start }) =>
      stops.map(([stop], i) => `${id},${time(start + i * 4)},${time(start + i * 4)},${stop},${i + 1}`))],
    "calendar.txt": ["service_id,monday,tuesday,wednesday,thursday,friday,saturday,sunday,start_date,end_date,name",
      ...services.map(([service, days, name]) => `${service},${days},20260101,20271231,${name}`)],
  };
  const zip = zipSync(Object.fromEntries(Object.entries(files).map(([name, lines]) => [name, strToU8(lines.join("\n") + "\n")])));
  return new File([new Uint8Array(zip)], "emma-linia-de-mostra.zip", { type: "application/zip" });
}
