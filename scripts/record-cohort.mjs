// Record the cohort snapshot from live Coingecko data.
//   node scripts/record-cohort.mjs [--via-helper] [--slice 1d|7d|14d|30d] [--assemble]
//
// Reads the Coingecko key from .env / COINGECKO_API_KEY (the documented judge
// path). With --via-helper, Coingecko calls go through the connector helper
// (python3 ~/workspace/custom-connectors/custom.coingecko/bin/cg.py) instead —
// used on the build machine, where the key is held by the connector, never in
// the environment. The helper path is never needed by a judge.
//
// What it does, stage by stage:
//   1. For each slice (a fixed UTC creation window), page the pools megafilter
//      (Analyst plan) and keep every pool whose pool_created_at falls in the
//      window. Raw pages are saved to data/raw/cohort-<label>-p<N>.json.
//      Pages are fetched in parallel batches of 8.
//   2. Dedupe by base token. For each token, fetch its pools
//      (token-pools endpoint): birth = earliest pool; tokens born before the
//      window are excluded; current state = largest-reserve pool. Progress is
//      saved to data/raw/enrichment.json so a rerun resumes instead of
//      re-fetching (failed tokens are retried, up to 3 attempts).
//   3. OHLCV sample (in --assemble): 10 tokens per slice (deterministic
//      stride by mint), daily rows from GeckoTerminal (keyless). Counts active
//      days in the first N days after birth.
//   4. Writes data/cohort.json — the snapshot the CLI and dashboard read.
//      No key is ever written to any file.
//
// Rate limits: Analyst plan allows 500 calls/min. Megafilter + enrichment run
// at concurrency 8 with retries; OHLCV at concurrency 4.
import { execFile } from 'node:child_process';
import { writeFile, readFile, mkdir } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { CoingeckoClient, GeckoTerminalClient } from '../src/clients.mjs';
import { computeSlices } from '../src/windows.mjs';
import { loadDotEnv } from '../src/dotenv.mjs';
import { fetchJSON, sleep } from '../src/util.mjs';

await loadDotEnv();

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const rawDir = path.join(root, 'data', 'raw');
await mkdir(rawDir, { recursive: true });
await mkdir(path.join(root, 'data'), { recursive: true });

const VIA_HELPER = process.argv.includes('--via-helper');
const CG_HELPER = path.join(
  process.env.HOME || '/home/hatch',
  'workspace/custom-connectors/custom.coingecko/bin/cg.py',
);
const sliceArg = (process.argv.find((a) => a.startsWith('--slice=')) || '').slice('--slice='.length) || null;
const ASSEMBLE_ONLY = process.argv.includes('--assemble');

// Slices: complete censuses of fixed UTC creation windows, computed from the
// run time (src/windows.mjs) — each point of the curve is a different birth
// cohort, and its age label is true as of the fetch. Window lengths are set
// from the measured index density (see docs/API-PROBE.md): recent slices are
// dense (~2,400 pools/hour at 1d, ~1,200/hour at 7d), old slices are sparse
// (~50/hour at 14d, ~20/hour at 30d).
const ALL_SLICES = computeSlices(new Date());
const SLICES = sliceArg ? ALL_SLICES.filter((s) => s.age_label === sliceArg) : ALL_SLICES;
if (sliceArg && !SLICES.length) {
  console.error(`unknown slice: ${sliceArg} (use 1d, 7d, 14d or 30d)`);
  process.exit(1);
}

const CONCURRENCY = 8;

function cgHelperFetch(url) {
  const u = new URL(url);
  const apiPath = u.pathname + u.search;
  return new Promise((resolve, reject) => {
    execFile('python3', [CG_HELPER, apiPath], { timeout: 95000 }, (err, stdout, stderr) => {
      if (err) {
        const e = new Error(`cg.py ${apiPath}: ${(stderr || '').trim().slice(0, 300) || err.message}`);
        e.status = 0;
        reject(e);
        return;
      }
      try {
        resolve(JSON.parse(stdout));
      } catch (e) {
        reject(new Error(`cg.py bad JSON for ${apiPath}: ${e.message}`));
      }
    });
  });
}

async function withRetry(fn, label, tries = 3) {
  let last;
  for (let i = 0; i < tries; i++) {
    try {
      return await fn();
    } catch (e) {
      last = e;
      console.error(`  retry ${i + 1}/${tries} ${label}: ${e.message.slice(0, 160)}`);
      await sleep(2000 * (i + 1));
    }
  }
  throw last;
}

// Simple concurrency pool: run tasks (functions) with at most N in flight.
async function runPool(tasks, n) {
  const results = new Array(tasks.length);
  let next = 0;
  async function worker() {
    while (next < tasks.length) {
      const i = next++;
      try {
        results[i] = { ok: true, value: await tasks[i]() };
      } catch (e) {
        results[i] = { ok: false, error: e };
      }
    }
  }
  await Promise.all(Array.from({ length: Math.min(n, tasks.length) }, worker));
  return results;
}

const fetchStartedAt = new Date().toISOString();
const cg = VIA_HELPER
  ? new CoingeckoClient('via-helper', cgHelperFetch)
  : new CoingeckoClient(process.env.COINGECKO_API_KEY);
const gt = new GeckoTerminalClient(fetchJSON);

async function recordSlice(slice, enrichment) {
  const startMs = new Date(slice.window_start).getTime();
  const endMs = new Date(slice.window_end).getTime();
  const nowMs = Date.now();
  const hourMin = Math.floor((nowMs - endMs) / 3_600_000);
  const hourMax = Math.ceil((nowMs - startMs) / 3_600_000);
  const pools = [];
  const tokenMeta = new Map();
  let page = 1;
  let done = false;
  // Pages are independent (page N = Nth 20-pool chunk, newest first), so fetch
  // in parallel batches of 8; stop once a page's oldest pool predates the slice.
  while (!done && page <= 300) {
    const batch = [];
    for (let p = page; p < page + 8 && p <= 300; p++) batch.push(p);
    const results = await runPool(
      batch.map((p) => async () =>
        withRetry(
          () =>
            cg.megafilter({
              networks: 'solana',
              sort: 'pool_created_at_desc',
              pool_created_hour_min: hourMin,
              pool_created_hour_max: hourMax,
              page: p,
              include: 'base_token,dex',
            }),
          `megafilter ${slice.age_label} p${p}`,
        ),
      ),
      8,
    );
    for (let i = 0; i < batch.length; i++) {
      const p = batch[i];
      const r = results[i];
      if (!r.ok) throw new Error(`megafilter ${slice.age_label} p${p} failed: ${r.error.message}`);
      const res = r.value;
      const rows = res.data || [];
      for (const inc of res.included || []) {
        if (inc.type === 'token') {
          const mint = (inc.id || '').replace(/^solana_/, '');
          tokenMeta.set(mint, { name: inc.attributes?.name || null, symbol: inc.attributes?.symbol || null });
        }
      }
      let oldestInPage = null;
      let inWindow = 0;
      for (const pool of rows) {
        const created = pool.attributes?.pool_created_at;
        if (!created) continue;
        const t = new Date(created).getTime();
        if (oldestInPage === null || t < oldestInPage) oldestInPage = t;
        if (t >= startMs && t < endMs) {
          pools.push(pool);
          inWindow++;
        }
      }
      // Only save pages that are (partly) in-window or needed to reach it.
      if (inWindow > 0 || oldestInPage === null || oldestInPage >= startMs) {
        await writeFile(path.join(rawDir, `cohort-${slice.age_label}-p${p}.json`), JSON.stringify(res, null, 2) + '\n');
      }
      if (rows.length < 20 || (oldestInPage !== null && oldestInPage < startMs)) {
        done = true;
        break;
      }
    }
    page += batch.length;
    console.log(`  ${slice.age_label}: page ${page - 1} reached, ${pools.length} in-window pools so far`);
  }
  console.log(`slice ${slice.age_label}: ${pools.length} pools in window (${slice.window_start}..${slice.window_end})`);

  // Dedupe by base token, then enrich each token with its pools.
  const byMint = new Map();
  for (const p of pools) {
    const mint = (p.relationships?.base_token?.data?.id || '').replace(/^solana_/, '');
    if (!mint) continue;
    if (!byMint.has(mint)) byMint.set(mint, []);
    byMint.get(mint).push(p);
  }
  console.log(`slice ${slice.age_label}: ${byMint.size} distinct tokens in window`);
  const mints = [...byMint.keys()];
  const tasks = mints.map((mint) => async () => {
    const cached = enrichment[mint];
    if (cached && cached.pools) return { mint, pools: cached.pools, cached: true };
    if (cached && (cached.attempts || 0) >= 3) return { mint, pools: null, error: cached.error || 'giving up after 3 attempts' };
    const res = await withRetry(() => cg.tokenPools(mint, 1), `tokenPools ${mint.slice(0, 8)}`);
    const all = res.data || [];
    if (all.length === 20) {
      const res2 = await withRetry(() => cg.tokenPools(mint, 2), `tokenPools ${mint.slice(0, 8)} p2`);
      all.push(...(res2.data || []));
    }
    enrichment[mint] = { pools: all, attempts: (cached?.attempts || 0) + 1 };
    return { mint, pools: all, cached: false };
  });
  const results = await runPool(tasks, CONCURRENCY);
  await writeFile(path.join(rawDir, 'enrichment.json'), JSON.stringify(enrichment, null, 2) + '\n');

  const tokens = [];
  let excludedBeforeWindow = 0;
  let failed = 0;
  for (const r of results) {
    if (!r.ok || !r.value.pools) {
      failed++;
      console.error(`  enrichment failed: ${r.value?.mint || '?'}: ${r.error?.message || r.value?.error || 'no pools'}`);
      continue;
    }
    const { mint, pools: allPools } = r.value;
    const norm = allPools
      .map((p) => ({
        address: p.attributes?.address,
        dex: p.relationships?.dex?.data?.id || null,
        created_at: p.attributes?.pool_created_at,
        reserve_usd: p.attributes?.reserve_in_usd != null ? Number(p.attributes.reserve_in_usd) : null,
        h24_volume_usd: p.attributes?.volume_usd?.h24 != null ? Number(p.attributes.volume_usd.h24) : null,
        h1_volume_usd: p.attributes?.volume_usd?.h1 != null ? Number(p.attributes.volume_usd.h1) : null,
        h24_tx: p.attributes?.transactions?.h24
          ? (p.attributes.transactions.h24.buys || 0) + (p.attributes.transactions.h24.sells || 0)
          : null,
        fdv_usd: p.attributes?.fdv_usd != null ? Number(p.attributes.fdv_usd) : null,
      }))
      .filter((p) => p.created_at)
      .sort((a, b) => new Date(a.created_at) - new Date(b.created_at));
    if (!norm.length) continue;
    const birth = norm[0];
    if (new Date(birth.created_at).getTime() < startMs) {
      excludedBeforeWindow++;
      continue; // born before the window — a later pool is not a birth
    }
    const top = [...norm].sort((a, b) => (b.reserve_usd || 0) - (a.reserve_usd || 0))[0];
    const meta = tokenMeta.get(mint) || {};
    tokens.push({
      slice: slice.age_label,
      mint,
      symbol: meta.symbol || null,
      name: meta.name || null,
      birth_pool_address: birth.address,
      birth_dex: birth.dex,
      birth_created_at: birth.created_at,
      top_pool_address: top.address,
      top_pool_dex: top.dex,
      reserve_usd: top.reserve_usd,
      h24_volume_usd: top.h24_volume_usd,
      h1_volume_usd: top.h1_volume_usd,
      h24_tx_count: top.h24_tx,
      fdv_usd: top.fdv_usd,
      n_pools: norm.length,
      pools: norm,
    });
  }
  console.log(`slice ${slice.age_label}: ${tokens.length} tokens in cohort, ${excludedBeforeWindow} born before window, ${failed} enrichment failures`);
  const partial = {
    slice: {
      age_label: slice.age_label,
      age_days: slice.age_days,
      window_start: slice.window_start,
      window_end: slice.window_end,
      pools_fetched: pools.length,
      tokens_seen: byMint.size,
      excluded_before_window: excludedBeforeWindow,
    },
    tokens,
  };
  await writeFile(path.join(root, 'data', `cohort-${slice.age_label}.json`), JSON.stringify(partial, null, 2) + '\n');
  return partial;
}

async function assemble() {
  const partials = [];
  for (const slice of ALL_SLICES) {
    try {
      partials.push(JSON.parse(await readFile(path.join(root, 'data', `cohort-${slice.age_label}.json`), 'utf8')));
    } catch {
      console.error(`missing partial for slice ${slice.age_label} — run record-cohort.mjs --slice=${slice.age_label} first`);
      process.exit(1);
    }
  }
  const tokens = partials.flatMap((p) => p.tokens);
  // Backfill h1 volume (stricter, age-fair liveness) from the saved enrichment
  // responses — no new API calls: enrichment.json holds the full pool objects.
  let enrichment = {};
  try {
    enrichment = JSON.parse(await readFile(path.join(rawDir, 'enrichment.json'), 'utf8'));
  } catch { /* no enrichment file — h1 stays null */ }
  for (const t of tokens) {
    if (t.h1_volume_usd !== undefined) continue;
    const pools = enrichment[t.mint]?.pools || [];
    const top = pools.find((p) => p.attributes?.address === t.top_pool_address);
    const h1 = top?.attributes?.volume_usd?.h1;
    t.h1_volume_usd = h1 != null ? Number(h1) : null;
  }
  // OHLCV sample: 10 tokens per slice, deterministic stride by mint.
  const ohlcvSamples = [];
  for (const slice of ALL_SLICES) {
    const ts = tokens.filter((t) => t.slice === slice.age_label).sort((a, b) => (a.mint < b.mint ? -1 : 1));
    if (!ts.length) continue;
    const stride = Math.max(1, Math.ceil(ts.length / 10));
    const sample = ts.filter((_, i) => i % stride === 0).slice(0, 10);
    const tasks = sample.map((t) => async () => {
      const res = await withRetry(() => gt.poolOhlcv(t.top_pool_address, { limit: 60 }), `ohlcv ${t.symbol || t.mint.slice(0, 8)}`);
      const rows = res?.data?.attributes?.ohlcv_list || [];
      // OHLCV day rows are buckets starting 00:00 UTC: a row dated D covers
      // trading during calendar day D. A token born during day D therefore
      // counts that row as its day 0, even if the row timestamp (00:00) is
      // a few hours before the birth time. Count by calendar day, not by
      // raw timestamp, or launch-day activity is wrongly excluded.
      const utcDay = (ms) => {
        const d = new Date(ms);
        return Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate());
      };
      const birthDay = utcDay(new Date(t.birth_created_at).getTime());
      const dayMs = 86_400_000;
      const activeDays = new Set();
      let volumeOnDayN = null;
      for (const [tsSec, , , , , v] of rows) {
        const dayIndex = Math.round((utcDay(tsSec * 1000) - birthDay) / dayMs);
        if (dayIndex >= 0 && dayIndex < slice.age_days && v > 0) activeDays.add(dayIndex);
        if (dayIndex === slice.age_days) volumeOnDayN = v;
      }
      // A row dated the day the token turns N, if it exists, is that day's
      // volume; absence of a row means no trade that day (rows exist only on
      // traded days), so volumeOnDayN stays null = no trade on day N.
      const activeDaysCount = activeDays.size;
      return {
        slice: slice.age_label,
        mint: t.mint,
        symbol: t.symbol,
        name: t.name,
        birth_created_at: t.birth_created_at,
        top_pool_address: t.top_pool_address,
        active_days_first_n: activeDaysCount,
        volume_on_day_n_usd: volumeOnDayN,
        ohlcv_rows: rows.length,
        ohlcv: rows,
      };
    });
    const results = await runPool(tasks, 4);
    for (const r of results) {
      if (r.ok) ohlcvSamples.push(r.value);
      else console.error(`  ohlcv failed: ${r.error?.message?.slice(0, 160)}`);
    }
    console.log(`slice ${slice.age_label}: OHLCV sample ${ohlcvSamples.filter((s) => s.slice === slice.age_label).length}/10`);
  }
  const cohort = {
    generated_at: new Date().toISOString(),
    data_as_of: new Date().toISOString(),
    fetch_started_at: fetchStartedAt,
    source: 'CoinGecko API (Pro/Analyst) — pools megafilter + token pools; GeckoTerminal pool OHLCV (keyless)',
    slices: partials.map((p) => p.slice),
    tokens,
    ohlcv_samples: ohlcvSamples,
    examples: null, // pinned in stage 3 after hand-verification of candidates
    methods: {
      cohort_rule: 'Complete census of pools created in each stated UTC window (megafilter, sorted by pool_created_at_desc). Token-level: dedupe by base token; birth = earliest pool; tokens born before the window are excluded; current state = largest-reserve pool.',
      survival_rule: 'Alive at cohort age = largest-reserve pool reserve_in_usd >= $1,000 AND h24 volume_usd > $0, measured at fetch time (cohort age ~N by construction).',
      grouping: 'First DEX = birth DEX. Pump.fun / Raydium LaunchLab / Meteora DBC / Bags.fm are launchpads that appear as DEXes; PumpSwap / Raydium / Orca / Meteora / Manifest / FluxBeam are plain DEXes.',
      limitations: [
        'The megafilter index thins with age (see docs/API-PROBE.md): survival is among pools still listed N days after launch, not among all launches ever.',
        'No historical liquidity endpoint exists: median peak liquidity is UNAVAILABLE; median current reserve is reported instead.',
        'The curve is cross-sectional (a different birth cohort at each age), not the same tokens followed over time.',
      ],
    },
  };
  await writeFile(path.join(root, 'data', 'cohort.json'), JSON.stringify(cohort, null, 2) + '\n');
  console.log(`\nwrote data/cohort.json: ${tokens.length} tokens, ${ohlcvSamples.length} OHLCV samples`);
  for (const s of cohort.slices) {
    console.log(`  ${s.age_label}: pools=${s.pools_fetched} tokens_seen=${s.tokens_seen} excluded_before_window=${s.excluded_before_window} in_cohort=${tokens.filter((t) => t.slice === s.age_label).length}`);
  }
}

console.log(`record-cohort starting ${fetchStartedAt} (via-helper: ${VIA_HELPER})`);
const ping = await withRetry(() => cg.ping(), 'ping');
console.log('ping:', JSON.stringify(ping));

if (ASSEMBLE_ONLY) {
  await assemble();
  process.exit(0);
}

let enrichment = {};
try {
  enrichment = JSON.parse(await readFile(path.join(rawDir, 'enrichment.json'), 'utf8'));
} catch {
  enrichment = {};
}
for (const slice of SLICES) {
  await recordSlice(slice, enrichment);
}
if (!sliceArg) await assemble();
console.log('done.');
