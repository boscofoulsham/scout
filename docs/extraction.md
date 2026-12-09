# What scout reads out of a lead

For every lead, scout reads ten fields out of the title and description: pay (four fields), equity, years of experience, workplace, office days, company stage and headcount. It uses fixed rules, not a model, so the same text always gives the same answer. Each field comes with the snippet of text that justifies it, so you can check any value in a few seconds.

A field is `null` when the text does not state it clearly. scout prefers `null` to a guess: a criterion on a null field uses its `missing` setting (`fail` by default), so a wrong value would do more harm than a missing one.

The text examined is the lead's title and description, plus its location on its own line when the description does not already contain it. Only the first 100,000 characters are read.

## Pay: `payMin`, `payMax`, `payCurrency`, `payPeriod`

`payCurrency` is `GBP`, `EUR` or `USD`. `payPeriod` is `year`, `month`, `day` or `hour`. A single figure sets `payMin` and `payMax` to the same value.

Amounts recognised:

| Phrasing | Example | Result |
| --- | --- | --- |
| Range with currency signs | `Salary: £55,000 - £65,000` | 55000 to 65000 GBP a year |
| Range in thousands | `We pay £55k-£65k` | 55000 to 65000 GBP |
| `k` on the upper bound only | `£45-55k` | 45000 to 55000 GBP |
| Currency code before | `Range: USD 140k - 170k` | 140000 to 170000 USD |
| Currency code after | `38000 to 45000 GBP` | 38000 to 45000 GBP |
| Currency word after | `Salary: 38,000 to 45,000 pounds` | 38000 to 45000 GBP (also `sterling`, `euros`, `dollars`) |
| Currency in the label | `Salary (GBP): 38000 to 45000` | 38000 to 45000 GBP |
| European separators | `€60.000 - €70.000`, `60 000 - 70 000 EUR` | 60000 to 70000 EUR |
| `between ... and ...` | `between £40,000 and £50,000` | 40000 to 50000 GBP |
| Upper limit only | `Salary up to £70k` | `payMin` null, `payMax` 70000 (also `max`, `capped at`, `no more than`) |
| Lower limit only | `starting at £38k`, `£80k+` | `payMin` 38000, `payMax` null (also `from`, `at least`, `in excess of`) |
| Approximate | `Salary c. £50k`, `circa £50k` | 50000 |
| Day rate | `£500/day outside IR35` | 500 GBP a day (also `per day`, `p/d`, `pd`, `Day rate: £450`) |
| Hourly rate | `£30-£35 an hour` | 30 to 35 GBP an hour (also `/hr`, `p/h`, `ph`, `hourly`) |
| Monthly | `£4,500 per month` | 4500 GBP a month (also `pcm`) |
| Annual | `£50,000 per annum` | 50000 GBP a year (also `p.a.`, `a year`, `annually`) |

With no period stated, an amount of 10,000 or more is taken as annual.

An amount only counts as pay when something says it pays for a role. Any one of these is enough:

- a salary word earlier in the same sentence: `Salary`, `pay`, `compensation`, `base`, `OTE`, `package`, `rate`, `range`, `band`;
- a pay heading on the line above, with at most one blank line between: `Salary`, `Compensation:`, `Day rate`, `Salary range (EUR)`;
- a period right after it: `£45,000 per annum`;
- a pay word right after it: `£65,000 base salary`, `£27,500 basic`, `£61k-£69k plus share options`, `$90,000 + bonus`, `55k DOE`, `£50k depending on experience`, `negotiable`;
- the amount is a line or sentence on its own and has a currency plus a range, a period, `up to` or `from`: a line that reads just `55k-65k EUR`;
- the text reads like a job posting (`the role`, `you will`, `we're hiring`, `apply`).

An amount with no currency needs a salary word, a pay heading or a pay word after it, and must be in thousands (`55k`, `52,000`).

OTE and base pay: when both are stated, the base wins, because it is what the role guarantees. `OTE £70k (base £45k)` gives 45000, and the evidence quotes both figures when they sit close together on one line. OTE alone (`OTE £90k`) is still read as pay.

Pay is `null` when:

- no figure is given: `competitive salary`;
- the amount is in millions or billions: `£4m`;
- the words before or after it are about money that is not pay: funding, rounds, investment, cheques, tickets, funds, valuation, revenue, ARR, sales, budgets, allowances, stipends, bonuses, pensions, prices and fees (`a £1,000 learning budget`, `writes a first cheque of £400k`);
- it counts something: `40,000 users`, `300 customers`;
- the line above is about investment, for a figure standing on its own: `Ticket size` then `£250k - £500k`;
- it is a bare number with no currency and no salary word: `10,000 - 20,000 parcels a day`;
- it is a single figure on its own line with no period: `£300,000`;
- the role is commission only: `commission-only`, `no basic salary`.

Limits: only GBP, EUR and USD are recognised, and `$` is read as USD. `CHF 100,000` after a salary word gives the numbers with `payCurrency` null; `A$120k` gives nothing. Weekly pay is not recognised. A range in the middle of a sentence with no salary word before it, no period or pay word after it, no pay heading above it, and no job-posting wording elsewhere in the text is left null: `Offers land between £45,000 - £55,000 and we hire fast.` gives `payMin` null, while the same sentence after `You will own reporting.` gives 45000. When a posting gives several figures, the one with the strongest pay context wins, and the earliest among equals.

## Equity: `equity`

`true`, `false` or `null`.

| Phrasing | Example | Result |
| --- | --- | --- |
| Equity or options offered | `£60k + equity`, `share options`, `EMI scheme`, `ESOP`, `RSUs` | true |
| `options` added to a pay figure | `Salary £44,000 - £49,000 plus options` | true |
| Equity ruled out | `there is no equity`, `does not include equity`, `without share options`, `not eligible for stock options` | false |

`null` when equity is not mentioned, or only in another sense: `diversity, equity and inclusion`, `private equity`, `an equity funding round`, `options to work from home`, `payment options`.

## Years of experience: `yearsExperience`

The minimum number of years asked for.

| Phrasing | Example | Result |
| --- | --- | --- |
| Plus | `3+ years of experience` | 3 |
| At least, minimum | `At least 2 years' experience`, `A minimum of 4 years` | 2, 4 |
| Range | `2-4 years experience` | 2 (the lower bound) |
| Number word | `Five years of experience leading data teams` | 5 |

`null` when no number of years is tied to experience, when the years are about the company or a contract (`founded 5 years ago`, `vesting over 4 years`, `a 2 year contract`), or when the number is over 30.

## Workplace: `workplace`

`remote`, `hybrid` or `onsite`.

| Phrasing | Example | Result |
| --- | --- | --- |
| Hybrid | `Hybrid, three days a week` | hybrid |
| Office days from 1 to 4 | `2 days a week in the office` | hybrid |
| Office days of 5 | `five days a week in the office` | onsite |
| Strong remote | `fully remote`, `remote-first`, `work from anywhere` | remote |
| Strong onsite | `office-based`, `full-time in the office`, `not a remote role` | onsite |
| Other remote | `Remote (UK)`, `remote role`, `work remotely` | remote |
| Other onsite | `on-site`, `in person` | onsite |

`null` when nothing is stated, or when the word is about something else: `remote patient monitoring`, `hybrid cloud`. The location field counts too, so a location of `Remote (UK)` gives remote.

## Office days: `officeDaysPerWeek`

| Phrasing | Example | Result |
| --- | --- | --- |
| Count with an office word | `3 days a week in the office`, `in office two days per week` | 3, 2 |
| Office days | `2 office days per week` | 2 |
| Count with hybrid | `Hybrid, three days a week` | 3 |
| Count in a named place | `two days a week in Shoreditch` | 2 |
| Once or twice | `once a week in the office` | 1 |
| Named weekdays | `in the office Tuesday to Thursday` | 3 |
| Range | `2-3 days in the office` | 2 (the lower bound) |

`null` when no number of days is stated, even if the workplace is clear: `fully remote` and `office-based` say nothing about how many days.

## Company stage: `companyStage`

`pre-seed`, `seed`, `series-a`, `series-b`, `series-c-plus`, `public` or `bootstrapped`.

| Phrasing | Example | Result |
| --- | --- | --- |
| Round names | `We are a Series A startup` | series-a |
| Later rounds | `Series D`, `growth stage`, `pre-IPO` | series-c-plus |
| Listed | `a London Stock Exchange listed plc`, `since our IPO` | public |
| No outside money | `bootstrapped`, `self-funded`, `never raised outside funding` | bootstrapped |

When several stages are named, a description of the company itself (`we're a seed-stage company`, `backed by our £4m seed round`) beats a bare mention, and among equals the later stage wins.

`null` when the stage is about other companies (`we invest in seed startups`, `we help Series A founders`) or the future (`ahead of our Series A`).

## Headcount: `headcount`

| Phrasing | Example | Result |
| --- | --- | --- |
| Company size | `a company of around 900 people` | 900 |
| Sized company | `a 48-person Series A software company` | 48 |
| Team | `a team of 12`, `15-person team` | 12, 15 |
| Strength | `we're 30 strong` | 30 |
| Headcount | `Headcount: 35` | 35 |
| People, employees, staff | `45 employees` | 45 |

Ranges give the lower bound. `null` when the count is a department (`a data team of 4`), users or customers (`used by 40,000 people`), or, in a deal announcement, the staff of the company that raised.

## Seeing the evidence for a lead

Every field is stored as a pair: `value`, and `evidence`, a verbatim snippet of the lead text of at most 200 characters (both are null when the field is not stated). The snippet is the whole line when it fits, otherwise the sentence, otherwise a window around the match cut on spaces. It never spans lines, so for pay under a heading it is the amount line alone. Search the posting for the snippet to see it in context.

Over MCP, call `scout_lead` with the lead's exact id, its 7-character handle, an id prefix of at least 6 characters, or part of the title and company (find leads with `scout_search`) and `pipeline` if more than one pipeline is served. The `Extraction:` section has one line per field:

```
Extraction:
  payMin: 45000 (evidence: "Account Executive. OTE £70k (base £45k).")
  payMax: 45000 (evidence: "Account Executive. OTE £70k (base £45k).")
  payCurrency: GBP (evidence: "Account Executive. OTE £70k (base £45k).")
  payPeriod: year (evidence: "Account Executive. OTE £70k (base £45k).")
  equity: not stated
  ...
```

In the state folder (`--state`, `.scout` by default), each pipeline has a folder named after the pipeline's `name`, and its `leads.json` holds every lead. Each lead has an `extraction` object with the ten fields, each as `{ "value": ..., "evidence": ... }`:

```json
"extraction": {
  "payMin": { "value": 38000, "evidence": "38000 to 45000 GBP" },
  "payMax": { "value": 45000, "evidence": "38000 to 45000 GBP" },
  "payCurrency": { "value": "GBP", "evidence": "38000 to 45000 GBP" },
  "payPeriod": { "value": "year", "evidence": "38000 to 45000 GBP" },
  "equity": { "value": null, "evidence": null }
}
```

For example, with `jq`: `jq '.[] | select(.id | startswith("9466ad3")) | .extraction' .scout/jobs/leads.json`.

To use a field in your criteria, name it as `extraction.payMin` and so on; see [guide-own-search.md](guide-own-search.md).
