// Web UI server — zero dependencies, Node 20+ (node:http only).
//   GET /                  the single-page dashboard
//   GET /api/study         the computed study as JSON
//   GET /api/cohort.json   the raw recorded snapshot
//   GET /api/cohort.csv    the cohort table as CSV
//   GET /api/health        { ok, hasSnapshot, tokens, generated_at }
// Run:  node server.mjs            (PORT env or 3000)
// The dashboard works fully offline from data/cohort.json — no API key needed.
// To re-record the snapshot live: node scripts/record-cohort.mjs (needs a key).
//
// Freshness: the HTML and the snapshot are read from disk on EVERY request,
// never cached in memory. An HTML edit or a snapshot re-record is served by
// the running server immediately, with no restart. The files are small
// (HTML ~21KB, cohort ~848KB) and this is a judge demo server, not high
// traffic, so the per-request read is the simplest correct choice.
import http from 'node:http';
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { computeStudy } from './src/study.mjs';
import { cohortCsv, shareText } from './src/render.mjs';

const PORT = Number(process.env.PORT || 3000);
const root = path.dirname(fileURLToPath(import.meta.url));
const cohortPath = path.join(root, 'data', 'cohort.json');
const indexPath = path.join(root, 'public', 'index.html');

/** Read the snapshot fresh from disk. Returns { cohort, error }. */
async function loadCohort() {
  try {
    return { cohort: JSON.parse(await readFile(cohortPath, 'utf8')), error: null };
  } catch (e) {
    return { cohort: null, error: e.message };
  }
}

const server = http.createServer(async (req, res) => {
  try {
    const url = new URL(req.url, `http://${req.headers.host}`);
    if (url.pathname === '/') {
      // The page must serve even when the snapshot is missing/corrupt.
      const indexHtml = await readFile(indexPath, 'utf8');
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
      res.end(indexHtml);
      return;
    }
    if (url.pathname === '/api/health') {
      const { cohort, error } = await loadCohort();
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({
        ok: Boolean(cohort),
        hasSnapshot: Boolean(cohort),
        tokens: cohort ? cohort.tokens.length : 0,
        generated_at: cohort ? cohort.generated_at : null,
        error,
      }));
      return;
    }
    const { cohort, error } = await loadCohort();
    if (!cohort) {
      res.writeHead(503, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ error: `No cohort snapshot yet: ${error}. Run: node scripts/record-cohort.mjs (needs COINGECKO_API_KEY).` }));
      return;
    }
    if (url.pathname === '/api/study') {
      const study = computeStudy(cohort);
      study.share_text = shareText(cohort);
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify(study, null, 2));
      return;
    }
    if (url.pathname === '/api/cohort.json') {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify(cohort, null, 2));
      return;
    }
    if (url.pathname === '/api/cohort.csv') {
      res.writeHead(200, { 'Content-Type': 'text/csv; charset=utf-8', 'Content-Disposition': 'attachment; filename="launchpad-survival-cohort.csv"' });
      res.end(cohortCsv(cohort));
      return;
    }
    res.writeHead(404, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ error: 'Not found' }));
  } catch (e) {
    res.writeHead(500, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ error: e.message }));
  }
});

// Startup log only — the snapshot state shown here is a one-time read for
// the log line; serving always re-reads from disk (see above).
const { cohort: startupCohort } = await loadCohort();
server.listen(PORT, () => {
  console.log(`Launchpad Survival Atlas running at http://localhost:${PORT}`);
  console.log(startupCohort ? `Snapshot: ${startupCohort.tokens.length} tokens, recorded ${startupCohort.generated_at}` : 'WARNING: no data/cohort.json yet — run node scripts/record-cohort.mjs');
});
