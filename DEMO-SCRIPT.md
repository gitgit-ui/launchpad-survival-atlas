# Demo video script — Launchpad Survival Atlas (3 minutes)

Target: a judge who has never seen the app. Show the real dashboard running,
no slides. Total ≤ 3:00. Record at 1280×720. Silent video with burned-in
captions (cloud TTS is blocked from this VM — no voiceover). The dashboard
works with no API key — it reads the recorded snapshot, exactly as the judge
will see it.

Figures move if the snapshot is re-recorded — read them off the screen; the
values below are what was seen when this script was written (snapshot recorded
2026-12-08, data as of 2026-12-08).

## 0:00–0:08 — Hook (browser, `http://localhost:3000`)

- Open the app. One line on camera: "Launchpad Survival Atlas — of every
  Solana token launched in an hour, how many are still alive?"
- Point at the headline: "2.3% of the Dec 1 cohort were still alive at 7 days
  — 11 of 474 tokens. Only 1.1% traded in the last hour."

## 0:08–0:55 — Act 1: the curve (browser)

- 0:08–0:20 — Hold on the survival curve. "Four birth cohorts, four ages:
  19.4% alive at day 1, 2.3% at day 7, 16.3% at day 14, 19.2% at day 30."
- 0:20–0:35 — Point at the 7-day bar, the tiny red sliver. "The curve goes
  *up* after day 7 — and that is the finding, not a mistake. The list itself
  thins out: the CoinGecko index lists 2,076 pools per hour of creation time
  at day 1 and only 15 per hour at day 30. Dead pools drop out of the index,
  so the old cohorts are pre-filtered survivors. That is why the 7-day number
  is the headline — biggest n, most complete census."
- 0:35–0:45 — Sensitivity table. "The $1,000 cutoff is not doing the work:
  at $100 it is 2.7%, at $10,000 it is 0.2%. The answer is 2–3% however you
  cut it."
- 0:45–0:55 — Day-1 caveat. "Day 1 is an upper bound — at 25 hours old, 24h
  volume covers launch day. Only 4.8% traded in the last hour."

## 0:55–1:35 — Act 2: by launchpad (browser)

- Click the age buttons: 7d, then 30d. "By first DEX, at 7 days: Pump.fun
  2.5% of 394, Meteora DAMM v2 3.4% of 29, everything else 0%. No launchpad
  stands out — they all kill about 97%."
- Point at the small-n flags. "At 30 days most groups are n under 5, and the
  page says so instead of pretending those cells mean something."
- Scroll to the density table. "This is the index thinning, in one table:
  2,076, 511, 55, 15 pools per hour."

## 1:35–2:25 — Act 3: three launches, traced (browser)

- 1:35–1:55 — PURRPS, the survivor. "Launched Nov 8 with $50,444 on day one,
  then almost silent for three weeks — $0.03, $0.06 — then $806 on day 30.
  Alive, on a thread: 4 active days in 30."
- 1:55–2:10 — LMSM, the graduate. "Born on Pump.fun, graduated five minutes
  later — the API itself records it: 100%, completed 00:53:15, migrated to
  PumpSwap. Launch day $1.61M; a week later still trading, $11,944 in 24h."
- 2:10–2:25 — JENSEN, the dead launch. "One pool, $359,162 on launch day,
  price printed $25.69 — then nothing. A week later the pool holds
  $0.00000028. Its FDV still prints $25.7B from that stale close, which is
  why we never report FDV for a dead token."

## 2:25–2:45 — Act 4: the CLI + how it runs (browser-rendered terminal)

- Switch to a terminal view. Run:
  - `node study.mjs` — same study, plain text. (The output shown is verbatim
    from a real run executed during the recording session.)
  - `node study.mjs --json` — "the whole study as JSON, for anyone who wants
    to check the arithmetic."
- Say: "Node 20+, zero dependencies, no build step, no key needed — the
  dashboard reads the recorded snapshot. The cohort is downloadable as CSV
  from the page, and the README lists every endpoint and every limitation."

## 2:45–2:55 — Close (end card)

- One line: "Launchpad Survival Atlas — 763 real launches, one honest
  answer: about 2 in 100 survive a week. Repo, README and screenshots are
  in the submission."
- End card: repo URL (fill in after the user creates the GitHub repo).

## Recording checklist

- [ ] Start the server first: `node server.mjs` (port 3000).
- [ ] No API key set — the demo must work exactly as the judge will see it.
- [ ] Check the dashboard loads before recording (the fetch is local; it
      should render in under a second).
- [ ] Keep the mouse still on each number while you read it; scroll slowly.
- [ ] Do not show `.env`, keys, or terminal history with secrets.
- [ ] Start every act on the headline — never scroll past it first.
