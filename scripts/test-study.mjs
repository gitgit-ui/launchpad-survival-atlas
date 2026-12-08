// Unit tests for src/study.mjs — run with: node --test scripts/test-study.mjs
// Hand-built mini cohort; expected numbers computed by hand.
import test from 'node:test';
import assert from 'node:assert/strict';
import { computeStudy, median, pickExampleCandidates } from '../src/study.mjs';

const mini = {
  generated_at: '2026-12-08T02:00:00Z',
  data_as_of: '2026-12-08T02:00:00Z',
  slices: [
    { age_label: '7d', age_days: 7, window_start: '2026-12-01T00:00:00Z', window_end: '2026-12-01T02:00:00Z', pools_fetched: 4, tokens_seen: 4, excluded_before_window: 0 },
    { age_label: '30d', age_days: 30, window_start: '2026-11-08T00:00:00Z', window_end: '2026-11-08T02:00:00Z', pools_fetched: 4, tokens_seen: 4, excluded_before_window: 1 },
  ],
  tokens: [
    // 7d: 4 tokens — 2 alive at $1k (A, B), 1 vol>0 but reserve too small (C), 1 dead (D)
    { slice: '7d', mint: 'A', symbol: 'A', birth_dex: 'pump-fun', top_pool_dex: 'pump-fun', reserve_usd: 5000, h24_volume_usd: 100, h1_volume_usd: 80, fdv_usd: 9000 },
    { slice: '7d', mint: 'B', symbol: 'B', birth_dex: 'raydium-launchlab', top_pool_dex: 'raydium-launchlab', reserve_usd: 1200, h24_volume_usd: 5, h1_volume_usd: 0, fdv_usd: 2000 },
    { slice: '7d', mint: 'C', symbol: 'C', birth_dex: 'pump-fun', top_pool_dex: 'pump-fun', reserve_usd: 500, h24_volume_usd: 50, h1_volume_usd: 10, fdv_usd: 800 },
    { slice: '7d', mint: 'D', symbol: 'D', birth_dex: 'meteora-dbc', top_pool_dex: 'meteora-dbc', reserve_usd: 10, h24_volume_usd: 0, h1_volume_usd: 0, fdv_usd: 100 },
    // 30d: 4 tokens — 1 alive (E), 1 graduated + alive (F: pump-fun birth, pumpswap now), 2 dead
    { slice: '30d', mint: 'E', symbol: 'E', birth_dex: 'pump-fun', top_pool_dex: 'pump-fun', reserve_usd: 1756, h24_volume_usd: 138, h1_volume_usd: 50, fdv_usd: 2411 },
    { slice: '30d', mint: 'F', symbol: 'F', birth_dex: 'pump-fun', top_pool_dex: 'pumpswap', reserve_usd: 1179, h24_volume_usd: 40, fdv_usd: 3000 },
    { slice: '30d', mint: 'G', symbol: 'G', birth_dex: 'raydium', top_pool_dex: 'raydium', reserve_usd: 2000, h24_volume_usd: 0, fdv_usd: 4000 },
    { slice: '30d', mint: 'H', symbol: 'H', birth_dex: 'pump-fun', top_pool_dex: 'pump-fun', reserve_usd: 0, h24_volume_usd: 0, fdv_usd: 50 },
  ],
};

test('median', () => {
  assert.equal(median([3, 1, 2]), 2);
  assert.equal(median([1, 2, 3, 4]), 2.5);
  assert.equal(median([]), null);
  assert.equal(median([5, null, 7]), 6);
});

test('7d survival: 2/4 alive at $1k, 3/4 with any volume', () => {
  const s = computeStudy(mini);
  const d7 = s.slices.find((x) => x.age_label === '7d');
  assert.equal(d7.n, 4);
  assert.equal(d7.alive_n, 2);
  assert.equal(d7.alive_pct, 50);
  assert.equal(d7.vol_gt0_n, 3);
  assert.equal(d7.reserve_gte_n, 2);
  assert.equal(d7.sensitivity['100'].alive_n, 3); // A, B, C
  assert.equal(d7.sensitivity['10000'].alive_n, 0);
  assert.equal(d7.median_reserve_usd, 850); // sorted 10,500,1200,5000 -> (500+1200)/2
});

test('h1 liveness is stricter and age-fair (1d launch-day inflation visible in h24, not h1)', () => {
  const s = computeStudy(mini);
  const d7 = s.slices.find((x) => x.age_label === '7d');
  // A traded in the last hour, B did not (h1 = 0) despite h24 volume > 0.
  assert.equal(d7.vol_h1_gt0_n, 2); // A and C
  assert.equal(d7.alive_h1_n, 1); // only A: reserve >= 1000 AND h1 > 0
  assert.equal(d7.alive_h1_pct, 25);
});

test('30d survival: 2/4 alive; graduated token counts alive on its top pool', () => {
  const s = computeStudy(mini);
  const d30 = s.slices.find((x) => x.age_label === '30d');
  assert.equal(d30.alive_n, 2);
  assert.equal(d30.alive_pct, 50);
  assert.equal(s.headline.alive_pct, 50);
  assert.equal(s.headline.n, 4);
});

test('by-dex groups by birth dex and flags small n', () => {
  const s = computeStudy(mini);
  const d30 = s.slices.find((x) => x.age_label === '30d');
  const pf = d30.by_dex.find((x) => x.dex === 'pump-fun');
  assert.equal(pf.n, 3); // E, F, H were born on pump-fun
  assert.equal(pf.alive_n, 2);
  assert.equal(pf.small_n, true);
  const ray = d30.by_dex.find((x) => x.dex === 'raydium');
  assert.equal(ray.n, 1);
  assert.equal(ray.alive_n, 0);
});

test('example candidates: survivor, dead, graduated', () => {
  const ex = pickExampleCandidates(mini);
  assert.equal(ex.survivor30.mint, 'E'); // highest 30d volume among alive
  assert.equal(ex.dead7.mint, 'D');
  assert.equal(ex.graduated.mint, 'F');
});
