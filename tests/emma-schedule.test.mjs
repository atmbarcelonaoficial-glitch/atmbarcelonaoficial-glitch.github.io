import assert from "node:assert/strict";
import test from "node:test";
import { defaultGeneralView, defaultScheduleMode, restoreGeneralView, restoreScheduleMode } from "../app/lib/emma-schedule.ts";

test("starts in frequency mode and treats legacy auto or a missing mode as frequency", () => {
  assert.equal(defaultScheduleMode, "frequency");
  for (const mode of ["auto", "frequency", undefined]) assert.equal(restoreScheduleMode(mode), "frequency");
});

test("preserves a project's explicit exact mode", () => {
  assert.equal(restoreScheduleMode("exact"), "exact");
});

test("defaults to the overview unless a saved project explicitly enables the design per stop", () => {
  assert.equal(defaultGeneralView, true);
  for (const value of [undefined, null, "", "false", 0, true]) assert.equal(restoreGeneralView(value), true);
  assert.equal(restoreGeneralView(false), false);
});
