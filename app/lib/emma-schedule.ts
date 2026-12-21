export type ScheduleMode = "exact" | "frequency";

export const defaultScheduleMode: ScheduleMode = "frequency";
export const defaultGeneralView = true;

export function restoreScheduleMode(value: unknown): ScheduleMode {
  // The retired "auto" option now means frequency, regardless of the GTFS.
  return value === "exact" ? "exact" : defaultScheduleMode;
}

export function restoreGeneralView(value: unknown): boolean {
  // Only an explicit saved choice should enable the design per stop.
  return typeof value === "boolean" ? value : defaultGeneralView;
}
