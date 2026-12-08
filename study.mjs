// CLI: print the survival study from the recorded snapshot.
//   node study.mjs            plain-text study
//   node study.mjs --json     the study as JSON
// No network calls, no key needed — everything comes from data/cohort.json.
// Re-record the snapshot live with: node scripts/record-cohort.mjs
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { computeStudy, pickExampleCandidates } from './src/study.mjs';
import { fmtUSD, fmtInt } from './src/util.mjs';

const root = path.dirname(fileURLToPath(import.meta.url));
const cohort = JSON.parse(await readFile(path.join(root, 'data', 'cohort.json'), 'utf8'));
const study = computeStudy(cohort);

if (process.argv.includes('--json')) {
  console.log(JSON.stringify(study, null, 2));
  process.exit(0);
}

const pct = (v) => (v === null || v === undefined ? 'n/a' : `${v.toFixed(1)}%`);
console.log('Launchpad Survival Atlas — survival of Solana launches, by launchpad');
console.log(`Data as of ${study.data_as_of} · Source: CoinGecko API (see README)`);
console.log('');
console.log(`HEADLINE: ${pct(study.headline?.alive_pct)} of the Dec 1 cohort still alive at 7 days (${study.headline?.alive_n}/${study.headline?.n} tokens) — and only ${pct(study.headline?.alive_h1_pct)} traded in the last hour`);
console.log('');
console.log('Survival curve (alive = top-pool liquidity >= $1,000 AND 24h volume > $0):');
console.log('age    n   alive    vol>0   traded<1h  median liq.  median FDV');
for (const s of study.slices) {
  console.log(
    `${s.age_label.padEnd(6)} ${String(s.n).padStart(5)}  ${pct(s.alive_pct).padStart(6)} (${String(s.alive_n).padStart(4)})  ${pct(s.vol_gt0_pct).padStart(6)}  ${pct(s.vol_h1_gt0_pct).padStart(6)}  ${fmtUSD(s.median_reserve_usd).padStart(10)}  ${fmtUSD(s.median_fdv_usd)}`,
  );
}
console.log('');
console.log('Sensitivity — alive % at different liquidity thresholds:');
for (const s of study.slices) {
  console.log(`  ${s.age_label}: $100: ${pct(s.sensitivity['100'].alive_pct)} · $1,000: ${pct(s.sensitivity['1000'].alive_pct)} · $10,000: ${pct(s.sensitivity['10000'].alive_pct)}`);
}
console.log('');
console.log('By first DEX (birth DEX), 30d cohort:');
const d30 = study.slices.find((s) => s.age_label === '30d');
if (d30) {
  for (const row of d30.by_dex) {
    console.log(
      `  ${(row.dex + (row.small_n ? ' (n<5 — too small to read)' : '')).padEnd(28)} n=${String(row.n).padStart(4)} alive ${pct(row.alive_pct).padStart(6)} median liq ${fmtUSD(row.median_reserve_usd)}`,
    );
  }
}
console.log('');
console.log('Index density (pools listed per hour of creation time — see methodology note):');
for (const s of study.slices) {
  console.log(`  ${s.age_label}: ${s.index_pools_per_hour === null ? 'n/a' : s.index_pools_per_hour.toFixed(1)} pools/hour (${s.pools_fetched} pools in a ${((new Date(s.window_end) - new Date(s.window_start)) / 3_600_000).toFixed(2)}h window)`);
}
console.log('');
if (study.ohlcv_samples.length) {
  console.log('OHLCV spot-checks (active days in the first N days after birth):');
  for (const s of study.ohlcv_samples) {
    console.log(`  ${s.slice} ${s.symbol || s.mint.slice(0, 8)}: ${s.active_days_first_n} active days, vol on day N ${fmtUSD(s.volume_on_day_n_usd)} (${s.ohlcv_rows} daily rows)`);
  }
  console.log('');
}
const ex = pickExampleCandidates(cohort);
console.log('Example candidates (verify live before pinning into the snapshot):');
console.log(`  survivor (30d, most volume): ${ex.survivor30 ? `${ex.survivor30.symbol || ex.survivor30.mint.slice(0, 8)} — liq ${fmtUSD(ex.survivor30.reserve_usd)}, 24h vol ${fmtUSD(ex.survivor30.h24_volume_usd)}, born ${ex.survivor30.birth_dex} ${ex.survivor30.birth_created_at}` : 'none'}`);
console.log(`  dead (7d): ${ex.dead7 ? `${ex.dead7.symbol || ex.dead7.mint.slice(0, 8)} — liq ${fmtUSD(ex.dead7.reserve_usd)}, 24h vol ${fmtUSD(ex.dead7.h24_volume_usd)}, born ${ex.dead7.birth_dex} ${ex.dead7.birth_created_at}` : 'none'}`);
console.log(`  graduated (Pump.fun birth, lives on another DEX): ${ex.graduated ? `${ex.graduated.symbol || ex.graduated.mint.slice(0, 8)} — now on ${ex.graduated.top_pool_dex}, liq ${fmtUSD(ex.graduated.reserve_usd)}, 24h vol ${fmtUSD(ex.graduated.h24_volume_usd)}` : 'none'}`);
console.log('');
console.log(`Cohort: ${fmtInt(study.total_tokens)} tokens across ${study.slices.length} slices.`);
console.log('Limitations: survival is among pools still listed by CoinGecko N days after launch;');
console.log('the curve is cross-sectional (different birth cohorts per age); median peak liquidity');
console.log('is UNAVAILABLE (no historical liquidity endpoint). See README + docs/API-PROBE.md.');
