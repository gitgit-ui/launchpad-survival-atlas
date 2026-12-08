# API Probe — Launchpad Survival Atlas

Probed live on **2026-12-08 ~01:30–02:00 UTC** with the hackathon Coingecko Analyst key
(via `python3 ~/workspace/custom-connectors/custom.coingecko/bin/cg.py`, Pro host
`pro-api.coingecko.com`). Ping answered `{"gecko_says": "(V3) To the Moon!"}`.
No key is stored, pasted, or logged anywhere in this repo.

Raw probe responses are saved under `data/raw/` (filenames below). They contain no keys.

## What works

### 1. Pools Megafilter — the birth list
`GET /api/v3/onchain/pools/megafilter?networks=solana&sort=pool_created_at_desc&pool_created_hour_min=<min>&pool_created_hour_max=<max>&page=<n>&include=base_token,dex`
- Analyst plan only (per Coingecko docs). Works with the hackathon key.
- 20 pools per page, sorted newest-first by `pool_created_at`.
- `pool_created_hour_min/max` filter by pool age **in hours** (relative to now).
- Each pool carries: `address`, `name`, `pool_created_at`, `reserve_in_usd` (current
  liquidity), `volume_usd` (m5/m15/m30/h1/h6/h24), `transactions` (same windows),
  `fdv_usd`, `market_cap_usd`, `price_change_percentage`.
- Relationships give `base_token` (id `solana_<mint>`, plus name/symbol in `included`),
  `quote_token`, `network`, and `dex` (id + name in `included`).
- DEX ids seen in probes: `pump-fun`, `pumpswap`, `raydium`, `raydium-launchlab`,
  `raydium-clmm`, `meteora`, `meteora-dbc`, `meteora-damm-v2`, `manifest`, `orca`,
  `fluxbeam`, `bags-fm`. These ARE the launchpad attribution: Pump.fun, Raydium
  LaunchLab, Meteora DBC and Bags.fm appear as DEXes. There is no separate
  "launchpad" field in the list response.
- `launchpad_details` is **NOT** in the megafilter list response.

### 2. Single pool — graduation info (pump-fun only)
`GET /api/v3/onchain/networks/solana/pools/{address}`
- Same fields as the list, plus `launchpad_details` for Pump.fun bonding-curve pools:
  `{ graduation_percentage, completed, completed_at, migrated_destination_pool_address }`.
  Example (RSI pool `AGpzv3…`, probed live): graduation 19.9%, not completed.
- Non-pump-fun pools return `launchpad_details: null` (verified on a PumpSwap pool).
- So graduation/migration is checked via the token-pools endpoint, not this field.

### 3. Token pools — the migration fix (essential)
`GET /api/v3/onchain/networks/solana/tokens/{mint}/pools?page=1`
- Returns ALL pools for a token, most liquid first, each with `pool_created_at`,
  `reserve_in_usd`, `volume_usd`, `dex`.
- **Proven live:** TURKEYGUY (`8SQXVMEf…`) has a Pump.fun pool created
  2026-11-08T00:16:10Z with reserve **$0.00** and a PumpSwap pool created
  2026-11-08T00:59:55Z with reserve **$1,179.17**. The token was born on Pump.fun
  and graduated to PumpSwap 44 minutes later. A pool-level cohort would count this
  token twice (once dead, once alive). The study is therefore **token-level**:
  birth = earliest pool for the token, current state = largest-reserve pool.
- RSI (`9AmoEjBu…`) has a single pool — its bonding curve, reserve $1,756.78,
  h24 volume $138.00, 11 trades — alive at 30d by our rule, graduation 19.9%.

### 4. Pool OHLCV history — GeckoTerminal, keyless
`GET https://api.geckoterminal.com/api/v2/networks/solana/pools/{address}/ohlcv/day?aggregate=1&limit=30`
- Daily `[timestamp, open, high, low, close, volume_usd]` rows, newest first.
- **Only days with trading activity return a row** (RSI: 19 rows for a 30-day-old pool).
- Cross-check passed: RSI's newest OHLCV row (2026-12-07) has volume $138.00, exactly
  equal to the megafilter `h24 volume_usd` $138.00. OHLCV is the historical record
  for "traded on day N" checks and for the worked examples.
- Launch-day volume is visible: RSI traded $67,483.89 on its launch day (2026-11-08),
  then $2.96–$354/day in its fourth week.

## Density gradient — the index thins with age (read this before trusting the 30d n)

Pools returned per hour of creation time, measured from page spans:

| Pool age at fetch | Window probed | Pools/hour in index |
|---|---|---|
| ~2 days | 2026-12-06 01:33 | ~1,800/hr (20 pools in 39 s) |
| ~7 days | 2026-12-01 01:10–01:32 | ~550–1,400/hr (60 pools in 90 s at the burst; ~530/hr over 7.5 h) |
| ~15 days | 2026-11-23 01:08–01:32 | ~50/hr (20 pools in 24 min) |
| ~30 days | 2026-11-07 13:26–2026-11-08 01:30 | ~20/hr (200 pools in ~12 h) |

The 30-day window (720–744 h) has **fewer than 500 pools in total** (page 25 is empty).
The 7-day window (168–192 h) still returns pools on page 200 (4,000+ pools).

**What this means:** the megafilter does not return a complete census of old launches.
Either old pools drop out of the index as they die, or launch volume was genuinely much
lower a month ago — this API cannot distinguish the two. The study therefore reports
survival **among pools still listed by CoinGecko N days after launch**, says so on the
page and in the README, and treats the density gradient itself as a secondary finding,
not as a survival rate. Dead pools DO remain listed at every age (e.g. 30d page 1:
RDC pool, reserve $2,144, h24 volume $0.00), so the listed set is not "survivors only" —
but it is not the full birth cohort either.

Spot-check of "alive" (reserve ≥ $1,000 AND h24 volume > $0) on probe pages:
2d p1: 1/20 · 7d p1: 0/20 (newest 30 s of a mass-mint burst, all untouched $1,584.02
bonding curves, h24 volume $0) · 15d p1: 5/20 · 30d p1–p3: 5–6/20 each.

## What the API cannot tell us (stated as UNAVAILABLE, never filled in)

- **Historical liquidity.** No endpoint returns a pool's reserve at a past date.
  "Median peak liquidity" is therefore UNAVAILABLE; the study reports median
  *current* reserve and median FDV instead, and says so.
- **A complete birth census older than ~48 h.** `new_pools` covers only the past
  48 h; the megafilter is the only older birth list and it thins with age (above).
- **Individual token lifetimes.** One fetch gives one snapshot per token. The survival
  curve is therefore **cross-sectional** (a different birth cohort at each age:
  1d / 7d / 14d / 30d slices), not the same tokens followed over time. Stated on the page.
- **Exact-age snapshots.** There is no "pool state at age N" endpoint. The study uses
  the pool's current state at fetch time, when the cohort's age is ~N by construction
  (creation window + fetch time), and labels each point with its actual age.

## Design locked in from this probe

- Cohorts: complete censuses of fixed creation slices (UTC) — Day 1: 2026-12-07
  01:00–01:15 · Day 7: 2026-12-01 00:00–02:00 · Day 14: 2026-11-24 00:00–02:00 ·
  Day 30: 2026-11-08 00:00–02:00. Fetched via megafilter hour bounds, filtered
  client-side to the exact slice.
- Token-level: dedupe by base token; birth = earliest pool (token-pools endpoint);
  exclude tokens born before the slice; current state = largest-reserve pool.
- Alive at age N = largest-pool reserve ≥ $1,000 AND its h24 volume > $0.
  Sensitivity at $100 / $1,000 / $10,000. Also report each condition separately.
- Grouping = first DEX (birth DEX), with a launchpad mapping note: Pump.fun,
  Raydium LaunchLab, Meteora DBC, Bags.fm are launchpads that appear as DEXes;
  PumpSwap / Raydium / Orca / Meteora / Manifest / FluxBeam are plain DEXes.
- Examples + a 10-token OHLCV sample per slice, hand-checked against live data.
