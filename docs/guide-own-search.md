# Use scout for your own job search

About 15 minutes the first time. You will end up with a private repository that checks the companies you care about twice a day, scores what it finds against your own rules, and commits a digest you read with your coffee.

Everything below was run in a scratch folder before it went into this guide. Where the guide shows output, it is what scout printed. The roles in the walk-through are made up, because the example companies do not exist.

You need Node 22.18 or newer and git.

## 1. Get the `scout` command

```sh
git clone https://github.com/boscofoulsham/scout
cd scout
npm ci
npm link
scout --version
```

`npm link` puts a `scout` command on your PATH that points at this clone, so `git pull` in the clone updates it. `scout --version` printed `0.0.0` when I ran it. Without `npm link` you can still run everything as `node /path/to/scout/src/cli.ts <command>`.

## 2. Make a private repository

Your pipeline, your state and your digests describe your own job search. Keep them private.

```sh
mkdir my-search && cd my-search
git init -b main
scout init --kind jobs
```

```text
wrote pipelines/jobs.yml
wrote .github/workflows/scout.yml
wrote .gitignore

Next:
  1. Open pipelines/jobs.yml and fill in the profile section.
  2. scout validate pipelines/jobs.yml
  3. scout run pipelines/jobs.yml --state state
  4. Push to a private GitHub repository to run it on a schedule.
```

`scout init` never overwrites a file that exists. `--kind` also takes `sales-prospects`, `fundraising` and `partnerships`.

## 3. Say who you are

Open `pipelines/jobs.yml`. The `profile` block is what drafts quote, so write it the way you would say it to a person.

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

A worked example, from the walk-through:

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
      weight: 25
      description: Pay starts at 45,000 or more. An unstated salary counts against a role.
      when:
        field: extraction.payMin
        gte: 45000
        missing: fail
    - id: small-team
      weight: 25
      when:
        field: extraction.headcount
        lte: 60
        missing: fail

  thresholds:
    fit: 70
    stretch: 45
    near_miss: 30
```

How to read it:

- **`field`** is the part of the lead to look at: `title`, `company`, `location`, `description`, `text` (title plus description), `source`, `url`, or an extracted field such as `extraction.payMin`. Extracted fields are `payMin`, `payMax`, `payCurrency`, `payPeriod`, `equity`, `yearsExperience`, `workplace`, `officeDaysPerWeek`, `companyStage` and `headcount`. Source-specific fields (a department, say) are `extra.department`.
- **`any`** matches if any phrase appears, ignoring case, on whole words. **`all`** needs every phrase. **`none`** needs none of them. There are also `gte`, `lte`, `eq` and `regex`, and you can nest conditions with `any_of`, `all_of` and `not`.
- **`missing`** says what to do when a field is empty, either because the posting does not say or because scout could not find it. The default is `fail`. `missing: pass` on office days means a posting that is silent about it is not penalised. `missing: fail` on pay means an unstated salary does not earn the pay points.
- Every extracted field keeps the exact snippet it came from, so you can check why a lead was scored the way it was.
- The thresholds turn a score into a label. A lead that meets every hard must and scores 70 or more is a **fit**. 45 or more is a **stretch**. Below that it is rejected as a weak match. A lead that fails exactly one hard must is a **near-miss** if it scores at least 30. Near-misses are logged with the failed rule, so you can see whether a rule is too strict.

Check the file as you go:

```sh
scout validate pipelines/jobs.yml
```

```text
pipelines/jobs.yml is valid.
jobs tracks role leads from 1 source (1 csv) and a watchlist of 0 companies. Criteria: 3 must-haves (2 hard), 2 exclusions, 4 preferences; fit from 70, stretch from 45, near-miss from 30; model scoring off. The first run looks back 7 days; follow-ups after 7 days (up to 2); notifications go to stdout, instantly above 90.
```

An invalid file exits with code 2 and says which key is wrong.

## 5. Add the companies you want to watch

The `watchlist` block is a list of companies. Give each a `domain` or a `careers_url`, and scout finds the job board itself.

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

```sh
scout watchlist discover --pipeline pipelines/jobs.yml --state state
scout watchlist list --pipeline pipelines/jobs.yml --state state
```

With real companies, a successful discovery shows up in `list` as `ats:board`, like `lever:marlow-demo` below. The three companies here are made up, so discovery has nothing to find:

```text
Watchlist for jobs: 3 companies
  Kestrel Health  [active, config]  no board yet
  Linden Labs  [active, config]  no board yet
  Marlow Analytics  [active, config]  lever:marlow-demo
warning: Kestrel Health: no board found; tried 20 URLs
warning: Linden Labs: no board found; tried 20 URLs
```

A company with no board is not an error. scout keeps trying on later runs. You can also add a direct source (`type: ashby`, `board: ...`), a job feed (`type: rss`), a careers page, or a CSV of roles you saved by hand (`type: csv`). `examples/jobs/pipeline.yml` has each of them.

Companies that scout proposes from funding news wait as `pending-review` until you run `scout watchlist approve <handle>`, using the short handle the digest and `scout watchlist list` print (the exact company name works too). Nothing is polled on a signal's say-so alone.

## 6. Run it

```sh
scout run pipelines/jobs.yml --state state
```

The first run looks back `first_run_days` (7 by default). Later runs reach back to the last run that completed, so a day you missed loses nothing. In the walk-through, with five made-up roles in a CSV, it took about half a second and printed:

```text
jobs: run run-20261209T070000000Z fetching since 2026-12-02T07:00:00.000Z
# jobs: 2026-12-09

1 new fit, 1 stretch, 2 near misses logged

## New fits

**Operations Associate**, Ledgerlark · 100/100 · [link](https://careers.ledgerlark.example/operations-associate)

fit: 100/100, matched prefer "early-stage", "title-fits", "pay-stated", "small-team"

> Hi Ledgerlark team, I'd love to be considered for the Operations Associate role. Three years in operations at a small logistics software company, where I built the weekly performance pack and the pricing model.
> Alex

`scout approve 158c2d8` · `scout reject 158c2d8`

## Stretches

**Product Operations Analyst**, Kiln \& Co · 100/100 · [link](https://kilnandco.example/careers/product-ops)

stretch: 100/100, capped by soft must "three-office-days-or-fewer" \(extraction.officeDaysPerWeek is 4, wanted \<= 3\)

`scout approve fae7cbf` · `scout reject fae7cbf`

## Near misses (logged, not for action)

**Strategy Analyst**, Marlinspike · 75/100 · [link](https://marlinspike.example/jobs/strategy-analyst)

near-miss: fails must "london-or-uk-remote" \(location is Austin, Texas, no match for "London", "Remote \(UK\)", "UK remote"\)

**Senior Operations Lead**, Ledgerlark · 50/100 · [link](https://careers.ledgerlark.example/senior-operations-lead)

near-miss: fails must "not-senior" \(title matches "Senior"\)
stdout: printed digest
jobs: run run-20261209T070000000Z completed
  5 new leads, 0 closed (5 fetched, 0 merged as duplicates, 0 already seen, 1 fit, 1 stretch, 2 near-miss, 1 reject, 0 warm (no role yet), 0 follow-ups due)
  digest: /tmp/my-search/state/jobs/digests/2026-12-09.md
  warnings: 0
```

Notice the fifth role, an agency post, is not in the digest. It was rejected by the `agency` exclusion and logged, with the reason, in `state/jobs/seen.md`:

```text
- [observed] logged: Founder's Associate at Hartwell Partners (url:fa4531c2096a5f4d), reason: reject: excluded by "agency" (text matches "recruitment agency") <!-- by:scout at:2026-12-09 -->
```

Nothing is sent anywhere. The digest is a file in `state/<pipeline>/digests/`. Print the latest one again any time with `scout digest pipelines/jobs.yml --state state`.

## 7. Read the digest and decide

Each item names the rule that decided it, so you never have to guess why something is there. The short id in the backticks is what you pass to the commands:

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

A second run the next day found nothing new:

```text
jobs: run run-20261210T070000000Z fetching since 2026-12-09T07:00:00.000Z
jobs: run run-20261210T070000000Z completed
  0 new leads, 0 closed (5 fetched, 0 merged as duplicates, 0 already seen, 0 fit, 0 stretch, 0 near-miss, 0 reject, 0 warm (no role yet), 0 follow-ups due)
```

If a posting disappears from its board, the next run closes the lead and says so in the digest, with the date.

## 8. Follow-ups

After `after_days` (7 by default) of quiet in a stage listed under `follow_up.stages` (`applied` and `replied` by default), scout drafts a nudge. It stops after `max_nudges` (2 by default).

```sh
scout followups --pipeline pipelines/jobs.yml --state state
```

Right after applying it prints `No follow-ups are due.` To show a due one I moved the applied date back by hand in a scratch copy of the state and ran it with `--dry-run`, which lists and drafts without saving:

```text
1 follow-up due:

Ledgerlark: Operations Associate (url:e7534874d400f5b5)
  stage applied, quiet 8 days, nudge 1 of 2
  | Hi Ledgerlark team, just checking in on my application for the Operations Associate role at Ledgerlark (I applied on 1 December). Happy to share anything else that would help.
  | Alex
```

Without `--dry-run`, the draft is saved on the lead so the next nudge counts. You send it yourself.

Once you have a few outcomes, `scout insights --pipeline pipelines/jobs.yml --state state` shows reply rates by source, role type, company stage and outreach style, with a 95% interval and the sample size beside every rate. With one or two applications it will tell you the sample is too small. `scout tune --pipeline pipelines/jobs.yml --state state` proposes criteria changes from what you approved and rejected, as a diff. It only writes the file if you add `--write`.

## 9. Run it every day

### GitHub Actions

`scout init` already wrote `.github/workflows/scout.yml`. It runs twice a day on weekdays (07:17 and 16:43 UTC), uses `boscofoulsham/scout@v1.0.0`, and commits the `state` folder back so the next run knows what it has seen. Push the repository to a private GitHub repository and it is live. You can also start it by hand from the Actions tab.

Things worth knowing:

- GitHub can delay or drop scheduled runs when it is busy. That is safe: the lookback always starts at the last completed run.
- In a public repository GitHub switches scheduled workflows off after 60 days without activity. Another reason to keep it private.
- Two runs never overlap (the workflow has a `concurrency` group), because both would try to commit the state folder.
- To get a message instead of reading the folder, add a channel under `notify.channels` in the pipeline: a webhook (Slack, Discord or ntfy) whose URL you keep in a repository secret and name with `url_env`, or a GitHub issue. Instant alerts only fire for leads scoring above `notify.instant_above` (90 by default). Everything else waits for the digest.

### cron or launchd

`examples/schedule/` has `cron.txt`, a macOS `com.example.scout.plist` and `run-scout.sh`, which runs one pipeline and appends everything it prints to `scout.log`. Copy `run-scout.sh` into your repository, make it executable, and point cron or launchd at it:

```sh
./run-scout.sh /path/to/my-search pipelines/jobs.yml
```

I ran it that way and it appended the run to `scout.log` and exited 0. It needs the `scout` command from step 1 on the PATH that cron or launchd uses. Both example files set one. cron does not catch up if the computer was asleep, but the lookback covers the gap on the next run.

## 10. Privacy

- Your pipeline, state and digests live in your repository or folder. Keep the repository private.
- scout only makes requests to the sources you configure (public job boards, feeds and pages) and the notification channels you add. It identifies itself as `scout/<version>` with a link to this repository.
- The optional model step, off by default, sends a lead's text to the Anthropic API. It only runs if you set `criteria.model.enabled: true` and provide `ANTHROPIC_API_KEY`. Without a key it is skipped, never faked.
- Do not put API keys or webhook URLs in the pipeline file. Use repository secrets or environment variables.
- Do not add a real company's or person's details to a public fork. A `.denylist` file (see [CONTRIBUTING.md](../CONTRIBUTING.md)) can catch slips.

## When something looks wrong

- `scout validate <file>` first. It names the key that is wrong.
- A source that fails prints a `warning:` line with its id and the reason. The run carries on with the others.
- `scout run ... --json` prints the run summary as JSON on stdout, with progress on stderr.
- A lead that is not in the digest is in `state/<pipeline>/leads.json` with its score and the reasons. `seen.md` lists everything scout has surfaced or decided.
