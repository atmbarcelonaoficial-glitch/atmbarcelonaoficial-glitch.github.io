import assert from "node:assert/strict";
import test from "node:test";
import { directionsFor, importLine, parseGtfsFeed, servicesFor } from "../app/lib/gtfs.ts";
import { suriaExample, timetableFeed } from "./fixtures/gtfs-paths.mjs";

function column(line, start) {
  const index = line.tripStarts.indexOf(start);
  assert.notEqual(index, -1, `missing departure ${start}`);
  return line.stops.flatMap((stop) => stop.times[index] === "—" ? [] : [[stop.sourceStopId, stop.times[index]]]);
}

test("keeps the school variants and separates the 08:45 station departure without direction_id", () => {
  const dataset = parseGtfsFeed(timetableFeed(suriaExample));
  const groups = directionsFor(dataset, "R1");
  assert.equal(groups.length, 2);
  assert.ok(groups.every((group) => group.label.includes("→")));
  const lines = groups.map(({ id }) => importLine(dataset, "R1", id, "S1"));
  const school = lines.find((line) => line.tripStarts.includes("07:35"));
  const station = lines.find((line) => line.tripStarts.includes("08:45"));
  assert.deepEqual(school.tripStarts, ["07:35", "09:50", "14:20"]);
  assert.deepEqual(station.tripStarts, ["08:45"]);
  assert.deepEqual(column(station, "08:45")[0], ["E", "08:45"]);
  assert.ok(school.stops.some((stop) => stop.name === "Institut Mig-món"));
  assert.ok(school.stops.some((stop) => stop.name === "Escoles Francesc Macià – FEDAC"));
  assert.equal(school.stops.find((stop) => stop.sourceStopId === "F").times[0], "—");
  assert.equal(school.stops.find((stop) => stop.sourceStopId === "I").times[1], "—");

  // Every original call must be in the same column, in its exact GTFS order.
  for (const { times } of suriaExample) {
    const formatted = times.map(([stop, time]) => [stop, time.split(":").slice(0, 2).join(":").padStart(5, "0")]);
    const start = formatted[0][1];
    assert.deepEqual(column(lines.find((line) => line.tripStarts.includes(start)), start), formatted);
  }
});

test("uses explicit directions and assigns a missing direction only when the ordered stops match uniquely", () => {
  const dataset = parseGtfsFeed(timetableFeed([
    { id: "out", direction: "0", times: [["J", "7:35:00"], ["S", "7:40:00"], ["C", "7:45:00"]] },
    { id: "back", direction: "1", times: [["C", "8:45:00"], ["S", "8:50:00"], ["J", "8:55:00"]] },
    { id: "unknown", times: [["J", "9:50:00"], ["S", "9:55:00"], ["C", "10:00:00"]] },
    { id: "ambiguous", times: [["S", "10:50:00"]] },
  ]));
  assert.equal(directionsFor(dataset, "R1").length, 3);
  assert.deepEqual(importLine(dataset, "R1", "0", "S1").tripStarts, ["07:35", "09:50"]);
  assert.deepEqual(importLine(dataset, "R1", "1", "S1").tripStarts, ["08:45"]);
});

test("retains the final return to the same stop with its own arrival time", () => {
  const dataset = parseGtfsFeed(timetableFeed([
    { id: "loop", direction: "0", times: [["E", "23:55:00"], ["F", "24:02:00"], ["B", "24:15:00"], ["E", "24:30:00", "24:25:00"]] },
    { id: "short", times: [["F", "9:00:00"], ["B", "9:10:00"], ["E", "9:20:00"]] },
  ]));
  assert.equal(directionsFor(dataset, "R1").length, 2);
  const loop = importLine(dataset, "R1", "0", "S1");
  assert.equal(loop.circular, true);
  assert.deepEqual(column(loop, "23:55"), [["E", "23:55"], ["F", "00:02⁺"], ["B", "00:15⁺"], ["E", "00:25⁺"]]);
  assert.notEqual(loop.stops[0].sourceKey, loop.stops.at(-1).sourceKey);
});

test("uses only the selected calendar and uses a dash when the first stop time is blank", () => {
  const dataset = parseGtfsFeed(timetableFeed([
    { id: "school", direction: "0", times: [["J", ""], ["S", "7:40:00"], ["C", "7:45:00"]] },
    { id: "summer", direction: "0", service: "S2", times: [["J", "8:45:00"], ["S", "8:50:00"], ["I", "8:55:00"], ["C", "9:00:00"]] },
  ]));
  assert.equal(servicesFor(dataset, "R1", "0").length, 2);
  assert.throws(() => importLine(dataset, "R1", "0", "UNKNOWN"), /període seleccionat/);
  const school = importLine(dataset, "R1", "0", "S1");
  assert.deepEqual(school.tripStarts, ["—"]);
  assert.deepEqual(school.stops.map((stop) => stop.sourceStopId), ["J", "S", "C"]);
  assert.deepEqual(column(importLine(dataset, "R1", "0", "S2"), "08:45").map(([stop]) => stop), ["J", "S", "I", "C"]);
});
