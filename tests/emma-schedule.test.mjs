import assert from "node:assert/strict";
import test from "node:test";
import { defaultScheduleMode, restoreScheduleMode } from "../app/lib/emma-schedule.ts";

test("starts in frequency mode and treats legacy auto or a missing mode as frequency", () => {
  assert.equal(defaultScheduleMode, "frequency");
  for (const mode of ["auto", "frequency", undefined]) assert.equal(restoreScheduleMode(mode), "frequency");
});

test("preserves a project's explicit exact mode", () => {
  assert.equal(restoreScheduleMode("exact"), "exact");
});
