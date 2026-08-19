// Postings that actually publish a pay range, pulled out as numbers.
//
// Worth knowing before you build a salary dataset off applicant tracking systems: eight of the ten
// platforms publish no pay field at all, and no scraper can invent one. Only two do.
//
//   Pinpoint — separate minimum, maximum, currency and period. About 37% of postings fill them in.
//   Breezy   — one free-text string the employer typed, e.g. "$70,000 – $85,000 / year".
//   Ashby    — a tier summary, e.g. "$211.4K – $290.6K • Offers Equity".
//
// This reads Pinpoint, because numbers you can compare beat a sentence you have to parse, then
// normalises everything to an annual figure so roles priced by the hour are comparable.
//
//   export APIFY_TOKEN=...
//   node salary-data.mjs                 # everything with a range
//   node salary-data.mjs nurse engineer  # only titles matching these

const TOKEN = process.env.APIFY_TOKEN;
if (!TOKEN) {
  console.error('Set APIFY_TOKEN — https://console.apify.com/settings/integrations');
  process.exit(1);
}

const keywords = process.argv.slice(2);
const ACTOR = 'starbright_overlap~pinpoint-jobs-scraper';

const rows = await (await fetch(
  `https://api.apify.com/v2/acts/${ACTOR}/run-sync-get-dataset-items?token=${TOKEN}`,
  {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      ...(keywords.length ? { keywords } : {}),
      // Pinpoint publishes no posting date, so a freshness window would drop everything.
      postedWithinDays: 3650,
      maxJobs: Number(process.env.MAX_ROWS ?? 500),
      maxBoards: 400,
    }),
  },
)).json();

if (!Array.isArray(rows)) {
  console.error('Unexpected response:', JSON.stringify(rows).slice(0, 300));
  process.exit(1);
}

// "45000–55000 GBP annual" or "16 USD hour" — the Actor already collapsed a fixed rate to one number.
const HOURS_PER_YEAR = 2080;
const PERIOD_MULTIPLIER = {
  hour: HOURS_PER_YEAR, hourly: HOURS_PER_YEAR,
  day: 260, daily: 260,
  week: 52, weekly: 52,
  month: 12, monthly: 12,
  year: 1, annual: 1, annually: 1, yearly: 1,
};

function parse(salary) {
  if (!salary) return null;
  const m = /^([\d.]+)(?:–([\d.]+))?\s*([A-Z]{3})?\s*(\w+)?$/.exec(salary.trim());
  if (!m) return null;
  const lo = Number(m[1]);
  const hi = m[2] ? Number(m[2]) : lo;
  if (!Number.isFinite(lo)) return null;
  const mult = PERIOD_MULTIPLIER[(m[4] ?? '').toLowerCase()];
  // An unrecognised period is left un-normalised rather than guessed at.
  return { lo, hi, currency: m[3] ?? null, period: m[4] ?? null, annualMid: mult ? (lo + hi) / 2 * mult : null };
}

const paid = rows.map((r) => ({ ...r, pay: parse(r.salary) })).filter((r) => r.pay);
console.log(`${rows.length} postings, ${paid.length} with a published range (${(paid.length / rows.length * 100).toFixed(0)}%)\n`);

const withAnnual = paid.filter((r) => r.pay.annualMid).sort((a, b) => b.pay.annualMid - a.pay.annualMid);
for (const r of withAnnual.slice(0, 20)) {
  const annual = Math.round(r.pay.annualMid).toLocaleString();
  console.log(`  ${String(annual).padStart(9)} ${r.pay.currency ?? ''}/yr  ${(r.title ?? '').slice(0, 44).padEnd(46)} ${r.company ?? ''}`);
}

if (withAnnual.length) {
  const mid = withAnnual[Math.floor(withAnnual.length / 2)].pay.annualMid;
  console.log(`\nmedian annualised: ${Math.round(mid).toLocaleString()} (${withAnnual.length} comparable postings)`);
}
