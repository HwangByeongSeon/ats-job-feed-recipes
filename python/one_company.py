"""Every open role at one company, given the URL of its careers page.

The awkward part of doing this yourself is that the board slug lives in a different place on every
platform — a path segment on Workable, a subdomain on Breezy and Personio, and three separate
values on Workday. This resolves the URL to the right Actor and lets it work the slug out.

    export APIFY_TOKEN=...
    python one_company.py https://apply.workable.com/crown-equipment
    python one_company.py https://cvshealth.wd1.myworkdayjobs.com/cvs_health_careers
"""
import json
import os
import sys
import urllib.request

TOKEN = os.environ.get("APIFY_TOKEN")
if not TOKEN:
    sys.exit("Set APIFY_TOKEN — https://console.apify.com/settings/integrations")

# Which Actor handles which careers domain. The single-platform Actors are cheaper per row than the
# combined feed, so prefer them when the platform is obvious from the URL.
BY_DOMAIN = [
    ("greenhouse.io", "starbright_overlap~greenhouse-jobs-scraper", "boards"),
    ("myworkdayjobs.com", "starbright_overlap~workday-jobs-scraper", "companies"),
    ("smartrecruiters.com", "starbright_overlap~smartrecruiters-jobs-scraper", "companies"),
    ("workable.com", "starbright_overlap~workable-jobs-scraper", "companies"),
    ("breezy.hr", "starbright_overlap~breezy-hr-jobs-scraper", "companies"),
    ("personio.de", "starbright_overlap~personio-jobs-scraper", "companies"),
    ("personio.com", "starbright_overlap~personio-jobs-scraper", "companies"),
    ("pinpointhq.com", "starbright_overlap~pinpoint-jobs-scraper", "companies"),
    ("rippling.com", "starbright_overlap~rippling-jobs-scraper", "companies"),
]


def actor_for(url: str):
    for domain, actor, field in BY_DOMAIN:
        if domain in url:
            return actor, field
    # Lever and Ashby have no dedicated Actor yet; the combined feed covers them.
    return "starbright_overlap~ats-job-feed", "companies"


def run(actor: str, payload: dict):
    req = urllib.request.Request(
        f"https://api.apify.com/v2/acts/{actor}/run-sync-get-dataset-items?token={TOKEN}",
        data=json.dumps(payload).encode(),
        headers={"Content-Type": "application/json"},
        method="POST",
    )
    with urllib.request.urlopen(req, timeout=300) as res:
        return json.load(res)


def main():
    if len(sys.argv) < 2:
        sys.exit(__doc__)
    url = sys.argv[1]
    actor, field = actor_for(url)

    # postedWithinDays defaults to 90. Asking for one named company means you want everything that
    # is open there, including roles that have been open a while, so widen it.
    # These Actors bill per row. 200 is enough to see a whole board for most employers; raise it
    # deliberately if you are pulling a 5,000-role enterprise board.
    limit = int(os.environ.get("MAX_ROWS", "200"))
    rows = run(actor, {field: [url], "postedWithinDays": 3650, "maxJobs": limit,
                       "maxJobsPerBoard": limit, "maxJobsPerCompany": limit})

    if not rows:
        sys.exit(f"No open roles found via {actor}. Check the URL, or the board may be private.")

    print(f"{len(rows)} open roles at {rows[0].get('company') or rows[0].get('companySlug')}\n")
    for r in rows:
        bits = [r.get("title") or "?"]
        if r.get("location"):
            bits.append(r["location"])
        if r.get("department"):
            bits.append(r["department"])
        if r.get("salary"):
            bits.append(r["salary"])
        print(" | ".join(bits))
        print(f"    {r.get('applyUrl')}")


if __name__ == "__main__":
    main()
