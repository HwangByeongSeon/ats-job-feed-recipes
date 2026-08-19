"""Only the postings that appeared since the last time you ran this, written to CSV.

This is the recipe most job-data projects actually need, and the one that is most annoying to build
yourself. The naive version — fetch everything, compare against yesterday's file — breaks in two
places: a posting edited today looks new if you compare on modification date, and a run that hits
its row cap silently drops postings you have never seen, which then never arrive.

The Actor keeps the "already delivered" set server-side, keyed by a feed id, and only forgets a
posting once it falls outside the lookback window. Run it hourly or daily; it stays consistent.

    export APIFY_TOKEN=...
    python new_jobs_to_csv.py                       # everything new
    python new_jobs_to_csv.py engineer designer     # only titles matching these
"""
import csv
import json
import os
import sys
import urllib.request
from datetime import datetime, timezone

TOKEN = os.environ.get("APIFY_TOKEN")
if not TOKEN:
    sys.exit("Set APIFY_TOKEN — https://console.apify.com/settings/integrations")

ACTOR = "starbright_overlap~new-jobs-feed"
# The feed id is what makes the run stateful. Two different ids track two independent feeds, so a
# "python roles" feed and a "sales roles" feed do not consume each other's new postings.
FEED_ID = os.environ.get("FEED_ID", "csv-feed")
OUT = "new_jobs.csv"

FIELDS = ["firstSeenAt", "provider", "company", "title", "location",
          "department", "employmentType", "salary", "postedAt", "applyUrl"]


def main():
    keywords = sys.argv[1:]
    payload = {
        "feedId": FEED_ID,
        "lookbackDays": 7,
        # Billed per row. Raise via MAX_ROWS once you know the volume your filters produce.
        "maxJobs": int(os.environ.get("MAX_ROWS", "200")),
        "includeDescription": False,
    }
    if keywords:
        payload["keywords"] = keywords

    req = urllib.request.Request(
        f"https://api.apify.com/v2/acts/{ACTOR}/run-sync-get-dataset-items?token={TOKEN}",
        data=json.dumps(payload).encode(),
        headers={"Content-Type": "application/json"},
        method="POST",
    )
    with urllib.request.urlopen(req, timeout=600) as res:
        rows = json.load(res)

    if not rows:
        print("Nothing new since the last run.")
        return

    # Append rather than overwrite: the point of the feed is the accumulating record.
    exists = os.path.exists(OUT)
    with open(OUT, "a", newline="", encoding="utf-8") as fh:
        writer = csv.DictWriter(fh, fieldnames=FIELDS, extrasaction="ignore")
        if not exists:
            writer.writeheader()
        for r in rows:
            r.setdefault("firstSeenAt", datetime.now(timezone.utc).isoformat())
            writer.writerow(r)

    companies = {r.get("companySlug") for r in rows}
    print(f"{len(rows)} new postings from {len(companies)} companies -> {OUT}")
    for r in rows[:10]:
        print(f"  {r.get('company')} — {r.get('title')}")
    if len(rows) > 10:
        print(f"  ... and {len(rows) - 10} more")


if __name__ == "__main__":
    main()
