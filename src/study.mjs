// Survival study — pure computation from a recorded cohort snapshot.
// No network calls here: every number comes from data/cohort.json, so the
// study is reproducible from the snapshot + the rule below.
//
// Survival rule (see docs/API-PROBE.md for why this is the honest rule):
//   A token is ALIVE at its cohort age when its largest-reserve pool has
//   reserve_in_usd >= THRESHOLD (default $1,000) AND h24 volume_usd > 0.
//   "Largest-reserve pool" is used because a token can graduate: its birth
//   pool (e.g. a Pump.fun bonding curve) can drain to $0 while the token
//   lives on in a PumpSwap pool. Birth = the token's earliest pool.
//   Each cohort is a different birth slice, so the curve is cross-sectional
//   (different tokens at each age), not the same tokens followed over time.

export const THRESHOLDS = [100, 1000, 10000];

export function median(values) {
  const xs = values.filter((v) => v !== null && v !== undefined && !Number.isNaN(v)).sort((a, b) => a - b);
  if (!xs.length) return null;
  const mid = Math.floor(xs.length / 2);
  return xs.length % 2 ? xs[mid] : (xs[mid - 1] + xs[mid]) / 2;
}

function aliveAt(token, threshold) {
  return (
    token.reserve_usd !== null &&
    token.reserve_usd >= threshold &&
    token.h24_volume_usd !== null &&
    token.h24_volume_usd > 0
  );
}

function summarize(tokens, threshold = 1000) {
  const n = tokens.length;
  const alive = tokens.filter((t) => aliveAt(t, threshold));
  const withVol = tokens.filter((t) => t.h24_volume_usd !== null && t.h24_volume_usd > 0);
  const withReserve = tokens.filter((t) => t.reserve_usd !== null && t.reserve_usd >= threshold);
  // Stricter, age-fair liveness: traded in the last HOUR. At age ~1d the 24h
  // window covers the token's whole life including launch-day trading, so the
  // h24 figure is an upper bound there; h1 is not inflated that way.
  const withVolH1 = tokens.filter((t) => t.h1_volume_usd !== null && t.h1_volume_usd > 0);
  const aliveH1 = tokens.filter(
    (t) => t.reserve_usd !== null && t.reserve_usd >= threshold && t.h1_volume_usd !== null && t.h1_volume_usd > 0,
  );
  return {
    n,
    alive_n: alive.length,
    alive_pct: n ? (100 * alive.length) / n : null,
    vol_gt0_n: withVol.length,
    vol_gt0_pct: n ? (100 * withVol.length) / n : null,
    vol_h1_gt0_n: withVolH1.length,
    vol_h1_gt0_pct: n ? (100 * withVolH1.length) / n : null,
    alive_h1_n: aliveH1.length,
    alive_h1_pct: n ? (100 * aliveH1.length) / n : null,
    reserve_gte_n: withReserve.length,
    reserve_gte_pct: n ? (100 * withReserve.length) / n : null,
    median_reserve_usd: median(tokens.map((t) => t.reserve_usd)),
    median_fdv_usd: median(tokens.map((t) => t.fdv_usd)),
    median_h24_volume_usd: median(tokens.map((t) => t.h24_volume_usd)),
  };
}

export function computeStudy(cohort) {
  const slices = [];
  for (const s of cohort.slices) {
    const tokens = cohort.tokens.filter((t) => t.slice === s.age_label);
    const windowHours =
      (new Date(s.window_end) - new Date(s.window_start)) / 3_600_000;
    const byThreshold = {};
    for (const th of THRESHOLDS) {
      const sum = summarize(tokens, th);
      byThreshold[String(th)] = { alive_n: sum.alive_n, alive_pct: sum.alive_pct };
    }
    // By first DEX (birth DEX). Groups with n < 5 are flagged, not hidden.
    const byDexMap = new Map();
    for (const t of tokens) {
      const key = t.birth_dex || 'unknown';
      if (!byDexMap.has(key)) byDexMap.set(key, []);
      byDexMap.get(key).push(t);
    }
    const byDex = [...byDexMap.entries()]
      .map(([dex, ts]) => ({ dex, ...summarize(ts, 1000), small_n: ts.length < 5 }))
      .sort((a, b) => b.n - a.n);
    slices.push({
      age_label: s.age_label,
      age_days: s.age_days,
      window_start: s.window_start,
      window_end: s.window_end,
      pools_fetched: s.pools_fetched,
      tokens_seen: s.tokens_seen,
      excluded_before_window: s.excluded_before_window || 0,
      index_pools_per_hour: windowHours ? s.pools_fetched / windowHours : null,
      ...summarize(tokens, 1000),
      sensitivity: byThreshold,
      by_dex: byDex,
    });
  }

  // Headline leads with the 7d cohort, not the 30d one: it is the most
  // trustworthy point — the largest n (474) and the most complete census
  // (dead pools are still listed at 7d; by 14d/30d the index has shed most
  // dead pools, so those points describe the listed set, not all launches).
  // See docs/API-PROBE.md.
  const day30 = slices.find((s) => s.age_label === '30d');
  const day7 = slices.find((s) => s.age_label === '7d');
  return {
    generated_at: cohort.generated_at,
    data_as_of: cohort.data_as_of,
    headline: day7
      ? {
          age_label: '7d',
          alive_pct: day7.alive_pct,
          alive_n: day7.alive_n,
          n: day7.n,
          alive_h1_pct: day7.alive_h1_pct,
          alive_h1_n: day7.alive_h1_n,
        }
      : null,
    day7_alive_pct: day7 ? day7.alive_pct : null,
    day30_alive_pct: day30 ? day30.alive_pct : null,
    slices,
    total_tokens: cohort.tokens.length,
    examples: cohort.examples || null,
    ohlcv_samples: cohort.ohlcv_samples || [],
    methods: cohort.methods || null,
  };
}

/** Example candidates, deterministic so re-runs agree. Hand-verify the picks
 *  against live data before pinning them into the snapshot (stage 3). */
export function pickExampleCandidates(cohort) {
  const at = (label) => cohort.tokens.filter((t) => t.slice === label);
  const byVolDesc = (ts) => [...ts].sort((a, b) => (b.h24_volume_usd || 0) - (a.h24_volume_usd || 0));
  const survivor30 = byVolDesc(at('30d').filter((t) => aliveAt(t, 1000)))[0] || null;
  const dead7 = [...at('7d')]
    .filter((t) => (t.reserve_usd || 0) < 100 && !(t.h24_volume_usd > 0))
    .sort((a, b) => (a.reserve_usd || 0) - (b.reserve_usd || 0))[0] || null;
  // Graduated: born on a bonding-curve launchpad, now living on another DEX.
  const graduated = [...cohort.tokens]
    .filter((t) => t.birth_dex === 'pump-fun' && t.top_pool_dex && t.top_pool_dex !== 'pump-fun' && aliveAt(t, 1000))
    .sort((a, b) => (b.h24_volume_usd || 0) - (a.h24_volume_usd || 0))[0] || null;
  return { survivor30, dead7, graduated };
}
