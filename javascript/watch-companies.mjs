// Diff a shortlist of companies between runs: which roles opened, which closed.
//
// This works because `companySlug:jobId` is stable for as long as a posting is open. Comparing on
// anything else — title, URL, a hash of the row — produces false churn the moment an employer fixes
// a typo in a job title.
//
//   export APIFY_TOKEN=...
//   node watch-companies.mjs databricks stripe figma
//
// Run it on a schedule and the second run onwards prints the delta. State lives in ./watch-state.json.

import { readFileSync, writeFileSync, existsSync } from 'node:fs';

const TOKEN = process.env.APIFY_TOKEN;
if (!TOKEN) {
  console.error('Set APIFY_TOKEN — https://console.apify.com/settings/integrations');
  process.exit(1);
}

const companies = process.argv.slice(2);
if (!companies.length) {
  console.error('Usage: node watch-companies.mjs <slug-or-careers-url> [more...]');
  process.exit(1);
}

const STATE = 'watch-state.json';
const ACTOR = 'starbright_overlap~ats-job-feed';

const rows = await (await fetch(
  `https://api.apify.com/v2/acts/${ACTOR}/run-sync-get-dataset-items?token=${TOKEN}`,
  {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      companies,
      // Watching named companies means you want their whole board, not a freshness slice.
      postedWithinDays: 3650,
      // Billed per row; MAX_ROWS lets you widen this once you know how big the boards are.
      maxJobs: Number(process.env.MAX_ROWS ?? 1000),
      maxJobsPerCompany: Number(process.env.MAX_ROWS ?? 1000),
      includeDescription: false,
    }),
  },
)).json();

if (!Array.isArray(rows)) {
  console.error('Unexpected response:', JSON.stringify(rows).slice(0, 300));
  process.exit(1);
}

const key = (r) => `${r.companySlug}:${r.jobId}`;
const now = new Map(rows.map((r) => [key(r), r]));
const previous = existsSync(STATE)
  ? new Map(Object.entries(JSON.parse(readFileSync(STATE, 'utf8'))))
  : null;

if (!previous) {
  console.log(`Seeded with ${now.size} open roles across ${companies.length} companies.`);
  console.log('Run again later to see what changed.');
} else {
  const opened = [...now.values()].filter((r) => !previous.has(key(r)));
  const closed = [...previous.entries()].filter(([k]) => !now.has(k)).map(([, r]) => r);

  console.log(`${now.size} open now · ${opened.length} opened · ${closed.length} closed\n`);
  for (const r of opened) console.log(`  + ${r.company} — ${r.title} — ${r.location ?? ''}\n      ${r.applyUrl}`);
  for (const r of closed) console.log(`  - ${r.company} — ${r.title}`);
  if (!opened.length && !closed.length) console.log('  (no change)');
}

// Keep only what the diff needs, so the state file stays small over months of runs.
writeFileSync(STATE, JSON.stringify(Object.fromEntries(
  [...now.entries()].map(([k, r]) => [k, {
    company: r.company, title: r.title, location: r.location, applyUrl: r.applyUrl,
  }]),
)));
