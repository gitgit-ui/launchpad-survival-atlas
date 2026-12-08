// Cohort windows — pure computation, no network, no clock.
// Each slice is a complete census of pools created in one fixed UTC window.
// The windows are computed from the run time (`now`), so a re-record near
// the deadline still labels each cohort by its true age: for age d days,
// window_end = floor-to-UTC-hour(now − d days), window_start = window_end −
// duration. Durations match the recorded 2026-12-08 snapshot: 1d = 5 min
// (dense: ~2,400 pools/hour), 7d = 1 hour, 14d = 2 hours, 30d = 2 hours
// (sparse: ~20 pools/hour at 30d — see docs/API-PROBE.md).
//
// `now` is a parameter (Date or ISO string), never read from the clock here,
// so unit tests can pass a fixed date. Callers pass `new Date()`.

export const SLICE_SPECS = [
  { age_label: '1d', age_days: 1, duration_minutes: 5 },
  { age_label: '7d', age_days: 7, duration_minutes: 60 },
  { age_label: '14d', age_days: 14, duration_minutes: 120 },
  { age_label: '30d', age_days: 30, duration_minutes: 120 },
];

const HOUR_MS = 3_600_000;
const MINUTE_MS = 60_000;

export function computeSlices(now) {
  const nowMs = new Date(now).getTime();
  if (Number.isNaN(nowMs)) throw new Error(`computeSlices: invalid now: ${now}`);
  return SLICE_SPECS.map((spec) => {
    const endMs = Math.floor((nowMs - spec.age_days * 24 * HOUR_MS) / HOUR_MS) * HOUR_MS;
    const startMs = endMs - spec.duration_minutes * MINUTE_MS;
    return {
      age_label: spec.age_label,
      age_days: spec.age_days,
      window_start: new Date(startMs).toISOString().replace('.000Z', 'Z'),
      window_end: new Date(endMs).toISOString().replace('.000Z', 'Z'),
    };
  });
}
