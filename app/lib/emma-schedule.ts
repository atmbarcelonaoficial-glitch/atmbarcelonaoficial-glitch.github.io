export type ScheduleMode = "exact" | "frequency";

export const defaultScheduleMode: ScheduleMode = "frequency";

export function restoreScheduleMode(value: unknown): ScheduleMode {
  // The retired "auto" option now means frequency, regardless of the GTFS.
  return value === "exact" ? "exact" : defaultScheduleMode;
}
