# Launchpad Survival Atlas — how many Solana launches are still alive?

A dashboard for the **Coingecko Long Tail hackathon** ("Analytics, Data & Media with
Coingecko Data", Superteam Earn). It follows Solana tokens from launch and shows how
many still have real liquidity after 1, 7, 14 and 30 days, by launchpad — from a
real, recorded cohort of 763 tokens, not from a model or a guess.

**The headline: only 2.3% of the Dec 1 cohort were still alive at 7 days (11 of 474
tokens), and only 1.1% had traded in the last hour.** At 30 days, 19.2% of the
listed Nov 8 cohort were alive (5 of 26) — but that set is small and pre-filtered
by the index, so the 7-day number is the headline. No launchpad stands out: at 7
days every launchpad sits at 0–3%.

No trading, no wallet funding, no live transactions — this only reads public data.

## Quick start

Requires **Node 20+**. Zero dependencies, no build step. No API key needed — the
dashboard and the CLI run fully offline from the recorded snapshot in
`data/cohort.json`.

```bash
# CLI — print the study
node study.mjs
node study.mjs --json

# Web UI — single page: headline first, then four separate cohort cards
# (7-day point first — not one continuous curve), the by-launchpad table
# with launch-share bars, three traced launches, and the methodology box.
# Tables scroll horizontally on small screens; the by-DEX table drops its
# two least-essential columns on mobile so Alive % stays visible.
node server.mjs             # serves http://localhost:3000
# or: PORT=8080 node server.mjs
```

## Screenshots

![Launchpad Survival Atlas — headline and curve](screenshots/atlas-top.png)
![Launchpad Survival Atlas — full dashboard](screenshots/atlas-full.png)

## What the study found (recorded 2026-12-08, data as of 2026-12-08)

Survival rule: a token is alive when its largest-reserve pool has liquidity
≥ $1,000 **and** 24h volume > $0. Each point is a different birth cohort.

| Age | Cohort window (UTC) | n | Alive | Traded in last hour |
|---|---|---|---|---|
| 1d | 2026-12-07 01:00–01:05 | 165 | 19.4% (32) | 4.8% |
| 7d | 2026-12-01 00:00–01:00 | 474 | **2.3% (11)** | 1.3% |
| 14d | 2026-11-24 00:00–02:00 | 98 | 16.3% (16) | 8.2% |
| 30d | 2026-11-08 00:00–02:00 | 26 | 19.2% (5) | 7.7% |

The curve rises after day 7 — not because tokens come back to life, but because
the CoinGecko index sheds dead pools as they age (2,076 pools listed per hour of
creation time at 1d, 511 at 7d, 55 at 14d, 15 at 30d). The 7-day point is the
most trustworthy: the largest n and the most complete census. The day-1 point is
an upper bound: at ~25 hours old, “24h volume” covers the token’s whole life
including launch-day trading — only 4.8% had traded in the last hour.

By first DEX at 7 days: Pump.fun 2.5% (10/394), Meteora DAMM v2 3.4% (1/29),
everything else 0%. The median 7-day token holds $1.48K of liquidity — the
typical launch is an untouched bonding curve, not a market.

Three launches, traced day by day (all re-checked live, see below):

- **PURRPS — the survivor (30d).** Launched Nov 8 with $50,444 of volume on day
  one, went almost silent for three weeks ($0.03, $0.06), then traded $806 on
  Dec 7. Alive, on a thread: 4 active days in 30.
- **LMSM — the graduate (7d).** Born on Pump.fun Dec 1 00:48:26 UTC, graduated
  5 minutes later — the API itself records graduation 100%, completed 00:53:15,
  migrated to PumpSwap. Launch day did $1.61M; a week later it still trades
  ($11,944 in 24h, $8,440 in the last hour).
- **JENSEN — the dead launch (7d).** One PumpSwap pool. Launch day did $359,162
  and printed $25.69 — then nothing. A week later the pool holds $0.00000028.
  Its FDV still prints as $25.7B from that stale close, which is why this study
  never reports FDV for a dead token.

## How the study works

- **Cohorts.** A complete census of pools created in each stated UTC window
  (CoinGecko pools megafilter, sorted by pool creation time). Token-level:
  deduplicated by mint; birth = the token’s earliest pool; tokens born before
  the window are excluded (42 across the four slices — mostly migrations whose
  later pool fell in the window); current state = the token’s largest-reserve
  pool. That last step matters: a Pump.fun token can graduate to PumpSwap,
  leaving a $0 birth pool behind while the token lives on.
- **Grouping.** First DEX = birth DEX. Pump.fun, Raydium LaunchLab, Meteora DBC
  and Bags.fm are launchpads that appear as DEXes; PumpSwap, Raydium, Orca,
  Meteora, Manifest and FluxBeam are plain DEXes. Groups with n < 5 are flagged
  “too small to read”, not hidden.
- **Sensitivity.** Survival is also computed at $100 and $10,000 liquidity, so
  the headline is not an artefact of one cutoff — and the share that traded in
  the last hour is shown alongside, as a stricter, age-fair check.
- **Spot-checks.** 10 random tokens per cohort have their daily OHLCV history
  recorded (median active days: 1d: 1 of 1 · 7d: 1 of 7 · 14d: 7 of 14 ·
  30d: 2 of 30). A token that trades on only 1–2 days of its first week was
  never really alive.
- **Download.** The full cohort is downloadable as CSV (`/api/cohort.csv`) or
  JSON (`/api/cohort.json`) from the dashboard — every number on the page can
  be re-derived from `data/cohort.json` + the rule in `src/study.mjs`.

## How Coingecko API is used

Coingecko is the core data source. **Host selection:** with a key the client uses
`pro-api.coingecko.com/api/v3` (the hackathon Analyst key is a Pro key); without
a key it uses `api.coingecko.com/api/v3`. If a key is rejected on one host
(400/10010 or 401), the client retries once on the other host.

| Endpoint | Feeds |
|---|---|
| `GET /ping` | Live Coingecko check |
| `GET /onchain/pools/megafilter?networks=solana&sort=pool_created_at_desc&pool_created_hour_min=&pool_created_hour_max=` | Cohort intake — pools by creation time (Analyst plan only). 20/page; `include=base_token,dex` gives the token and its first DEX |
| `GET /onchain/networks/solana/tokens/{mint}/pools` | Birth check + current state per token (earliest pool, largest-reserve pool) |
| `GET /onchain/networks/solana/pools/{address}` | `launchpad_details` — Pump.fun graduation % / completed / migrated destination pool (only present for bonding-curve pools) |
| GeckoTerminal `GET /networks/solana/pools/{address}/ohlcv/day` | Daily volume history — the “traded on day N” record (keyless; rows exist only on traded days) |

The probe that established all of this — including what the API *cannot* tell us —
is in `docs/API-PROBE.md`, with the raw probe responses under `data/raw/`.

## How Solana is used

- **All data is Solana onchain data:** every pool, token and OHLCV row is a Solana
  DEX pool, keyed by Solana mint and pool addresses. The study is a study of
  Solana launches specifically — no other chain is included.
- **Solana addresses are the identifiers:** tokens are deduplicated by mint,
  pools by pool address, and the three worked examples show their full mints so
  a judge can re-fetch each one (symbols are not unique — four different tokens
  in the cohort are all called LMSM).
- No wallet, no signing, no transactions — read-only public data.

## Project structure

```
study.mjs                 CLI: node study.mjs [--json]
server.mjs                Web UI (node:http): / , /api/study, /api/cohort.json, /api/cohort.csv, /api/health
public/index.html         Single-page dashboard (no external assets)
src/
  study.mjs               computeStudy: curve, by-DEX table, sensitivity, example picks (pure, no network)
  clients.mjs             CoingeckoClient (Pro/public host fallback), GeckoTerminalClient
  render.mjs              cohortCsv + shareText (computed from the study, never hand-written)
  util.mjs                formatting, fetchJSON (timeout + 429 retry), isSolanaAddress
  windows.mjs             computeSlices(now): cohort windows computed from the run date (pure, tested)
scripts/record-cohort.mjs   Re-record data/cohort.json live (needs a key; --slice / --assemble for chunked runs)
scripts/test-study.mjs      Unit tests: node --test scripts/test-study.mjs
scripts/test-windows.mjs    Window tests (fixed now): node --test scripts/test-windows.mjs
scripts/screenshot.mjs      Headless-Chromium screenshots into screenshots/
data/cohort.json          Recorded snapshot (763 tokens, 39 OHLCV samples, 3 verified examples)
data/raw/                 Raw API responses (megafilter pages, enrichment cache, verify files)
docs/API-PROBE.md         What each endpoint actually returns, and what the API cannot tell us
screenshots/              Dashboard screenshots from headless runs
DEMO-SCRIPT.md            Shot-by-shot plan for the 3-minute demo video
```

## Re-recording the cohort

The snapshot is dated — re-record it before submitting if more than a day has
passed, so the judge sees fresh numbers. The four slice windows are computed
from the run date (see `src/windows.mjs`: each window ends ~1/7/14/30 days
before the run, floored to the UTC hour), so a re-record always labels each
cohort by its true age. You need a Coingecko API key (the
hackathon Analyst key is free until 31 Dec 2026; form: <https://tally.so/r/4arjxO>,
fill it in by 12 Dec 2026, 23:59 UTC).

```bash
cp .env.example .env        # then put your key in .env, or:
export COINGECKO_API_KEY=your_key_here
node scripts/record-cohort.mjs          # all slices + assemble (~5 min)
# or, one slice at a time (each writes data/cohort-<label>.json):
node scripts/record-cohort.mjs --slice=7d
node scripts/record-cohort.mjs --assemble
```

**Never commit a key.** The repo ships only `.env.example` (placeholder, no real
key). On the build machine the key is held by the Coingecko connector, so the
record script there runs with `--via-helper` (calls go through the connector
helper instead of a key in the environment); judges use the `.env` path above.

## Verification (hand-checked, 2026-12-08)

Five tokens were re-fetched live and compared against the snapshot (raw files
under `data/raw/verify-*`):

| Token | Check | Result |
|---|---|---|
| PURRPS (30d survivor) | token pools + OHLCV | Exact match (liq $1,364.38, vol $806.40); 4 active days: launch $50,443.86, then $0.03 / $0.06 / $806.40 |
| LMSM (graduated) | token pools + birth-pool `launchpad_details` + OHLCV | Graduation proven by the API: 100%, completed 2026-12-01T00:53:15Z, migrated to PumpSwap `H4jeJ9…`; launch day $1.61M |
| JENSEN (dead) | token pools + OHLCV | Exact match (reserve $0.00000028, vol $0); OHLCV has exactly 1 row — launch day $359,161.80 |
| RSI (30d) | token pools + OHLCV (probe) | 19 active days in 30; launch $67,483.89, recent days $3–$138 |
| OTF (7d) | token pools | Live liq $11,041.06 vs snapshot $11,031.76 — small drift from a moving market, as expected |

## Limitations (stated honestly)

- **Survival is among pools still listed N days after launch**, not among all
  launches ever — the megafilter index thins with age (2,076 → 15 pools/hour
  from 1d to 30d), and the API cannot say whether that is death or de-indexing.
- **The curve is cross-sectional** (a different birth cohort at each age), not
  the same tokens followed over time.
- **No historical liquidity endpoint exists**: median *peak* liquidity is
  UNAVAILABLE; median *current* reserve is reported instead.
- **The 30d cohort is small (n=26)** — its by-launchpad cells are mostly n<5
  and are flagged, not read as findings.
- **The day-1 point is an upper bound** (24h volume covers launch day).
- **FDV is not reported for dead tokens** — a drained pool can print a huge FDV
  from a stale close price.
