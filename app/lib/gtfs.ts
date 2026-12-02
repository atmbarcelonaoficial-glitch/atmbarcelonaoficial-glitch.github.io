import { unzipSync } from "fflate";

export type GtfsRoute = {
  id: string;
  agencyId: string;
  shortName: string;
  longName: string;
  type: string;
  color: string;
  textColor: string;
};

export type GtfsTrip = {
  id: string;
  routeId: string;
  serviceId: string;
  direction: string;
  shapeId: string;
  headsign: string;
  wheelchair: string;
};

export type GtfsStop = {
  id: string;
  code: string;
  name: string;
  wheelchair: string;
};

export type GtfsDataset = {
  name: string;
  agencyName: string;
  publisher: string;
  updated: string;
  routes: GtfsRoute[];
  trips: GtfsTrip[];
  stops: Map<string, GtfsStop>;
  serviceLabels: Map<string, string>;
  serviceMeta: Map<string, GtfsServiceMeta>;
  agencies: Map<string, string>;
  frequencyTripIds: Set<string>;
  stopTimesText: string;
  notesText: string;
  warnings: string[];
  diagnostics: {
    routes: number;
    trips: number;
    stops: number;
    hasHeadsigns: boolean;
    hasColors: boolean;
    hasAccessibility: boolean;
    hasNamedPeriods: boolean;
    hasFrequencies: boolean;
  };
};

export type GtfsServiceMeta = {
  startDate: string;
  endDate: string;
  activeDays: boolean[];
  addedDates: string[];
  removedDates: string[];
};

export type GtfsFeedOption = {
  name: string;
  bytes: Uint8Array;
};

export type LineStop = {
  code: string;
  name: string;
  times: string[];
  sourceKey?: string;
  sourceStopId?: string;
};

export type LineImport = {
  stops: LineStop[];
  tripStarts: string[];
  lineCode: string;
  routeLongName: string;
  lineColor: string;
  lineTextColor: "white" | "black";
  origin: string;
  destination: string;
  operator: string;
  period: string;
  validity: string;
  circular: boolean;
  night: boolean;
  accessible: boolean;
  trips: number;
  patternCount: number;
  notes: string[];
  warnings: string[];
  frequencyBased: boolean;
};

const decoder = new TextDecoder("utf-8");
const required = ["agency.txt", "routes.txt", "trips.txt", "stops.txt", "stop_times.txt"];
const wanted = new Set([
  ...required,
  "calendar.txt",
  "calendar_dates.txt",
  "feed_info.txt",
  "frequencies.txt",
  "nota.txt",
]);

function basename(path: string) {
  return path.split("/").pop()?.toLowerCase() || path.toLowerCase();
}

function unzipGtfs(bytes: Uint8Array) {
  const unpacked = unzipSync(bytes, {
    filter: (file) => wanted.has(basename(file.name)),
  });
  const normalized: Record<string, Uint8Array> = {};
  Object.entries(unpacked).forEach(([path, contents]) => {
    normalized[basename(path)] = contents;
  });
  return normalized;
}

export function discoverGtfsFeeds(buffer: ArrayBuffer, filename: string): GtfsFeedOption[] {
  const bytes = new Uint8Array(buffer);
  const direct = unzipGtfs(bytes);
  if (required.every((file) => direct[file])) return [{ name: filename, bytes }];

  const outer = unzipSync(bytes, { filter: (file) => file.name.toLowerCase().endsWith(".zip") });
  const feeds = Object.entries(outer)
    .filter(([, nested]) => {
      try {
        const contents = unzipGtfs(nested);
        return required.every((file) => contents[file]);
      } catch {
        return false;
      }
    })
    .map(([path, nested]) => ({ name: path.split("/").pop() || path, bytes: nested }));
  if (!feeds.length) throw new Error("El ZIP no conté un GTFS estàndard ni cap GTFS comprimit a dins.");
  return feeds;
}

function decode(bytes?: Uint8Array) {
  if (!bytes) return "";
  return decoder.decode(bytes).replace(/^\uFEFF/, "");
}

function parseLine(line: string) {
  const values: string[] = [];
  let value = "";
  let quoted = false;
  for (let index = 0; index < line.length; index += 1) {
    const char = line[index];
    if (char === '"') {
      if (quoted && line[index + 1] === '"') {
        value += '"';
        index += 1;
      } else {
        quoted = !quoted;
      }
    } else if (char === "," && !quoted) {
      values.push(value);
      value = "";
    } else {
      value += char;
    }
  }
  values.push(value.replace(/\r$/, ""));
  return values;
}

function eachCsvRow(text: string, callback: (row: Record<string, string>) => void) {
  if (!text) return;
  let start = 0;
  let end = text.indexOf("\n", start);
  if (end < 0) return;
  const headers = parseLine(text.slice(start, end)).map((header) => header.trim());
  start = end + 1;
  while (start < text.length) {
    end = text.indexOf("\n", start);
    if (end < 0) end = text.length;
    const line = text.slice(start, end);
    start = end + 1;
    if (!line.trim()) continue;
    const values = parseLine(line);
    const row: Record<string, string> = {};
    headers.forEach((header, column) => { row[header] = values[column] ?? ""; });
    callback(row);
  }
}

function csvRows(text: string) {
  const rows: Record<string, string>[] = [];
  eachCsvRow(text, (row) => rows.push(row));
  return rows;
}

function csvHeaders(text: string) {
  if (!text) return [];
  const end = text.indexOf("\n");
  return parseLine(text.slice(0, end < 0 ? text.length : end)).map((header) => header.trim());
}

function validateGtfsEntries(entries: Record<string, Uint8Array>) {
  const requirements: Record<string, string[]> = {
    "agency.txt": ["agency_name", "agency_url", "agency_timezone"],
    "routes.txt": ["route_id", "route_type"],
    "trips.txt": ["route_id", "service_id", "trip_id"],
    "stops.txt": ["stop_id", "stop_name"],
    "stop_times.txt": ["trip_id", "arrival_time", "departure_time", "stop_id", "stop_sequence"],
  };
  const errors: string[] = [];
  Object.entries(requirements).forEach(([file, columns]) => {
    if (!entries[file]) {
      errors.push(`Falta ${file}`);
      return;
    }
    const headers = new Set(csvHeaders(decode(entries[file])));
    const missing = columns.filter((column) => !headers.has(column));
    if (missing.length) errors.push(`${file}: falten ${missing.join(", ")}`);
  });

  const hasCalendar = Boolean(entries["calendar.txt"]);
  const hasCalendarDates = Boolean(entries["calendar_dates.txt"]);
  if (!hasCalendar && !hasCalendarDates) errors.push("Falta calendar.txt o calendar_dates.txt");
  if (hasCalendar) {
    const headers = new Set(csvHeaders(decode(entries["calendar.txt"])));
    const requiredCalendar = ["service_id", "monday", "tuesday", "wednesday", "thursday", "friday", "saturday", "sunday", "start_date", "end_date"];
    const missing = requiredCalendar.filter((column) => !headers.has(column));
    if (missing.length) errors.push(`calendar.txt: falten ${missing.join(", ")}`);
  }
  if (hasCalendarDates) {
    const headers = new Set(csvHeaders(decode(entries["calendar_dates.txt"])));
    const missing = ["service_id", "date", "exception_type"].filter((column) => !headers.has(column));
    if (missing.length) errors.push(`calendar_dates.txt: falten ${missing.join(", ")}`);
  }
  if (errors.length) throw new Error(`GTFS incomplet. ${errors.join(" · ")}.`);
}

function formatDate(value: string) {
  if (!/^\d{8}$/.test(value)) return value;
  return `${value.slice(6, 8)}.${value.slice(4, 6)}.${value.slice(0, 4)}`;
}

function calendarLabel(row: Record<string, string>) {
  if (row.name?.trim()) return row.name.trim();
  const active = ["monday", "tuesday", "wednesday", "thursday", "friday", "saturday", "sunday"]
    .map((day) => row[day] === "1");
  let label = "Servei especial";
  if (active.every(Boolean)) label = "Cada dia";
  else if (active.slice(0, 5).every(Boolean) && !active[5] && !active[6]) label = "Dilluns a divendres feiners";
  else if (!active.slice(0, 5).some(Boolean) && active[5] && !active[6]) label = "Dissabtes";
  else if (!active.slice(0, 6).some(Boolean) && active[6]) label = "Diumenges i festius";
  else {
    const names = ["Dl", "Dt", "Dc", "Dj", "Dv", "Ds", "Dg"];
    const days = names.filter((_, index) => active[index]);
    if (days.length) label = days.join(", ");
  }
  return label;
}

function calendarDays(row: Record<string, string>) {
  return ["monday", "tuesday", "wednesday", "thursday", "friday", "saturday", "sunday"]
    .map((day) => row[day] === "1");
}

const monthNames = [
  "gener", "febrer", "març", "abril", "maig", "juny",
  "juliol", "agost", "setembre", "octubre", "novembre", "desembre",
];

function isCalendarDate(value: string) {
  if (!/^\d{8}$/.test(value)) return false;
  const year = Number(value.slice(0, 4));
  const month = Number(value.slice(4, 6));
  const day = Number(value.slice(6));
  const leapYear = year % 4 === 0 && (year % 100 !== 0 || year % 400 === 0);
  const daysInMonth = [31, leapYear ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
  return year > 0 && day > 0 && day <= (daysInMonth[month - 1] ?? 0);
}

function naturalList(values: string[]) {
  if (values.length < 2) return values[0] || "";
  return `${values.slice(0, -1).join(", ")} i ${values[values.length - 1]}`;
}

function naturalDateList(values: string[], showYear: boolean) {
  const months = new Map<string, string[]>();
  for (const date of [...new Set(values)].sort()) {
    const key = date.slice(0, 6);
    const days = months.get(key) || [];
    days.push(String(Number(date.slice(6))));
    months.set(key, days);
  }
  const monthGroups = [...months];
  const labels = monthGroups.map(([key, days], index) => {
    const year = key.slice(0, 4);
    const month = monthNames[Number(key.slice(4)) - 1];
    const connector = /^[aeiou]/.test(month) ? "d'" : "de ";
    const article = days[0] === "1" ? "l'" : "el ";
    const nextYear = monthGroups[index + 1]?.[0].slice(0, 4);
    return `${article}${naturalList(days)} ${connector}${month}${showYear && year !== nextYear ? ` de ${year}` : ""}`;
  });
  const listYears = new Set(monthGroups.map(([key]) => key.slice(0, 4)));
  return listYears.size > 1 ? labels.join(", ") : naturalList(labels);
}

function circulationText(meta: GtfsServiceMeta, fallbackLabel: string) {
  const active = meta.activeDays;
  if (active.length === 7 && active.every(Boolean)) return "Circula de dilluns a diumenges i festius";
  if (active.length === 7 && active.slice(0, 5).every(Boolean) && !active[5] && !active[6]) return "Circula de dilluns a divendres feiners";
  if (active.length === 7 && !active.slice(0, 5).some(Boolean) && active[5] && active[6]) return "Circula els caps de setmana i festius";
  if (active.length === 7 && !active.slice(0, 5).some(Boolean) && active[5] && !active[6]) return "Circula els dissabtes";
  if (active.length === 7 && !active.slice(0, 6).some(Boolean) && active[6]) return "Circula els diumenges i festius";
  if (active.some(Boolean)) {
    const names = ["dilluns", "dimarts", "dimecres", "dijous", "divendres", "dissabtes", "diumenges i festius"];
    return `Circula els ${naturalList(names.filter((_, index) => active[index]))}`;
  }
  return `Circula segons el calendari ${fallbackLabel.toLocaleLowerCase("ca")}`;
}

export function parseGtfsFeed(option: GtfsFeedOption): GtfsDataset {
  const entries = unzipGtfs(option.bytes);
  validateGtfsEntries(entries);
  const validationWarnings: string[] = [];
  const agencies = new Map<string, string>();
  let defaultAgency = "Operador de transport";
  csvRows(decode(entries["agency.txt"])).forEach((row, index) => {
    const id = row.agency_id || String(index);
    const name = row.agency_name || defaultAgency;
    agencies.set(id, name);
    if (index === 0) defaultAgency = name;
  });

  const allRouteRows = csvRows(decode(entries["routes.txt"]));
  const allRoutes = allRouteRows.filter((row) => row.route_id).map((row): GtfsRoute => ({
    id: row.route_id,
    agencyId: row.agency_id || "0",
    shortName: row.route_short_name || "",
    longName: row.route_long_name || "",
    type: row.route_type || "3",
    color: row.route_color || "",
    textColor: row.route_text_color || "",
  }));
  const buses = allRoutes.filter((route) => route.type === "3" || route.type === "700");
  const routes = buses.length ? buses : allRoutes;
  const routeIds = new Set(routes.map((route) => route.id));

  const allTripRows = csvRows(decode(entries["trips.txt"]));
  const trips = allTripRows
    .filter((row) => row.trip_id && row.service_id && routeIds.has(row.route_id))
    .map((row): GtfsTrip => ({
      id: row.trip_id,
      routeId: row.route_id,
      serviceId: row.service_id,
      direction: normalizeDirection(row.direction_id),
      shapeId: row.shape_id || "",
      headsign: row.trip_headsign || "",
      wheelchair: row.wheelchair_accessible || "",
    }));

  const stops = new Map<string, GtfsStop>();
  csvRows(decode(entries["stops.txt"])).forEach((row) => {
    if (!row.stop_id || !row.stop_name) return;
    stops.set(row.stop_id, {
      id: row.stop_id,
      code: row.stop_code && row.stop_code.toLowerCase() !== "null" ? row.stop_code : "",
      name: row.stop_name || "Parada sense nom",
      wheelchair: row.wheelchair_boarding || "",
    });
  });

  const serviceLabels = new Map<string, string>();
  const serviceMeta = new Map<string, GtfsServiceMeta>();
  csvRows(decode(entries["calendar.txt"])).forEach((row) => {
    if (!row.service_id) return;
    serviceLabels.set(row.service_id, calendarLabel(row));
    serviceMeta.set(row.service_id, {
      startDate: row.start_date || "",
      endDate: row.end_date || "",
      activeDays: calendarDays(row),
      addedDates: [],
      removedDates: [],
    });
  });
  let invalidExceptionRows = 0;
  csvRows(decode(entries["calendar_dates.txt"])).forEach((row) => {
    const date = row.date?.trim();
    const type = row.exception_type?.trim();
    if (!row.service_id || !date || !isCalendarDate(date) || (type !== "1" && type !== "2")) {
      invalidExceptionRows += 1;
      return;
    }
    if (!serviceLabels.has(row.service_id)) serviceLabels.set(row.service_id, "Calendari especial");
    const meta = serviceMeta.get(row.service_id) || {
      startDate: "",
      endDate: "",
      activeDays: [],
      addedDates: [],
      removedDates: [],
    };
    if (type === "1") {
      if (!meta.startDate || date < meta.startDate) meta.startDate = date;
      if (!meta.endDate || date > meta.endDate) meta.endDate = date;
      if (!meta.addedDates.includes(date)) meta.addedDates.push(date);
    } else if (!meta.removedDates.includes(date)) {
      meta.removedDates.push(date);
    }
    serviceMeta.set(row.service_id, meta);
  });
  if (invalidExceptionRows) validationWarnings.push(`${invalidExceptionRows} registres de calendar_dates.txt tenen un servei, una data o un tipus d’excepció no vàlids`);

  const knownTripIds = new Set(allTripRows.map((row) => row.trip_id).filter(Boolean));
  const knownStopIds = new Set(stops.keys());
  let orphanStopTimes = 0;
  let invalidSequences = 0;
  eachCsvRow(decode(entries["stop_times.txt"]), (row) => {
    if (!knownTripIds.has(row.trip_id) || !knownStopIds.has(row.stop_id)) orphanStopTimes += 1;
    if (!readStopSequence(row.stop_sequence)) invalidSequences += 1;
  });
  if (orphanStopTimes) validationWarnings.push(`${orphanStopTimes} registres de stop_times.txt fan referència a viatges o parades inexistents`);
  if (invalidSequences) validationWarnings.push(`${invalidSequences} registres tenen un stop_sequence invàlid`);
  if (!routes.length) throw new Error("El GTFS no conté cap línia utilitzable.");
  if (!trips.length) throw new Error("El GTFS no conté cap expedició utilitzable per a les línies detectades.");
  if (!stops.size) throw new Error("El GTFS no conté cap parada utilitzable.");

  const frequencyTripIds = new Set(csvRows(decode(entries["frequencies.txt"])).map((row) => row.trip_id).filter(Boolean));

  const feedInfo = csvRows(decode(entries["feed_info.txt"]))[0] || {};
  const updated = formatDate(feedInfo.feed_version || feedInfo.feed_end_date || "");
  return {
    name: option.name,
    agencyName: defaultAgency,
    publisher: feedInfo.feed_publisher_name || defaultAgency,
    updated,
    routes: routes.sort((a, b) => (a.shortName || a.longName).localeCompare(b.shortName || b.longName, "ca", { numeric: true })),
    trips,
    stops,
    serviceLabels,
    serviceMeta,
    agencies,
    frequencyTripIds,
    stopTimesText: decode(entries["stop_times.txt"]),
    notesText: decode(entries["nota.txt"]),
    warnings: validationWarnings,
    diagnostics: {
      routes: routes.length,
      trips: trips.length,
      stops: stops.size,
      hasHeadsigns: trips.some((trip) => Boolean(trip.headsign)),
      hasColors: routes.some((route) => Boolean(route.color)),
      hasAccessibility: trips.some((trip) => trip.wheelchair === "1"),
      hasNamedPeriods: csvRows(decode(entries["calendar.txt"])).some((row) => Boolean(row.name)),
      hasFrequencies: frequencyTripIds.size > 0,
    },
  };
}

function normalizeDirection(value?: string) {
  const direction = value?.trim();
  return direction === "0" || direction === "1" ? direction : "";
}

function readStopSequence(value: string) {
  const sequence = value.trim();
  return /^\d+$/.test(sequence) && Number.isSafeInteger(Number(sequence)) ? sequence : "";
}

type StopOccurrence = { stopId: string; key: string };
type TripCall = StopOccurrence & { sequence: number; arrival: string; departure: string };
type RoutePattern = { path: StopOccurrence[]; direction: string; trips: GtfsTrip[] };
type RouteGroup = {
  id: string;
  label: string;
  path: StopOccurrence[];
  direction: string;
  patterns: RoutePattern[];
  trips: GtfsTrip[];
};

// Keep only the last opened route per feed. Switching period or direction reuses its stop_times index.
const routeCache = new WeakMap<GtfsDataset, { routeId: string; groups: RouteGroup[]; calls: Map<string, TripCall[]>; badTrips: number }>();

function closesLoop(path: StopOccurrence[]) {
  return path.length > 2 && path[0].stopId === path[path.length - 1].stopId;
}

function mergeStopPaths(base: StopOccurrence[], variant: StopOccurrence[]) {
  const keysA = new Set(base.map((call) => call.key));
  const keysB = new Set(variant.map((call) => call.key));
  const anchorsA = base.filter((call) => keysB.has(call.key));
  const anchorsB = variant.filter((call) => keysA.has(call.key));
  if (anchorsA.length < 2 && !(base.length === 1 && variant.length === 1 && anchorsA.length === 1)) return null;
  if (anchorsA.some((call, index) => call.key !== anchorsB[index]?.key)) return null;

  // Matching the first of two visits to a single visit from another trip can attach it to the wrong side of a loop.
  const stopsA = new Set(base.map((call) => call.stopId));
  const stopsB = new Set(variant.map((call) => call.stopId));
  if (base.some((call) => stopsB.has(call.stopId) && !keysB.has(call.key))
    || variant.some((call) => stopsA.has(call.stopId) && !keysA.has(call.key))) return null;

  // Both paths retain their order as subsequences of the merged rows.
  const path: StopOccurrence[] = [];
  let a = 0;
  let b = 0;
  for (const anchor of anchorsA) {
    while (base[a].key !== anchor.key) path.push(base[a++]);
    while (variant[b].key !== anchor.key) path.push(variant[b++]);
    path.push(anchor);
    a += 1;
    b += 1;
  }
  return path.concat(base.slice(a), variant.slice(b));
}

function routeTimetables(dataset: GtfsDataset, routeId: string) {
  const cached = routeCache.get(dataset);
  if (cached?.routeId === routeId) return cached;

  const trips = dataset.trips.filter((trip) => trip.routeId === routeId);
  const calls = new Map(trips.map((trip) => [trip.id, [] as TripCall[]]));
  const invalidTrips = new Set<string>();
  eachCsvRow(dataset.stopTimesText, (row) => {
    const list = calls.get(row.trip_id);
    if (!list) return;
    const sequence = readStopSequence(row.stop_sequence);
    if (!sequence || !row.stop_id) {
      invalidTrips.add(row.trip_id);
      return;
    }
    list.push({ stopId: row.stop_id, key: "", sequence: Number(sequence), arrival: row.arrival_time.trim(), departure: row.departure_time.trim() });
  });

  const patterns = new Map<string, RoutePattern>();
  for (const trip of trips) {
    const list = calls.get(trip.id)!;
    list.sort((a, b) => a.sequence - b.sequence);
    if (invalidTrips.has(trip.id) || !list.length || list.some((call, index) => index > 0 && call.sequence === list[index - 1].sequence)) {
      invalidTrips.add(trip.id);
      calls.delete(trip.id);
      continue;
    }
    const occurrences = new Map<string, number>();
    for (const call of list) {
      const occurrence = (occurrences.get(call.stopId) || 0) + 1;
      occurrences.set(call.stopId, occurrence);
      call.key = `${call.stopId}\u001e${occurrence}`;
    }
    const key = JSON.stringify([trip.direction, list.map((call) => call.stopId)]);
    const pattern = patterns.get(key) || { path: list, direction: trip.direction, trips: [] };
    pattern.trips.push(trip);
    patterns.set(key, pattern);
  }

  const groups: RouteGroup[] = [];
  const orderedPatterns = [...patterns.entries()].sort(([keyA, a], [keyB, b]) =>
    Number(Boolean(b.direction)) - Number(Boolean(a.direction)) || a.direction.localeCompare(b.direction)
    || b.trips.length - a.trips.length || b.path.length - a.path.length || keyA.localeCompare(keyB));
  for (const [, pattern] of orderedPatterns) {
    const matches = groups.flatMap((group) => {
      if (group.direction && pattern.direction && group.direction !== pattern.direction) return [];
      const path = mergeStopPaths(group.path, pattern.path);
      return path ? [{ group, path }] : [];
    });
    if (matches.length === 1) {
      const { group, path } = matches[0];
      group.path = path;
      group.patterns.push(pattern);
      group.trips = group.trips.concat(pattern.trips);
    } else {
      const preferredId = pattern.direction;
      const id = preferredId && !groups.some((group) => group.id === preferredId) ? preferredId : `variant-${groups.length + 1}`;
      const start = pattern.path[0].stopId;
      const end = pattern.path[pattern.path.length - 1].stopId;
      const stopName = (id: string) => dataset.stops.get(id)?.name || id;
      const label = closesLoop(pattern.path) ? `Circular · ${stopName(start)}` : start === end ? stopName(start) : `${stopName(start)} → ${stopName(end)}`;
      groups.push({ id, label, direction: preferredId, path: pattern.path, patterns: [pattern], trips: pattern.trips });
    }
  }

  const labelCounts = new Map<string, number>();
  for (const group of groups) labelCounts.set(group.label, (labelCounts.get(group.label) || 0) + 1);
  const labelIndices = new Map<string, number>();
  for (const group of groups) {
    const count = labelCounts.get(group.label) || 1;
    if (count < 2) continue;
    const index = (labelIndices.get(group.label) || 0) + 1;
    labelIndices.set(group.label, index);
    group.label += ` · variant ${index}`;
  }
  const result = { routeId, groups, calls, badTrips: invalidTrips.size };
  routeCache.set(dataset, result);
  return result;
}

export function directionsFor(dataset: GtfsDataset, routeId: string) {
  return routeTimetables(dataset, routeId).groups.map(({ id, label }) => ({ id, label }));
}

export function servicesFor(dataset: GtfsDataset, routeId: string, direction: string) {
  const counts = new Map<string, number>();
  const group = routeTimetables(dataset, routeId).groups.find((item) => item.id === direction);
  group?.trips.forEach((trip) => {
    counts.set(trip.serviceId, (counts.get(trip.serviceId) || 0) + 1);
  });
  const sorted = Array.from(counts, ([id, count]) => ({ id, count, label: dataset.serviceLabels.get(id) || "Servei especial" }))
    .sort((a, b) => b.count - a.count || a.label.localeCompare(b.label, "ca"));
  const uniqueLabels = new Set<string>();
  return sorted.filter((service) => {
    const key = service.label.trim().toLocaleLowerCase("ca");
    if (uniqueLabels.has(key)) return false;
    uniqueLabels.add(key);
    return true;
  });
}

function timeValue(value: string) {
  const [hours = "0", minutes = "0", seconds = "0"] = value.split(":");
  return Number(hours) * 3600 + Number(minutes) * 60 + Number(seconds);
}

function displayTime(value: string) {
  const [hours = "0", minutes = "00"] = value.split(":");
  const hour = Number(hours);
  return `${String(hour % 24).padStart(2, "0")}:${minutes}${hour >= 24 ? "⁺" : ""}`;
}

function startTime(calls: TripCall[]) {
  return calls[0].departure || calls[0].arrival;
}

function callTime(call: TripCall, isLast: boolean) {
  return isLast ? call.arrival || call.departure : call.departure || call.arrival;
}

function publicCode(route: GtfsRoute) {
  const embedded = route.longName.match(/^\s*\(([^)]+)\)/)?.[1];
  if (/^L\d{3,}$/i.test(route.shortName) && embedded) return embedded;
  return route.shortName || embedded || route.id;
}

function contrastInk(hex: string): "white" | "black" {
  if (!/^[0-9a-f]{6}$/i.test(hex)) return "white";
  const channels = [0, 2, 4].map((index) => parseInt(hex.slice(index, index + 2), 16));
  return (channels[0] * 299 + channels[1] * 587 + channels[2] * 114) / 1000 > 150 ? "black" : "white";
}

function suppliedInk(hex: string): "white" | "black" {
  if (!/^[0-9a-f]{6}$/i.test(hex)) return "white";
  const channels = [0, 2, 4].map((index) => parseInt(hex.slice(index, index + 2), 16));
  return (channels[0] * 299 + channels[1] * 587 + channels[2] * 114) / 1000 > 150 ? "white" : "black";
}

export function importLine(dataset: GtfsDataset, routeId: string, direction: string, serviceId: string): LineImport {
  const route = dataset.routes.find((item) => item.id === routeId);
  if (!route) throw new Error("No s’ha trobat la línia seleccionada.");
  const { groups, calls, badTrips } = routeTimetables(dataset, routeId);
  const group = groups.find((item) => item.id === direction);
  const candidates = group?.trips.filter((trip) => trip.serviceId === serviceId) || [];
  if (!group || !candidates.length) throw new Error("Aquest sentit o variant no té expedicions per al període seleccionat.");
  const departureOrder = (trip: GtfsTrip) => {
    const time = startTime(calls.get(trip.id)!);
    return time ? timeValue(time) : Infinity;
  };
  const sortedTrips = [...candidates].sort((a, b) => departureOrder(a) - departureOrder(b) || a.id.localeCompare(b.id));
  const tripIds = sortedTrips.map((trip) => trip.id);
  const tripCalls = tripIds.map((id) => calls.get(id)!);
  const tripStarts = tripCalls.map(startTime).map((time) => time ? displayTime(time) : "—");
  const timesByTrip = tripCalls.map((list) => new Map(list.map((call, index) => [call.key, callTime(call, index === list.length - 1)])));
  const patterns = group.patterns.filter((pattern) => pattern.trips.some((trip) => trip.serviceId === serviceId));
  const visibleKeys = new Set(patterns.flatMap((pattern) => pattern.path.map((call) => call.key)));
  const circular = patterns.some((pattern) => closesLoop(pattern.path)) || /circular/i.test(route.longName) || candidates.some((trip) => /circular/i.test(trip.headsign));
  const importedStops = group.path.filter((call) => visibleKeys.has(call.key)).map((referenceCall): LineStop => {
    const stopId = referenceCall.stopId;
    const stop = dataset.stops.get(stopId);
    return {
      code: stop?.code || "",
      name: stop?.name || stopId,
      sourceKey: referenceCall.key,
      sourceStopId: stopId,
      times: timesByTrip.map((tripTimes) => {
        const time = tripTimes.get(referenceCall.key);
        return time ? displayTime(time) : "—";
      }),
    };
  });

  const selectedTrip = sortedTrips[0];
  const first = importedStops[0]?.name || route.longName;
  const last = importedStops[importedStops.length - 1]?.name || route.longName;
  const headsign = selectedTrip?.headsign || "";
  const rawColor = route.color.replace(/^#/, "");
  const color = /^[0-9a-f]{6}$/i.test(rawColor) ? `#${rawColor}` : "#93D500";
  const rawText = route.textColor.replace(/^#/, "");
  const textColor = /^[0-9a-f]{6}$/i.test(rawText) ? suppliedInk(rawText) : contrastInk(rawColor);
  const warnings: string[] = [];
  if (!selectedTrip?.headsign) warnings.push("Destinació inferida amb les parades terminals");
  if (!route.color) warnings.push("Color corporatiu no informat; s’aplica el verd d’Emma");
  warnings.push(...dataset.warnings);
  if (badTrips) warnings.push(`${badTrips} expedicions d’aquesta línia no tenen una seqüència de parades vàlida`);
  if (groups.length > 1 && !group.direction) warnings.push("Sentit no declarat al GTFS; les expedicions s’han separat segons l’ordre de les parades.");
  if (group.direction && groups.some((other) => other !== group && other.direction === group.direction)) {
    warnings.push("Aquest sentit té recorreguts amb ordres de parada incompatibles. Consulta les altres variants al selector.");
  }
  const distinctPaths = new Set(patterns.map((pattern) => JSON.stringify(pattern.path.map((call) => call.key))));
  if (distinctPaths.size > 1) warnings.push(`${distinctPaths.size} variants compatibles; el guió indica que l’expedició no passa per la parada o que no hi té hora informada`);

  const notes: string[] = [];
  if (dataset.notesText) {
    const selectedIds = new Set(tripIds);
    eachCsvRow(dataset.notesText, (row) => {
      if ((row.route_id === routeId || selectedIds.has(row.trip_id)) && row.nota && row.nota !== "." && !notes.includes(row.nota)) notes.push(row.nota);
    });
  }
  const serviceMeta = dataset.serviceMeta.get(serviceId);
  const operatorRouteIds = new Set(dataset.routes.filter((item) => item.agencyId === route.agencyId).map((item) => item.id));
  const operatorServiceIds = new Set(dataset.trips.filter((trip) => operatorRouteIds.has(trip.routeId)).map((trip) => trip.serviceId));
  if (serviceMeta?.activeDays.length === 7 && operatorServiceIds.size === 1 && (serviceMeta.removedDates.length || serviceMeta.addedDates.length)) {
    const circulation = circulationText(serviceMeta, dataset.serviceLabels.get(serviceId) || "seleccionat");
    const years = new Set([serviceMeta.startDate, serviceMeta.endDate, ...serviceMeta.removedDates, ...serviceMeta.addedDates]
      .filter(isCalendarDate).map((date) => date.slice(0, 4)));
    const removedText = serviceMeta.removedDates.length ? `, excepte ${naturalDateList(serviceMeta.removedDates, years.size > 1)}` : "";
    const addedText = serviceMeta.addedDates.length ? ` També circula ${naturalDateList(serviceMeta.addedDates, years.size > 1)}.` : "";
    notes.unshift(`${circulation}${removedText}.${addedText}`);
  }
  const firstTimes = tripCalls.map(startTime).filter(Boolean);
  const nightTrips = firstTimes.filter((time) => {
    const hour = Number(time.split(":")[0]) % 24;
    return hour >= 20 || hour < 5;
  }).length;
  const routeAgency = dataset.agencies.get(route.agencyId) || dataset.agencyName;
  return {
    stops: importedStops,
    tripStarts,
    lineCode: publicCode(route),
    routeLongName: route.longName || [first, headsign || last].filter(Boolean).join(" — "),
    lineColor: color,
    lineTextColor: textColor,
    origin: circular ? (route.longName.replace(/^\s*\([^)]+\)\s*/, "") || first) : first,
    destination: circular ? "Circular" : (headsign || last),
    operator: routeAgency,
    period: dataset.serviceLabels.get(serviceId) || "Servei seleccionat",
    validity: serviceMeta?.startDate || serviceMeta?.endDate
      ? `Vigència: ${formatDate(serviceMeta.startDate)} — ${formatDate(serviceMeta.endDate)}`
      : (dataset.updated ? `Versió GTFS: ${dataset.updated}` : "Vigència no informada"),
    circular,
    night: firstTimes.length > 0 && nightTrips / firstTimes.length > 0.5,
    accessible: candidates.some((trip) => trip.wheelchair === "1"),
    trips: tripIds.length,
    patternCount: distinctPaths.size,
    notes: notes.slice(0, 3),
    warnings,
    frequencyBased: tripIds.some((tripId) => dataset.frequencyTripIds.has(tripId)),
  };
}
