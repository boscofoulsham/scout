# Sources and their terms

scout only reads public, unauthenticated feeds that a company publishes for its own careers page, plus feeds and files you configure yourself. It identifies itself with a `scout/<version>` user agent that links to this repository, waits at least one second between requests to the same host, times out after 20 seconds and refuses responses over 5 MB.

Checked on 9 December 2026 against each vendor's own documentation. "Not stated" means the page we read says nothing about limits or automated use. That is not the same as permission, so keep polling gentle (scout's defaults: one request per board per run, a few runs a day).

| Source | Endpoint scout calls | Key needed | What the vendor's docs say about use |
|---|---|---|---|
| Ashby | `api.ashbyhq.com/posting-api/job-board/<board>?includeCompensation=true` | No | Documented as a public job posting API ([docs](https://developers.ashbyhq.com/docs/public-job-posting-api)). Rate limits: not stated on that page. |
| Lever | `api.lever.co/v0/postings/<site>?mode=json` | No | The docs say published postings are public and "may be scraped by third parties" ([docs](https://github.com/lever/postings-api)). Only the apply endpoint has a stated limit; scout never calls it. |
| Greenhouse | `boards-api.greenhouse.io/v1/boards/<token>/jobs?content=true` | No | Public Job Board API; "requests may be rate limited" ([docs](https://docs.greenhouse.io/job-board.html)). |
| Workable | `www.workable.com/api/accounts/<subdomain>?details=true` | No | Listed under "Public Endpoints" ([docs](https://workable.readme.io/reference/jobs-1)). We could not read Workable's terms page, so treat limits as unknown. |
| Teamtailor | `<slug>.teamtailor.com/jobs.rss` | No | Teamtailor documents the jobs RSS feed and says the feed data is publicly available ([docs](https://support.teamtailor.com/en/articles/11171756-rss-feed-how-to-guide)). Its JSON API needs a company key, so scout does not use it. |
| Recruitee | `<slug>.recruitee.com/api/offers/` | No | Careers Site API, no authentication ([docs](https://docs.recruitee.com/reference/offers.md)). Limits: not stated. |
| Personio | `<slug>.jobs.personio.de/xml` | No | Documented XML feed of open positions ([docs](https://developer.personio.de/docs/retrieving-open-job-positions)). Limits: not stated. |
| Careers page | the URL you give | No | scout fetches the one page you name and reads schema.org `JobPosting` data or job links on it. Check the site's own terms. |
| RSS or Atom feeds | URLs you configure | No | scout ships no default news feeds: we did not verify any news site's feed terms, so you choose the feeds and you check their terms. Feeds exist to be read by software, but some publishers restrict reuse. |
| CSV or JSON import | a file in your repo | No | Your data. |

**Not supported:**

- **SmartRecruiters.** We could not confirm a public postings endpoint that works without a key. The documented APIs need a token.
- **LinkedIn, Indeed, Glassdoor and similar boards.** Their terms forbid automated access.
- **Login-only platforms.** scout never handles credentials.

If you need one of these, import it by hand as CSV.

**Companies House (optional, not built in).** If you want UK company data, the public data API is at `api.company-information.service.gov.uk`. It needs a free API key sent as the HTTP Basic username, and it allows 600 requests per five minutes ([authorisation](https://developer-specs.company-information.service.gov.uk/guides/authorisation), [rate limits](https://developer-specs.company-information.service.gov.uk/guides/rateLimiting)).

**Scheduling.** GitHub Actions scheduled workflows run at most every 5 minutes. They can be delayed or dropped when GitHub is busy, and in public repositories they are switched off after 60 days without activity ([docs](https://docs.github.com/en/actions/reference/workflows-and-actions/events-that-trigger-workflows)). scout's lookback always reaches back to the last completed run, so a dropped run loses nothing. Run scout from a private repository if your pipeline holds your own job search.
