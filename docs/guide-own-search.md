# Use scout for your own job search

About 15 minutes the first time. You will end up with a private repository that checks the companies you care about twice a day, scores what it finds against your own rules, and commits a digest you read with your coffee.

Everything below was run on 9 December 2026 in a scratch setup: a fresh `git clone` of scout, `npm link`, and a new empty folder for the search. Where the guide shows output, it is what scout printed. Run ids and dates in the output are the time I ran it, so yours will show your own. The 7-character handles (`158c2d8`) come from the posting's URL, so you will see the same ones if you use the same CSV. The roles are made up, because the example companies do not exist.

You need Node 22.18 or newer and git. Step 9 also uses the GitHub CLI (`gh`), which is optional: you can create the repository in the browser instead.

## 1. Get the `scout` command

```sh
git clone https://github.com/boscofoulsham/scout
cd scout
npm ci
npm link
scout --version
```

`npm link` puts a `scout` command on your PATH that points at this clone, so `git pull` in the clone updates it. `scout --version` prints the version (`1.0.0`). Without `npm link` you can still run everything as `node /path/to/scout/src/cli.ts <command>`.

## 2. Make a private repository and write the starter

Your pipeline, your state and your digests describe your own job search. Keep them private.

```sh
mkdir my-search && cd my-search
git init -b main
scout init --kind jobs
```

```text
wrote pipelines/jobs.yml
wrote pipelines/inbox.csv
wrote .github/workflows/scout.yml
wrote .gitignore

Next:
  1. Open pipelines/jobs.yml: fill in the profile section and edit the lines marked EDIT in criteria.
  2. scout validate pipelines/jobs.yml
  3. scout run pipelines/jobs.yml --state state   (reads the two examples in pipelines/inbox.csv; no network needed)
  4. Read the digest it prints, then try scout approve <id> or scout reject <id> on an example.
  5. Replace inbox.csv with your own list, or uncomment a source in the pipeline, then push to a private GitHub repository to run it on a schedule.
```

`scout init` never overwrites a file that exists. `--kind` also takes `sales-prospects`, `fundraising` and `partnerships`.

The starter is minimal on purpose. `pipelines/jobs.yml` has a `watchlist` source (empty), a `csv` source that reads `pipelines/inbox.csv` with two made-up example roles, one must-have, one exclusion and two preferences. Every other source is commented out, and signals are off. So a first run works offline, before you change anything:

```sh
scout validate pipelines/jobs.yml
scout run pipelines/jobs.yml --state state
```

```text
pipelines/jobs.yml is valid.
jobs tracks role leads from 2 sources (1 watchlist, 1 csv) and a watchlist of 0 companies. Criteria: 1 must-have (1 hard), 1 exclusion, 2 preferences; fit from 70, stretch from 45, near-miss from 30; model scoring off. The first run looks back 7 days; follow-ups after 7 days (up to 2); notifications go to stdout, instantly at 90 or above.
```

```text
jobs: run run-20261209T154635873Z fetching since 2026-12-02T15:46:35.873Z
# jobs: 2026-12-09

1 new fit, 1 stretch

Before you send: Plain and specific. Name one thing about the company.

## New fits

**Product Analyst**, Larkspur Labs · 100/100 · [link](https://larkspur.example/jobs/product-analyst)

fit: 100/100, matched prefer "right-sector", "right-working-pattern"

> Hi Larkspur Labs team, I'd love to be considered for the Product Analyst role. Product analyst with three years in health data.
> Thanks, Alex

`scout approve e650561` · `scout reject e650561`

## Stretches

**Operations Associate**, Heron Works · 50/100 · [link](https://heronworks.example/jobs/operations-associate)

stretch: 50/100, matched prefer "right-sector"

`scout approve 4f8cbb7` · `scout reject 4f8cbb7`
stdout: printed digest
jobs: run run-20261209T154635873Z completed
  2 new leads, 0 closed (2 fetched, 0 merged as duplicates, 0 already known, 0 on the seen list, 1 fit, 1 stretch, 0 near-miss, 0 reject, 0 warm (no role yet), 0 follow-ups due)
  digest: /tmp/my-search/state/jobs/digests/2026-12-09.md
  warnings: 0
```

Try `scout approve e650561 --pipeline pipelines/jobs.yml --state state` if you like. Then delete the state folder before you go on (`rm -rf state`). Otherwise the two example roles stay on the seen list, which is the point of a seen list but not what you want from a clean start.

## 3. Say who you are

Open `pipelines/jobs.yml`. The `profile` block is what drafts quote, so write it the way you would say it to a person. Change all three keys:

```yaml
profile:
  name: Alex Example
  sign_off: Alex
  summary: >-
    Three years in operations at a small logistics software company, where I built the weekly
    performance pack and the pricing model. Looking for a first role close to the founders.
```

## 4. Write your criteria

This is the part that matters. Criteria are rules in three kinds, and each does one thing.

| Kind | What a match does |
|---|---|
| `must` | The lead needs this. Fail one and it is at best a near-miss. Fail two and it is rejected. Mark a must `soft: true` and a failure only caps the lead at "stretch". |
| `exclude` | The lead is rejected outright. |
| `prefer` | Adds its `weight` to the score. The score is the share of total preference weight the lead earns, from 0 to 100. |

A worked example, from the walk-through. **Replace the whole `criteria:` block of the starter with it**, from the `criteria:` line down to the end of its `thresholds` (the next top-level key in the file is `stages:`). Do not paste it inside the starter's block: the starter already has its own `must`, `exclude`, `prefer` and `thresholds` keys, and a key twice in one block is a YAML error (`Map keys must be unique`, exit code 2).

```yaml
criteria:
  must:
    - id: london-or-uk-remote
      description: Based in London, or remote within the UK.
      when:
        field: location
        any: [London, "Remote (UK)", "UK remote"]
    - id: not-senior
      description: No senior, lead or head-of titles.
      when:
        field: title
        none: [Senior, Lead, Head of, Director, Principal]
    - id: three-office-days-or-fewer
      soft: true
      description: Three office days a week or fewer. Unknown passes, because many postings do not say.
      when:
        field: extraction.officeDaysPerWeek
        lte: 3
        missing: pass

  exclude:
    - id: agency
      description: Agency posts hide the employer and the pay.
      when:
        field: text
        any: ["recruitment agency", "on behalf of our client"]
    - id: unpaid
      when:
        field: text
        any: [unpaid, "expenses only"]

  prefer:
    - id: early-stage
      weight: 25
      when:
        field: extraction.companyStage
        any: [seed, series-a]
    - id: title-fits
      weight: 25
      when:
        field: title
        any: ["Operations Associate", "Product Operations", "Founder's Associate", "Strategy"]
    - id: pay-stated
      weight: 20
      description: Pay starts at 45,000 or more. An unstated salary counts against a role.
      when:
        field: extraction.payMin
        gte: 45000
        missing: fail
    - id: small-team
      weight: 15
      when:
        field: extraction.headcount
        lte: 60
        missing: fail
    - id: hybrid-or-remote
      weight: 15
      description: Workplace is hybrid or remote. The values are remote, hybrid and onsite.
      when:
        field: extraction.workplace
        any: [hybrid, remote]

  thresholds:
    fit: 70
    stretch: 45
    near_miss: 30
```

How to read it:

- **`field`** is the part of the lead to look at: `title`, `company`, `location`, `description`, `text` (title plus description), `source`, `url`, or an extracted field such as `extraction.payMin`. Extracted fields are `payMin`, `payMax`, `payCurrency`, `payPeriod`, `equity`, `yearsExperience`, `workplace`, `officeDaysPerWeek`, `companyStage` and `headcount`. Source-specific fields (a department, say) are `extra.department`. What each extracted field recognises is in [extraction.md](extraction.md).
- **This example is one person's search** (London operations roles at seed stage). Rewrite each rule for yours; the shapes worth keeping are an agency exclusion, a seniority `none` on the title, and salary as a pair: a soft `must` with `missing: pass` (a stated salary below your floor caps the lead at stretch) plus a `prefer` with `missing: fail` (a stated salary at or above it earns points). `payMin` is a yearly figure only when `payPeriod` is `year`; day and hourly rates have their own period (see the pay section of [extraction.md](extraction.md)).
- **`extraction.companyStage`** is one of `pre-seed`, `seed`, `series-a`, `series-b`, `series-c-plus`, `public` or `bootstrapped`. There is no `series-c`: Series C and later are `series-c-plus`. A misspelt value never matches, and `scout validate` cannot tell, so copy these exactly.
- **`extraction.workplace`** is one of three values: `remote`, `hybrid` or `onsite`. `hybrid-or-remote` above prefers the first two. To exclude office-only roles instead, put `onsite` in an `exclude` rule. A posting that does not say is `null`, so add `missing: pass` if silence should not count against it.
- **`any`** matches if any phrase appears, ignoring case, on whole words. **`all`** needs every phrase. **`none`** needs none of them. There are also `gte`, `lte`, `eq` and `regex`, and you can nest conditions with `any_of`, `all_of` and `not`.
- **`missing`** says what to do when a field is empty, either because the posting does not say or because scout could not find it. The default is `fail`. `missing: pass` on office days means a posting that is silent about it is not penalised. `missing: fail` on pay means an unstated salary does not earn the pay points.
- Every extracted field keeps the exact snippet it came from, so you can check why a lead was scored the way it was.
- The thresholds turn a score into a label. A lead that meets every hard must and scores 70 or more is a **fit**. 45 or more is a **stretch**. Below that it is rejected as a weak match. A lead that fails exactly one hard must is a **near-miss** if it scores at least 30. Near-misses are logged with the failed rule, so you can see whether a rule is too strict.

Check the file as you go:

```sh
scout validate pipelines/jobs.yml
```

An invalid file exits with code 2 and says which key is wrong. This is the valid result once the watchlist from step 5 is in:

```text
pipelines/jobs.yml is valid.
jobs tracks role leads from 2 sources (1 watchlist, 1 csv) and a watchlist of 3 companies. Criteria: 3 must-haves (2 hard), 2 exclusions, 5 preferences; fit from 70, stretch from 45, near-miss from 30; model scoring off. The first run looks back 7 days; follow-ups after 7 days (up to 2); notifications go to stdout, instantly at 90 or above.
```

## 5. Add your roles and the companies you want to watch

### A CSV of roles you found by hand

The starter's `csv` source reads a file you keep. Here it is, with `location` added to the mapping because the criteria above look at location:

```yaml
sources:
  - id: watchlist
    type: watchlist

  - id: inbox
    type: csv
    path: inbox.csv
    mapping: { title: title, company: company, url: url, location: location, description: description }
```

Two rules to know. The `path` is relative to the pipeline file, not to where you run scout: `inbox.csv` here means `pipelines/inbox.csv`, and a path that leaves the pipeline's folder is refused. In `mapping`, the name on the left is what scout calls the field and the name on the right is your column header, so a spreadsheet with a column called `Job link` maps as `url: "Job link"`. `title`, `company` and `url` are required. `location`, `description`, `postedAt`, `externalId` and `companyDomain` are optional. A row missing a required value or with a link that is not http or https is skipped and reported.

The walk-through used five made-up roles. `pipelines/inbox.csv`:

```csv
title,company,url,location,description
Operations Associate,Ledgerlark,https://careers.ledgerlark.example/operations-associate,"London, UK","Ledgerlark is a seed-stage company of 18 people building invoicing software. You will own the weekly reporting pack and the pricing model. Salary: £48,000 - £55,000 plus equity. We work from our London office two days a week."
Product Operations Analyst,Kiln & Co,https://kilnandco.example/careers/product-ops,London,"Kiln & Co is a seed-stage company of 25 people. Join us to run product operations across three teams. Salary: £50,000 - £58,000. We expect you in the office four days a week."
Strategy Analyst,Marlinspike,https://marlinspike.example/jobs/strategy-analyst,"Austin, Texas","Marlinspike is a seed-stage company of 30 people. You will support the CEO on strategy and planning. Salary: £52,000 - £60,000. Two days a week in the office."
Senior Operations Lead,Ledgerlark,https://careers.ledgerlark.example/senior-operations-lead,London,"Ledgerlark is a seed-stage company of 18 people. You will lead our operations team. Salary: £70,000 - £80,000."
Founder's Associate,Hartwell Partners,https://hartwellpartners.example/jobs/founders-associate,London,"Hartwell Partners is a recruitment agency hiring on behalf of our client, a seed-stage start-up. Salary: £45,000 - £50,000."
```

### The watchlist

The `watchlist` block is a list of companies. Give each a `domain` or a `careers_url`, and scout finds the job board itself. Replace the starter's `watchlist: []` line with:

```yaml
watchlist:
  - name: Kestrel Health
    domain: kestrelhealth.example
  - name: Linden Labs
    careers_url: https://lindenlabs.example/careers
  - name: Marlow Analytics
    ats: lever
    board: marlow-demo
```

Discovery goes in this order: read the ATS from the careers URL, then from links and embeds on the careers page, and only as a last resort try guesses at the board name. A guess is accepted only if the vendor's endpoint answers with a valid board. If you already know the board (it is the last part of the careers URL on Ashby, Lever, Greenhouse and others), give `ats` and `board` and discovery is skipped.

Discovery makes real requests: to the company's own site, and (for guesses) to each vendor's public board endpoint. With made-up `.example` companies like the ones below, those guesses go to the real vendors and come back as 404s, which is harmless but is still traffic.

```sh
scout watchlist discover --pipeline pipelines/jobs.yml --state state
scout watchlist list --pipeline pipelines/jobs.yml --state state
```

With real companies, a successful discovery shows up in `list` as `ats:board`, like `lever:marlow-demo` below. The two companies here are made up, so discovery has nothing to find. The output of `discover`:

```text
Watchlist for jobs: 3 companies
  bacaf92  Kestrel Health  [active, config]  no board yet (last searched 2026-12-09)
  ada6684  Linden Labs  [active, config]  no board yet (last searched 2026-12-09)
  042582f  Marlow Analytics  [active, config]  lever:marlow-demo
warning: Kestrel Health: no board found; tried 20 URLs, 5 with no answer: could not reach kestrelhealth.example or 2 other hosts (could not resolve kestrelhealth.example: getaddrinfo ENOTFOUND kestrelhealth.example); will retry after 2026-12-16
warning: Linden Labs: no board found; tried 20 URLs, 1 with no answer: could not reach lindenlabs.example (could not resolve lindenlabs.example: getaddrinfo ENOTFOUND lindenlabs.example); will retry after 2026-12-16
```

Read the warnings. `board <name> not found on <vendor>` means the vendor answered with a 404 for that board. `could not reach <host>` means the request never got an answer (no network, or a domain that does not exist). "tried 20 URLs, 5 with no answer" means 15 URLs answered and none was a board, and 5 did not answer at all (here the made-up domains do not resolve). If nothing answered, the warning says `could not reach ...; will try to find its board again next run` instead, because a search that could not get through says nothing about the company.

A company with no board is not an error, and scout does not search for it on every run, because each search costs up to 20 requests. It looks again after 7 days (the `will retry after` date). To search sooner, run `scout watchlist discover` again: that command always searches now. Changing the company's `domain` or `careers_url` in the YAML also makes the next run search again.

You can also add a direct source (`type: ashby`, `board: ...`), a job feed (`type: rss`), or a careers page. `examples/jobs/pipeline.yml` has each of them.

Companies that scout proposes from funding news wait as `pending-review` until you run `scout watchlist approve <handle>`, using the short handle the digest and `scout watchlist list` print (the exact company name works too). Nothing is polled on a signal's say-so alone.

## 6. Run it

```sh
scout run pipelines/jobs.yml --state state
```

The first run looks back `first_run_days` (7 by default). Later runs reach back to the start of the last run that completed, so a day you missed loses nothing. In the walk-through, with five made-up roles in a CSV, it printed:

```text
jobs: run run-20261209T154731633Z fetching since 2026-12-02T15:47:31.633Z
# jobs: 2026-12-09

1 new fit, 1 stretch, 2 near misses logged, 3 source problems

## Source problems

- Kestrel Health: no board found on 2026-12-09; will retry after 2026-12-16
- Linden Labs: no board found on 2026-12-09; will retry after 2026-12-16
- watchlist: board marlow-demo not found on lever

The full list is in the run output.

Before you send: Plain and specific. Name one thing about the company.

## New fits

**Operations Associate**, Ledgerlark · 100/100 · [link](https://careers.ledgerlark.example/operations-associate)

fit: 100/100, matched prefer "early-stage", "title-fits", "pay-stated", "small-team", "hybrid-or-remote"

> Hi Ledgerlark team, I'd love to be considered for the Operations Associate role. Three years in operations at a small logistics software company, where I built the weekly performance pack and the pricing model.
> Alex

`scout approve 158c2d8` · `scout reject 158c2d8`

## Stretches

**Product Operations Analyst**, Kiln & Co · 100/100 · [link](https://kilnandco.example/careers/product-ops)

stretch: 100/100, capped by soft must "three-office-days-or-fewer" (extraction.officeDaysPerWeek is 4, wanted \<= 3)

`scout approve fae7cbf` · `scout reject fae7cbf`

## Near misses (logged, not for action)

**Strategy Analyst**, Marlinspike · 100/100 · [link](https://marlinspike.example/jobs/strategy-analyst)

near-miss: fails must "london-or-uk-remote" (location is Austin, Texas, no match for "London", "Remote (UK)", "UK remote")

**Senior Operations Lead**, Ledgerlark · 60/100 · [link](https://careers.ledgerlark.example/senior-operations-lead)

near-miss: fails must "not-senior" (title matches "Senior")
stdout: printed digest
warning: Kestrel Health: no board found on 2026-12-09; will retry after 2026-12-16
warning: Linden Labs: no board found on 2026-12-09; will retry after 2026-12-16
warning: watchlist: board marlow-demo not found on lever
jobs: run run-20261209T154731633Z completed
  5 new leads, 0 closed (5 fetched, 0 merged as duplicates, 0 already known, 0 on the seen list, 1 fit, 1 stretch, 2 near-miss, 1 reject, 0 warm (no role yet), 0 follow-ups due)
  digest: /tmp/my-search/state/jobs/digests/2026-12-09.md
  warnings: 3 (listed on stderr)
```

The digest goes to stdout. The `warning:` lines go to stderr, so they show up below the digest in a terminal. The summary line ends with `warnings: 3 (listed on stderr)`.

**What a failed fetch looks like.** A source that cannot be read never stops the run. It becomes a warning, and the digest gets a `Source problems` section at the top, plus a count in its summary line (`3 source problems`). Here the two companies with no board and the Lever board `marlow-demo` (which does not exist) are the three. The same board names appear on later runs until you fix them, so a broken source is hard to miss. When a board fails to load, scout does not guess that its roles are gone: leads from it are left as they are.

Notice the fifth role, an agency post, is not in the digest. It was rejected by the `agency` exclusion and logged, with the reason, in `state/jobs/seen.md`:

```text
- [observed] logged: Founder's Associate at Hartwell Partners (url:641efa25968ee7cd), reason: reject: excluded by "agency" (text matches "recruitment agency") <!-- by:scout at:2026-12-09 -->
```

Nothing is sent anywhere. The digest is a file in `state/<pipeline>/digests/`. Print the latest one again any time with `scout digest pipelines/jobs.yml --state state`.

**Running twice in a day.** A second run the same day looks back to the start of the last completed run, so it only finds what is new since then. It writes `<date>-2.md` next to the first digest (`2026-12-09-2.md`), not over it. Mine found nothing new:

```text
jobs: run run-20261209T154732203Z fetching since 2026-12-09T15:47:31.633Z
# jobs: 2026-12-09

Nothing new today, but 3 source problems.

## Source problems

- Kestrel Health: no board found on 2026-12-09; will retry after 2026-12-16
- Linden Labs: no board found on 2026-12-09; will retry after 2026-12-16
- watchlist: board marlow-demo not found on lever

The full list is in the run output.

Counts: 5 fetched, 0 new, 0 merged as duplicates, 5 already known, 0 on the seen list, 0 closed
stdout: printed digest
warning: Kestrel Health: no board found on 2026-12-09; will retry after 2026-12-16
warning: Linden Labs: no board found on 2026-12-09; will retry after 2026-12-16
warning: watchlist: board marlow-demo not found on lever
jobs: run run-20261209T154732203Z completed
  0 new leads, 0 closed (5 fetched, 0 merged as duplicates, 5 already known, 0 on the seen list, 0 fit, 0 stretch, 0 near-miss, 0 reject, 0 warm (no role yet), 0 follow-ups due)
  digest: /tmp/my-search/state/jobs/digests/2026-12-09-2.md
  warnings: 3 (listed on stderr)
```

## 7. Read the digest and decide

Each item names the rule that decided it, so you never have to guess why something is there. The digest also prints a `Before you send:` line with your `style_notes` from the pipeline, as a reminder when you edit a draft. The short id in the backticks is what you pass to the commands. The exact id, an id prefix of at least 6 characters, or part of the title and company (`"operations associate ledgerlark"`) also work, as long as they match one lead; if they match several, scout lists them and asks for more:

```sh
scout approve 158c2d8 --pipeline pipelines/jobs.yml --state state
scout stage 158c2d8 applied --pipeline pipelines/jobs.yml --state state --note "applied on the company site"
scout reject fae7cbf --pipeline pipelines/jobs.yml --state state --reason "four office days"
```

```text
Ledgerlark: Operations Associate is now approved
Ledgerlark: Operations Associate is now applied
Kiln & Co: Product Operations Analyst is now rejected
```

Approve, reject and stage only change scout's own records. The draft is yours to edit and send. A rejected lead goes on the seen list with your reason, so it never comes back. Stages are `found`, `approved`, `applied`, `replied`, `interview`, `offer`, `rejected` and `withdrawn`.

If a posting disappears from its board, the next run closes the lead and says so in the digest, with the date. That only happens for a board that was read in full: a board that failed, was cut short or came back empty never closes anything. [DESIGN.md](DESIGN.md) has the exact rules.

## 8. Follow-ups

After `after_days` (7 by default) of quiet in a stage listed under `follow_up.stages` (`applied` and `replied` by default), scout drafts a nudge. It stops after `max_nudges` (2 by default).

```sh
scout followups --pipeline pipelines/jobs.yml --state state
```

Right after applying it prints:

```text
No follow-ups are due.
```

To see a due one without waiting a week, move the applied date back in a scratch copy of the state. The date lives in `state/jobs/leads.json`: find the lead (here Ledgerlark's Operations Associate), and in its `stageHistory` change the `at` of the entry whose `stage` is `applied`. This does it on a copy, so your real state stays untouched:

```sh
cp -r state /tmp/state-copy
node -e '
const fs = require("fs");
const file = "/tmp/state-copy/jobs/leads.json";
const leads = JSON.parse(fs.readFileSync(file, "utf8"));
const lead = leads.find((l) => l.company === "Ledgerlark" && l.title === "Operations Associate");
lead.stageHistory.find((e) => e.stage === "applied").at = "2026-12-01T09:00:00.000Z";
fs.writeFileSync(file, JSON.stringify(leads, null, 2) + "\n");
'
scout followups --pipeline pipelines/jobs.yml --state /tmp/state-copy --dry-run
```

`--dry-run` lists and drafts without saving. The number of quiet days depends on the date you pick and today's date; I ran this on 9 December:

```text
1 follow-up due:

Ledgerlark: Operations Associate (url:e7534874d400f5b5)
  stage applied, quiet 8 days, nudge 1 of 2
  | Hi Ledgerlark team, just checking in on my application for the Operations Associate role at Ledgerlark (I applied on 1 December). Happy to share anything else that would help.
  | Alex
```

Without `--dry-run`, the draft is saved on the lead so the next nudge counts. You send it yourself.

Once you have a few outcomes, `scout insights --pipeline pipelines/jobs.yml --state state` shows reply rates by source, role type, company stage and outreach style, with a Wilson 95% interval and the sample size beside every rate. With one application it flags every row as a `small sample` and warns that there are too few outcomes to trust differences. `scout tune --pipeline pipelines/jobs.yml --state state` proposes criteria changes from what you approved and rejected, as a diff; with nothing decided yet it says `Nothing to propose yet.` It only writes the file if you add `--write`.

## 9. Run it every day

### Push to a private GitHub repository

Commit what you have, then create the repository from the folder and push in one command (this needs the GitHub CLI, signed in with `gh auth login`):

```sh
git add -A
git commit -m "Start my search"
gh repo create my-search --private --source . --push
```

`--private` matters: your pipeline, state and digests describe your own search. The `state` folder is committed on purpose, because it is how the next run knows what it has already seen. I ran the `git add` and `git commit` lines in the scratch folder. I did not run `gh repo create`, so that line comes from `gh repo create --help`, not from a run. Without `gh`, create an empty private repository in the browser and follow the two commands GitHub shows (`git remote add origin ...` and `git push -u origin main`).

### GitHub Actions

`scout init` already wrote `.github/workflows/scout.yml`. It runs twice a day on weekdays (07:17 and 16:43 UTC) and commits the `state` folder back so the next run knows what it has seen. You can also start it by hand from the Actions tab.

Things worth knowing:

- The workflow uses scout through `uses: boscofoulsham/scout@v1.0.0`. That `v1.0.0` is the release tag of this repository, so the action only resolves once that tag exists there. Change the tag to move to a newer release.
- The workflow has two steps after checkout: one runs scout, one commits the state folder. If the scout step fails (a pipeline file that does not validate, a state file scout cannot read), the commit step is skipped, so a failed run never writes half-finished state. Source warnings do not fail the step: a board that 404s prints a warning and the run still exits 0.
- GitHub can delay or drop scheduled runs when it is busy. That is safe: the lookback always starts at the last completed run.
- In a public repository GitHub switches scheduled workflows off after 60 days without activity. Another reason to keep it private.
- Two runs never overlap (the workflow has a `concurrency` group), because both would try to commit the state folder.
- To get a message instead of reading the folder, add a channel under `notify.channels` in the pipeline: a webhook (Slack, Discord or ntfy) whose URL you keep in a repository secret and name with `url_env`, or a GitHub issue. Instant alerts only fire for leads scoring at or above `notify.instant_above` (90 by default). Everything else waits for the digest.

### cron or launchd

`examples/schedule/` has `cron.txt`, a macOS `com.example.scout.plist` and `run-scout.sh`, which runs one pipeline and appends everything it prints to `scout.log`. Copy `run-scout.sh` into your repository, make it executable, and point cron or launchd at it:

```sh
./run-scout.sh /path/to/my-search pipelines/jobs.yml
```

It needs the `scout` command from step 1 on the PATH that cron or launchd uses. Both example files set one, but a `scout` or `node` installed through nvm or into `~/.npm-global` is not on that default PATH: run `command -v scout` and `command -v node` and add their folders. The cron line in `examples/schedule/cron.txt` points at `examples/schedule/run-scout.sh`; if you copied the script to your repository's root, point it there instead. `run-scout.sh` does not commit `state/`; commit it yourself if you want the history, or use the GitHub Action, which does. cron does not catch up if the computer was asleep, but the lookback covers the gap on the next run.

## 10. Privacy

- Your pipeline, state and digests live in your repository or folder. Keep the repository private.
- scout only makes requests to the sources you configure (public job boards, feeds and pages) and the notification channels you add. It identifies itself as `scout/<version>` with a link to this repository.
- The optional model step, off by default, sends a lead's text to the Anthropic API. It only runs if you set `criteria.model.enabled: true` and provide `ANTHROPIC_API_KEY`. Without a key it is skipped, never faked.
- Do not put API keys or webhook URLs in the pipeline file. Use repository secrets or environment variables.
- Do not add a real company's or person's details to a public fork. A `.denylist` file (see [CONTRIBUTING.md](../CONTRIBUTING.md)) can catch slips.

## When something looks wrong

- `scout validate <file>` first. It names the key that is wrong.
- A source that fails prints a `warning:` line with its id and the reason, and the digest lists it under `Source problems`. The run carries on with the others.
- `scout run ... --json` prints the run summary as JSON on stdout, with progress on stderr.
- A lead that is not in the digest is in `state/<pipeline>/leads.json` with its score and the reasons. `seen.md` lists everything scout has surfaced or decided.
- A company with no board is searched again after 7 days. `scout watchlist discover` searches now.
