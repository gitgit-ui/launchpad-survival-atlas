// Unit tests for src/windows.mjs — run with: node --test scripts/test-windows.mjs
// The window function takes `now` as a parameter, so tests pass a fixed date
// and never touch the network or the recorded snapshot.
import test from 'node:test';
import assert from 'node:assert/strict';
import { computeSlices } from '../src/windows.mjs';

const NOW = '2026-12-15T12:00:00Z';

test('windows end ~d days before now, with the right durations', () => {
  const slices = computeSlices(NOW);
  const nowMs = new Date(NOW).getTime();
  const expected = {
    '1d': { end: '2026-12-14T12:00:00Z', durationMinutes: 5 },
    '7d': { end: '2026-12-08T12:00:00Z', durationMinutes: 60 },
    '14d': { end: '2026-12-01T12:00:00Z', durationMinutes: 120 },
    '30d': { end: '2026-11-15T12:00:00Z', durationMinutes: 120 },
  };
  assert.equal(slices.length, 4);
  for (const s of slices) {
    const exp = expected[s.age_label];
    assert.equal(s.window_end, exp.end, `${s.age_label} end`);
    const startMs = new Date(s.window_start).getTime();
    const endMs = new Date(s.window_end).getTime();
    assert.equal((endMs - startMs) / 60_000, exp.durationMinutes, `${s.age_label} duration`);
    // Each window ends ~d days before now (within an hour — it is floored).
    const ageMs = nowMs - endMs;
    const ageDays = ageMs / 86_400_000;
    assert.ok(Math.abs(ageDays - s.age_days) < 1 / 24, `${s.age_label} age ≈ ${s.age_days}d, got ${ageDays}d`);
  }
});

test('window end is floored to the UTC hour', () => {
  const slices = computeSlices('2026-12-15T12:37:00Z');
  const d7 = slices.find((s) => s.age_label === '7d');
  assert.equal(d7.window_end, '2026-12-08T12:00:00Z');
  assert.equal(d7.window_start, '2026-12-08T11:00:00Z');
});

test('invalid now throws', () => {
  assert.throws(() => computeSlices('not-a-date'), /invalid now/);
});
