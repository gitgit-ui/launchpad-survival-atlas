// Rendering helpers shared by the server: CSV export + the shareable takeaway.
// No network, no key — everything is derived from the recorded snapshot.
import { computeStudy } from './study.mjs';

function csvCell(v) {
  if (v === null || v === undefined) return '';
  const s = String(v);
  return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

/** Full cohort table as CSV (judges love verifiable data). */
export function cohortCsv(cohort) {
  const header = [
    'slice', 'mint', 'symbol', 'name', 'birth_dex', 'birth_created_at',
    'top_pool_dex', 'top_pool_address', 'reserve_usd', 'h24_volume_usd', 'h1_volume_usd',
    'h24_tx_count', 'fdv_usd', 'n_pools', 'alive_at_1000',
  ];
  const lines = [header.join(',')];
  for (const t of cohort.tokens) {
    const alive = t.reserve_usd >= 1000 && (t.h24_volume_usd || 0) > 0 ? 'yes' : 'no';
    lines.push([
      t.slice, t.mint, t.symbol, t.name, t.birth_dex, t.birth_created_at,
      t.top_pool_dex, t.top_pool_address, t.reserve_usd, t.h24_volume_usd, t.h1_volume_usd,
      t.h24_tx_count, t.fdv_usd, t.n_pools, alive,
    ].map(csvCell).join(','));
  }
  return lines.join('\n') + '\n';
}

/** One-line shareable takeaway, computed from the study (never hand-written). */
export function shareText(cohort) {
  const study = computeStudy(cohort);
  const h = study.headline;
  const d30 = study.slices.find((s) => s.age_label === '30d');
  const pct = (v) => (v === null || v === undefined ? 'n/a' : `${v.toFixed(1)}%`);
  const parts = [];
  if (h) parts.push(`${pct(h.alive_pct)} of Solana launches are still alive at ${h.age_label} (${h.alive_n}/${h.n} tokens)`);
  // No launchpad is crowned: at 7d every launchpad sits at 0–3%, and at 30d
  // every group but one is n<5. The second number is the listed-set rate.
  if (d30) parts.push(`${pct(d30.alive_pct)} of the listed Nov 8 cohort alive at 30d (${d30.alive_n}/${d30.n})`);
  return `${parts.join(' — ')}. Data: CoinGecko API, ${cohort.data_as_of.slice(0, 10)}.`;
}
