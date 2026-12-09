// Extraction table: fictional postings in British and US phrasing, with the values a careful human
// would read off them. Only the fields listed in `want` are checked; null means "not stated".

import type { Extraction } from "../../../src/types.ts";

type Want = { [K in keyof Extraction]?: Extraction[K]["value"] };

export interface ExtractCase {
  name: string;
  text: string;
  title?: string;
  location?: string;
  want: Want;
}

export const PAY_CASES: ExtractCase[] = [
  {
    name: "comma range with pound signs",
    text: "Salary: £55,000 - £65,000 plus benefits.",
    want: { payMin: 55000, payMax: 65000, payCurrency: "GBP", payPeriod: "year" },
  },
  {
    name: "k range",
    text: "We pay £55k-£65k depending on experience.",
    want: { payMin: 55000, payMax: 65000, payCurrency: "GBP", payPeriod: "year" },
  },
  {
    name: "currency code with k on the upper bound only",
    text: "Compensation: GBP 55-65k + equity",
    want: { payMin: 55000, payMax: 65000, payCurrency: "GBP", payPeriod: "year" },
  },
  {
    name: "US dollars with en dash and capital K",
    text: "The base salary range for this role is $120K–$150K.",
    want: { payMin: 120000, payMax: 150000, payCurrency: "USD", payPeriod: "year" },
  },
  {
    name: "European thousands separators",
    text: "Gehalt / salary: €60.000 – €70.000 brutto.",
    want: { payMin: 60000, payMax: 70000, payCurrency: "EUR", payPeriod: "year" },
  },
  {
    name: "up to gives a maximum only",
    text: "Salary up to £70k for the right person.",
    want: { payMin: null, payMax: 70000, payCurrency: "GBP", payPeriod: "year" },
  },
  {
    name: "from gives a minimum only",
    text: "Salary from £45k, reviewed every six months.",
    want: { payMin: 45000, payMax: null, payCurrency: "GBP", payPeriod: "year" },
  },
  {
    name: "day rate",
    text: "Contract: £300-£400 per day, outside IR35, six months.",
    want: { payMin: 300, payMax: 400, payCurrency: "GBP", payPeriod: "day" },
  },
  {
    name: "hourly slash",
    text: "Pay is £25/hour for weekend shifts.",
    want: { payMin: 25, payMax: 25, payCurrency: "GBP", payPeriod: "hour" },
  },
  {
    name: "monthly",
    text: "Stipend-free internship paying £4,500 per month for twelve weeks.",
    want: { payMin: 4500, payMax: 4500, payCurrency: "GBP", payPeriod: "month" },
  },
  {
    name: "competitive salary is not a number",
    text: "We offer a competitive salary and generous holiday.",
    want: { payMin: null, payMax: null, payCurrency: null, payPeriod: null },
  },
  {
    name: "single value sets both",
    text: "Salary: £50,000 per annum.",
    want: { payMin: 50000, payMax: 50000, payCurrency: "GBP", payPeriod: "year" },
  },
  {
    name: "funding amount ignored, salary kept",
    text: "Larkspur Labs raised £4m in March. The role pays £60,000 - £70,000.",
    want: { payMin: 60000, payMax: 70000, payCurrency: "GBP", payPeriod: "year" },
  },
  {
    name: "funding amount alone is not pay",
    text: "Ottermill has raised $12 million from investors and is growing fast.",
    want: { payMin: null, payMax: null, payCurrency: null },
  },
  {
    name: "seed round in thousands is not pay",
    text: "We closed a £750,000 seed round last year.",
    want: { payMin: null, payMax: null },
  },
  {
    name: "revenue is not pay",
    text: "We passed $2,000,000 in revenue and $150k MRR this quarter.",
    want: { payMin: null, payMax: null },
  },
  {
    name: "learning budget is not pay",
    text: "Perks: £1,000 annual learning budget and a £500 home office allowance.",
    want: { payMin: null, payMax: null },
  },
  {
    name: "budget ignored when salary follows",
    text: "You get a £1,500 learning budget. Salary £48,000 - £52,000.",
    want: { payMin: 48000, payMax: 52000 },
  },
  {
    name: "user counts are not pay",
    text: "Our app is used by 40,000 users and 300 customers.",
    want: { payMin: null, payCurrency: null },
  },
  {
    name: "US phrasing with to",
    text: "Pay range: $95,000 to $115,000 annually, plus benefits.",
    want: { payMin: 95000, payMax: 115000, payCurrency: "USD", payPeriod: "year" },
  },
  {
    name: "between and",
    text: "Salary between £40,000 and £46,000 depending on experience.",
    want: { payMin: 40000, payMax: 46000, payCurrency: "GBP" },
  },
  {
    name: "currency code after the numbers",
    text: "Base: 70,000 - 80,000 EUR per year.",
    want: { payMin: 70000, payMax: 80000, payCurrency: "EUR", payPeriod: "year" },
  },
  {
    name: "euro sign after the number",
    text: "Salaire: 55 000 € - 62 000 € par an.",
    want: { payMin: 55000, payMax: 62000, payCurrency: "EUR" },
  },
  {
    name: "plus sign means a minimum",
    text: "Salary: £80k+ plus meaningful equity.",
    want: { payMin: 80000, payMax: null, payCurrency: "GBP", payPeriod: "year" },
  },
  {
    name: "hourly range US",
    text: "This is a part-time role at $40-$50/hr.",
    want: { payMin: 40, payMax: 50, payCurrency: "USD", payPeriod: "hour" },
  },
  {
    name: "pro rata daily rate written before",
    text: "Day rate: £450 - £550, inside IR35.",
    want: { payMin: 450, payMax: 550, payCurrency: "GBP", payPeriod: "day" },
  },
  {
    name: "decimal hourly",
    text: "Starting pay £12.50 an hour, rising after training.",
    want: { payMin: 12.5, payMax: 12.5, payCurrency: "GBP", payPeriod: "hour" },
  },
  {
    name: "bonus amount not taken over salary",
    text: "£65,000 base salary plus a bonus of up to £10,000.",
    want: { payMin: 65000, payMax: 65000, payCurrency: "GBP" },
  },
  {
    name: "salary word with no currency",
    text: "Salary: 52,000 - 58,000 per annum.",
    want: { payMin: 52000, payMax: 58000, payCurrency: null, payPeriod: "year" },
  },
  {
    name: "bare numbers with no currency or salary word",
    text: "We ship 10,000 - 20,000 parcels a day.",
    want: { payMin: null, payMax: null },
  },
  {
    name: "a day off is not a day rate",
    text: "Salary £45,000 and a day off on your birthday.",
    want: { payMin: 45000, payPeriod: "year" },
  },
  // Investors' cheques, tickets and fund sizes are not pay, and nor is anything without a sign
  // that it pays for a role.
  {
    name: "first cheque is not pay",
    text: "Ottermill Ventures writes a first cheque of £400k and expects to lead.",
    want: { payMin: null, payMax: null, payCurrency: null, payPeriod: null },
  },
  {
    name: "cheque range is not pay even with the word range",
    text: "Bramblecote Capital has an initial cheque range of £250k to £1m.",
    want: { payMin: null, payMax: null, payCurrency: null },
  },
  {
    name: "tickets in euros are not pay",
    text: "The syndicate writes €300k tickets and has a €45m fund.",
    want: { payMin: null, payMax: null, payCurrency: null },
  },
  {
    name: "US checks are not pay",
    text: "Pinecliff invests $650k checks into seed companies.",
    want: { payMin: null, payMax: null, payCurrency: null },
  },
  {
    name: "cheques of a range are not pay",
    text: "Quayside Angels writes cheques of £60k to £120k.",
    want: { payMin: null, payMax: null, payCurrency: null },
  },
  {
    name: "typical investment is not pay",
    text: "Its typical investment is £350k.",
    want: { payMin: null, payMax: null },
  },
  {
    name: "currency amount with no sign of a role is not pay",
    text: "Fernhollow sold £300,000 of sleep kits through pharmacies.",
    want: { payMin: null, payMax: null, payCurrency: null },
  },
  {
    name: "bare amount in a job posting is pay",
    text: "You will own the forecast and report to the CFO. £58,000 - £64,000.",
    want: { payMin: 58000, payMax: 64000, payCurrency: "GBP", payPeriod: "year" },
  },
  {
    name: "amount followed by plus share options is pay",
    text: "Data analyst at Pebblewise: £61k-£69k plus share options.",
    want: { payMin: 61000, payMax: 69000, payCurrency: "GBP", payPeriod: "year" },
  },
  {
    name: "amount followed by basic is pay",
    text: "£27,500 basic, rising after probation.",
    want: { payMin: 27500, payMax: 27500, payCurrency: "GBP", payPeriod: "year" },
  },
  {
    name: "commission only role has no pay",
    text: "This is a commission-only role, so there is no basic salary. Last year our best closer earned more than £95,000.",
    want: { payMin: null, payMax: null, payCurrency: null, payPeriod: null },
  },
  {
    name: "no base salary has no pay",
    text: "There is no base salary: you will keep 25% of each deal, and top performers took home £80,000.",
    want: { payMin: null, payMax: null },
  },
];

/**
 * Formats seen in real postings that the first table missed: a currency code or word after the
 * numbers, a pay heading on the line above, a figure on its own line, "DOE", OTE beside a base,
 * and day or hourly rates with no other context. En dashes are written as – escapes.
 */
export const PAY_FORMAT_CASES: ExtractCase[] = [
  {
    name: "currency code after a to range on its own line",
    text: "Operations Associate\nKestrel Health, Leeds\n38000 to 45000 GBP\nHybrid, two days a week in the office.",
    want: { payMin: 38000, payMax: 45000, payCurrency: "GBP", payPeriod: "year" },
  },
  {
    name: "currency code after a to range as its own sentence",
    text: "Operations Associate at Kestrel Health. 38000 to 45000 GBP.",
    want: { payMin: 38000, payMax: 45000, payCurrency: "GBP", payPeriod: "year" },
  },
  {
    name: "currency code after a comma range with per annum",
    text: "Compensation: 45,000-55,000 GBP per annum.",
    want: { payMin: 45000, payMax: 55000, payCurrency: "GBP", payPeriod: "year" },
  },
  {
    name: "k range with EUR after, on its own line",
    text: "Senior Analyst, Berlin\n55k-65k EUR",
    want: { payMin: 55000, payMax: 65000, payCurrency: "EUR", payPeriod: "year" },
  },
  {
    name: "space as thousands separator, en dash, EUR after",
    text: "Salary: 60 000 – 70 000 EUR",
    want: { payMin: 60000, payMax: 70000, payCurrency: "EUR", payPeriod: "year" },
  },
  {
    name: "space as thousands separator on its own line with a period",
    text: "Platform Engineer (Lisbon)\n60 000 – 70 000 EUR per year",
    want: { payMin: 60000, payMax: 70000, payCurrency: "EUR", payPeriod: "year" },
  },
  {
    name: "pound sign with k on the upper bound only, DOE",
    text: "Product Designer in Bristol, £45-55k DOE.",
    want: { payMin: 45000, payMax: 55000, payCurrency: "GBP", payPeriod: "year" },
  },
  {
    name: "k on the upper bound with GBP after, on its own line",
    text: "Product Designer\n45-55k GBP",
    want: { payMin: 45000, payMax: 55000, payCurrency: "GBP", payPeriod: "year" },
  },
  {
    name: "capital K with en dash and plus equity",
    text: "Founding engineer at Pebblewise: £45K–£55K + equity",
    want: { payMin: 45000, payMax: 55000, payCurrency: "GBP", payPeriod: "year", equity: true },
  },
  {
    name: "between and on its own line",
    text: "Finance Associate, Larkspur Labs\nbetween £40,000 and £50,000",
    want: { payMin: 40000, payMax: 50000, payCurrency: "GBP", payPeriod: "year" },
  },
  {
    name: "up to with no currency and DOE",
    text: "We're offering up to 55k DOE.",
    want: { payMin: null, payMax: 55000, payCurrency: null, payPeriod: "year" },
  },
  {
    name: "up to under a salary heading",
    text: "Salary\nUp to 55k",
    want: { payMin: null, payMax: 55000, payCurrency: null, payPeriod: "year" },
  },
  {
    name: "starting at on its own line",
    text: "Junior Analyst\nStarting at £38k.",
    want: { payMin: 38000, payMax: null, payCurrency: "GBP", payPeriod: "year" },
  },
  {
    name: "OTE first with base in brackets gives the base",
    text: "Account Executive. OTE £70k (base £45k).",
    want: { payMin: 45000, payMax: 45000, payCurrency: "GBP", payPeriod: "year" },
  },
  {
    name: "base first then OTE gives the base",
    text: "£45k base, £70k OTE, uncapped commission.",
    want: { payMin: 45000, payMax: 45000, payCurrency: "GBP", payPeriod: "year" },
  },
  {
    name: "on-target earnings spelt out gives the base",
    text: "On-target earnings of £70k, base £45k.",
    want: { payMin: 45000, payMax: 45000, payCurrency: "GBP", payPeriod: "year" },
  },
  {
    name: "OTE alone is still pay",
    text: "OTE £90k, uncapped.",
    want: { payMin: 90000, payMax: 90000, payCurrency: "GBP", payPeriod: "year" },
  },
  {
    name: "day rate with a slash and IR35",
    text: "£500/day outside IR35",
    want: { payMin: 500, payMax: 500, payCurrency: "GBP", payPeriod: "day" },
  },
  {
    name: "day rate written pd",
    text: "Six-month contract, £500pd outside IR35.",
    want: { payMin: 500, payMax: 500, payCurrency: "GBP", payPeriod: "day" },
  },
  {
    name: "hourly range with en dash and an hour",
    text: "£30–£35 an hour, weekends only.",
    want: { payMin: 30, payMax: 35, payCurrency: "GBP", payPeriod: "hour" },
  },
  {
    name: "pounds as a word after the numbers",
    text: "Salary: 38,000 to 45,000 pounds",
    want: { payMin: 38000, payMax: 45000, payCurrency: "GBP", payPeriod: "year" },
  },
  {
    name: "euros as a word after a k range",
    text: "Salary: 55k-65k euros",
    want: { payMin: 55000, payMax: 65000, payCurrency: "EUR", payPeriod: "year" },
  },
  {
    name: "sterling as a word",
    text: "The role pays 40,000 sterling a year.",
    want: { payMin: 40000, payMax: 40000, payCurrency: "GBP", payPeriod: "year" },
  },
  {
    name: "currency code in the label",
    text: "Salary (GBP): 38000 to 45000",
    want: { payMin: 38000, payMax: 45000, payCurrency: "GBP", payPeriod: "year" },
  },
  {
    name: "heading with a currency code and a blank line",
    text: "Salary range (EUR)\n\n50,000 - 60,000",
    want: { payMin: 50000, payMax: 60000, payCurrency: "EUR", payPeriod: "year" },
  },
  {
    name: "day rate heading",
    text: "Day rate\n£450 - £550",
    want: { payMin: 450, payMax: 550, payCurrency: "GBP", payPeriod: "day" },
  },
  {
    name: "circa abbreviated to c.",
    text: "Salary c. £50k plus bonus.",
    want: { payMin: 50000, payMax: 50000, payCurrency: "GBP", payPeriod: "year" },
  },
  // The new routes to pay must not let investment figures, perks or counts back in.
  {
    name: "ticket size heading is not a pay heading",
    text: "Ticket size\n£250k - £500k",
    want: { payMin: null, payMax: null, payCurrency: null, payPeriod: null },
  },
  {
    name: "round size heading with a code after",
    text: "Round size\n400000 to 600000 GBP",
    want: { payMin: null, payMax: null, payCurrency: null },
  },
  {
    name: "cheque range as its own sentence after an investor line",
    text: "Bramblecote Capital invests at seed. £250k to £400k.",
    want: { payMin: null, payMax: null, payCurrency: null },
  },
  {
    name: "lone figure after a funding line",
    text: "We raised £4m last year.\n£45,000 - £55,000",
    want: { payMin: null, payMax: null },
  },
  {
    name: "learning budget under a compensation heading",
    text: "Compensation & benefits\n- £1,000 learning budget",
    want: { payMin: null, payMax: null, payCurrency: null },
  },
  {
    name: "revenue growth from and to",
    text: "Revenue grew from £40k to £90k last year.",
    want: { payMin: null, payMax: null },
  },
  {
    name: "growth from and to with no money word",
    text: "Bookings went from £40k to £90k in a year.",
    want: { payMin: null, payMax: null },
  },
  {
    name: "single figure alone on a line is not enough",
    text: "Fernhollow sells sleep kits through 300 pharmacies.\n£300,000",
    want: { payMin: null, payMax: null, payCurrency: null },
  },
  {
    name: "user counts with between and",
    text: "Between 40,000 and 50,000 users rely on the app.",
    want: { payMin: null, payMax: null },
  },
  {
    name: "a benefits heading does not label a count",
    text: "Benefits\n- 25,000 air miles a year",
    want: { payMin: null, payMax: null },
  },
  {
    name: "a fund in a currency word is not pay",
    text: "Ottermill Ventures has a 45 million pounds fund.",
    want: { payMin: null, payMax: null, payCurrency: null },
  },
];

export const EQUITY_CASES: ExtractCase[] = [
  { name: "equity offered", text: "£60k + equity.", want: { equity: true } },
  { name: "share options", text: "Everyone gets share options in Kestrel Health.", want: { equity: true } },
  { name: "EMI scheme", text: "Generous EMI scheme and 30 days holiday.", want: { equity: true } },
  { name: "US stock options", text: "Competitive pay and stock options.", want: { equity: true } },
  { name: "RSUs", text: "Total compensation includes RSUs.", want: { equity: true } },
  { name: "explicit no equity", text: "Please note there is no equity with this contract role.", want: { equity: false } },
  { name: "does not offer equity", text: "This position does not include equity.", want: { equity: false } },
  { name: "not mentioned", text: "Great team, good coffee, flexible hours.", want: { equity: null } },
  { name: "diversity equity and inclusion", text: "We care about diversity, equity and inclusion.", want: { equity: null } },
  { name: "private equity", text: "Brackenridge is backed by a private equity firm.", want: { equity: null } },
  { name: "equity funding round", text: "We recently closed an equity funding round.", want: { equity: null } },
  { name: "DEI then real equity", text: "We value equity and inclusion. Package: salary plus equity.", want: { equity: true } },
  { name: "plus options after a salary", text: "Salary £44,000 - £49,000 plus options.", want: { equity: true } },
  { name: "with options after a salary", text: "£63,000 - £71,000, with options, and a four-day week.", want: { equity: true } },
  { name: "options to work from home are not equity", text: "Salary £40,000, with options to work from home.", want: { equity: null } },
  { name: "payment options are not equity", text: "We give shoppers more payment options at checkout.", want: { equity: null } },
];

export const YEARS_CASES: ExtractCase[] = [
  { name: "plus years", text: "You have 3+ years of experience in product analytics.", want: { yearsExperience: 3 } },
  { name: "at least", text: "At least 2 years' experience with SQL.", want: { yearsExperience: 2 } },
  { name: "range gives lower bound", text: "2-4 years experience in a B2B SaaS company.", want: { yearsExperience: 2 } },
  { name: "number word", text: "Five years of experience leading data teams.", want: { yearsExperience: 5 } },
  { name: "minimum of", text: "A minimum of 4 years in a product role.", want: { yearsExperience: 4 } },
  { name: "company history ignored", text: "Founded 5 years ago, Fernhollow now serves 200 clinics.", want: { yearsExperience: null } },
  {
    name: "company history ignored, requirement kept",
    text: "We were founded 6 years ago. You'll have 3 years of experience in growth.",
    want: { yearsExperience: 3 },
  },
  { name: "vesting ignored", text: "Options vest over 4 years with a 1 year cliff.", want: { yearsExperience: null } },
  { name: "not stated", text: "You love talking to customers.", want: { yearsExperience: null } },
  { name: "US yrs", text: "Requirements: 5+ yrs exp in backend engineering.", want: { yearsExperience: 5 } },
  { name: "experience colon", text: "Experience: 3 years minimum.", want: { yearsExperience: 3 } },
  { name: "or more", text: "Ideally 2 or more years working with Python.", want: { yearsExperience: 2 } },
  { name: "word range", text: "two to three years' experience in consulting", want: { yearsExperience: 2 } },
  { name: "past years ignored", text: "Over the past 3 years we have grown tenfold.", want: { yearsExperience: null } },
  { name: "contract length ignored", text: "This is a 2 year fixed-term contract. 1+ years in research.", want: { yearsExperience: 1 } },
  { name: "company age in operation ignored", text: "Pebblewise employs 90 people across its 7 years in operation.", want: { yearsExperience: null } },
  { name: "years live ignored", text: "The app has been live for 4 years. You need 2 years of experience.", want: { yearsExperience: 2 } },
];

export const WORKPLACE_CASES: ExtractCase[] = [
  { name: "fully remote states no office days", text: "This role is fully remote.", want: { workplace: "remote", officeDaysPerWeek: null } },
  { name: "remote-first", text: "We are remote-first with an office in Bristol.", want: { workplace: "remote", officeDaysPerWeek: null } },
  { name: "hybrid word", text: "Hybrid working from our Manchester office.", want: { workplace: "hybrid", officeDaysPerWeek: null } },
  {
    name: "three days in the office",
    text: "You'll be in the office 3 days a week.",
    want: { workplace: "hybrid", officeDaysPerWeek: 3 },
  },
  {
    name: "five days onsite",
    text: "This role is 5 days a week in our office in Leeds.",
    want: { workplace: "onsite", officeDaysPerWeek: 5 },
  },
  { name: "office-based", text: "This is an office-based role.", want: { workplace: "onsite", officeDaysPerWeek: null } },
  { name: "on-site", text: "On-site at our lab in Cambridge.", want: { workplace: "onsite" } },
  { name: "remote within a country", text: "Location: Remote (UK)", want: { workplace: "remote" } },
  { name: "remote within the US", text: "Remote within the US; we hire in most states.", want: { workplace: "remote" } },
  { name: "word count of office days", text: "Two days in office, the rest from home.", want: { workplace: "hybrid", officeDaysPerWeek: 2 } },
  {
    name: "weekday range",
    text: "We're in office Tuesday to Thursday and remote otherwise.",
    want: { workplace: "hybrid", officeDaysPerWeek: 3 },
  },
  {
    name: "weekday list",
    text: "The team meets on-site on Mondays and Thursdays.",
    want: { workplace: "hybrid", officeDaysPerWeek: 2 },
  },
  { name: "location field only", text: "Join our data team.", location: "London (Hybrid)", want: { workplace: "hybrid" } },
  { name: "remote location field", text: "Join our data team.", location: "Remote - Europe", want: { workplace: "remote" } },
  {
    name: "remote patient monitoring is not a workplace",
    text: "Quillfield builds remote patient monitoring for care homes.",
    want: { workplace: null, officeDaysPerWeek: null },
  },
  { name: "not a remote role", text: "Please note this is not a remote role.", want: { workplace: "onsite" } },
  { name: "hybrid cloud is not hybrid", text: "Experience with hybrid cloud infrastructure.", want: { workplace: null } },
  { name: "four-day week is not office days", text: "We work a 4-day week and offer 25 days holiday.", want: { officeDaysPerWeek: null } },
  {
    name: "full time in the office is onsite without a day count",
    text: "You'll work full-time in the office alongside the founders.",
    want: { workplace: "onsite", officeDaysPerWeek: null },
  },
  { name: "once a week", text: "We get together once a week in the office.", want: { workplace: "hybrid", officeDaysPerWeek: 1 } },
  {
    name: "US work from home phrasing",
    text: "You can work remotely from anywhere in the US.",
    want: { workplace: "remote", officeDaysPerWeek: null },
  },
  { name: "nothing stated", text: "We build tools for accountants.", want: { workplace: null, officeDaysPerWeek: null } },
  // Office days only from a stated number of days or named days.
  { name: "100% remote states no office days", text: "We are 100% remote across Scotland.", want: { workplace: "remote", officeDaysPerWeek: null } },
  { name: "hybrid then a count", text: "Hybrid, two days a week.", want: { workplace: "hybrid", officeDaysPerWeek: 2 } },
  { name: "hybrid colon count in a named office", text: "Hybrid: 3 days per week at our Leith office.", want: { workplace: "hybrid", officeDaysPerWeek: 3 } },
  {
    name: "office name with an apostrophe",
    text: "Two days a week in our St John's Wood office.",
    want: { workplace: "hybrid", officeDaysPerWeek: 2 },
  },
  {
    name: "count a week in a named place",
    text: "Hybrid working, with three days a week in Didsbury.",
    want: { workplace: "hybrid", officeDaysPerWeek: 3 },
  },
  { name: "count a week in a month is not office days", text: "Induction runs 3 days a week in March.", want: { officeDaysPerWeek: null } },
  {
    name: "in the office on a count",
    text: "The sales team is in the Glasgow office on two days per week.",
    want: { workplace: "hybrid", officeDaysPerWeek: 2 },
  },
  {
    name: "office-based role with a count stays onsite",
    text: "This is an office-based position, four days a week.",
    want: { workplace: "onsite", officeDaysPerWeek: 4 },
  },
  {
    name: "office based in a town with a count",
    text: "Office based in Derby, five days a week.",
    want: { workplace: "onsite", officeDaysPerWeek: 5 },
  },
  {
    name: "remote-first with a stated count is hybrid",
    text: "We're remote-first, but the team meets in our Bath office one day a week.",
    want: { workplace: "hybrid", officeDaysPerWeek: 1 },
  },
  { name: "remote with meet-ups", text: "Fully remote within the UK; we meet up twice a year.", want: { workplace: "remote", officeDaysPerWeek: null } },
];

export const COMPANY_CASES: ExtractCase[] = [
  { name: "we are a Series A startup", text: "We are a Series A startup in climate data.", want: { companyStage: "series-a" } },
  { name: "backed by seed round", text: "Backed by our £4m seed round, we're hiring.", want: { companyStage: "seed", payMin: null } },
  { name: "pre-seed", text: "Pre-seed, two founders, big ambitions.", want: { companyStage: "pre-seed" } },
  { name: "series B", text: "Following our Series B, we're scaling the team.", want: { companyStage: "series-b" } },
  { name: "series D is c-plus", text: "Kestrel Health raised a Series D last spring.", want: { companyStage: "series-c-plus" } },
  { name: "growth stage", text: "A growth-stage fintech with 300 customers.", want: { companyStage: "series-c-plus" } },
  { name: "publicly listed", text: "Brackenridge plc is listed on the London Stock Exchange.", want: { companyStage: "public" } },
  { name: "since IPO", text: "Since our IPO in 2023 we have doubled the team.", want: { companyStage: "public" } },
  { name: "bootstrapped", text: "We're bootstrapped and profitable.", want: { companyStage: "bootstrapped" } },
  { name: "profitable without funding", text: "Profitable without outside investment since 2019.", want: { companyStage: "bootstrapped" } },
  {
    name: "later stage wins when both named",
    text: "After our seed round in 2024 we closed a Series A this year.",
    want: { companyStage: "series-a" },
  },
  { name: "future round ignored", text: "We are a seed-stage company preparing for our Series A.", want: { companyStage: "seed" } },
  { name: "customers' stage ignored", text: "We help Series A founders hire their first engineers.", want: { companyStage: null } },
  { name: "investor portfolio ignored", text: "Ottermill Ventures invests in seed-stage startups.", want: { companyStage: null } },
  { name: "no stage", text: "We make software for vets.", want: { companyStage: null } },
  { name: "team of 12", text: "You'll join a team of 12 in Shoreditch.", want: { headcount: 12 } },
  { name: "40 people", text: "We're 40 people across London and Lisbon.", want: { headcount: 40 } },
  { name: "50+ employees", text: "Larkspur Labs has 50+ employees.", want: { headcount: 50 } },
  { name: "15-person team", text: "A 15-person team building payroll tools.", want: { headcount: 15 } },
  { name: "range lower bound", text: "We have 10-20 employees.", want: { headcount: 10 } },
  { name: "strong", text: "We're 25 strong and growing.", want: { headcount: 25 } },
  { name: "word count", text: "We're a team of eight engineers and designers.", want: { headcount: 8 } },
  { name: "users are not staff", text: "Trusted by 10,000 people every day.", want: { headcount: null } },
  { name: "customers with employees", text: "We serve companies with 50-500 employees.", want: { headcount: null } },
  { name: "functional team is not the company", text: "You'll join a data team of 4.", want: { headcount: null } },
  { name: "headcount label", text: "Headcount: 35", want: { headcount: 35 } },
  { name: "employees count with comma", text: "Brackenridge employs over 1,200 employees worldwide.", want: { headcount: 1200 } },
  {
    name: "recruiter's client is the employer",
    text: "We are recruiting on behalf of our client, a Series B healthtech in Leeds.",
    want: { companyStage: "series-b" },
  },
  { name: "agency's clients are not the employer", text: "Our clients are mostly Series A startups.", want: { companyStage: null } },
  {
    name: "company of about N people beats a team you join",
    text: "Pebblewise is a Series C company of about 700 people. You will join a team of five.",
    want: { headcount: 700 },
  },
  {
    name: "N-person with words before company",
    text: "Bramblecote, a 52-person seed-stage climate company, is hiring.",
    want: { headcount: 52, companyStage: "seed" },
  },
  { name: "N-person functional team is not the company", text: "You'll join a 6-person data team.", want: { headcount: null } },
  { name: "waiting list is not staff", text: "Pebblewise has a waiting list of 18,000 people.", want: { headcount: null } },
  {
    name: "investee staff in a deal announcement are not the investor's",
    text: "Ottermill Capital led the £3m seed round in Pebblewise. Pebblewise has 30,000 users and 25 staff.",
    want: { headcount: null, companyStage: "seed" },
  },
  {
    name: "investee employs people in a deal announcement",
    text: "Bramblecote Partners has led a $40m series C in Quayline Labs. Quayline Labs employs 450 people.",
    want: { headcount: null, companyStage: "series-c-plus" },
  },
  {
    name: "investor's own staff in a deal announcement",
    text: "Ottermill Capital led the £2m pre-seed round in Pebblewise. The firm has 6 staff and a £30m fund.",
    want: { headcount: 6, payMin: null },
  },
  {
    name: "named company employs people outside deal news",
    text: "Quayline Labs employs 450 people and is hiring an analyst.",
    want: { headcount: 450 },
  },
];

export const FULL_CASES: ExtractCase[] = [
  {
    name: "British startup posting",
    title: "Product Analyst",
    location: "London",
    text: [
      "Product Analyst",
      "Kestrel Health is a seed-stage health startup and a team of 14 based in London.",
      "Salary: £55,000 - £65,000 + EMI options.",
      "We're hybrid, in the office 2 days a week.",
      "You have 2+ years of experience in analytics. Founded 3 years ago.",
    ].join("\n"),
    want: {
      payMin: 55000,
      payMax: 65000,
      payCurrency: "GBP",
      payPeriod: "year",
      equity: true,
      yearsExperience: 2,
      workplace: "hybrid",
      officeDaysPerWeek: 2,
      companyStage: "seed",
      headcount: 14,
    },
  },
  {
    name: "US posting",
    title: "Senior Data Engineer",
    location: "Remote, US",
    text: [
      "Larkspur Labs is a Series B company with 120 employees.",
      "Compensation: $150,000 - $180,000 plus stock options.",
      "This position is fully remote. 5+ years of experience required.",
    ].join("\n"),
    want: {
      payMin: 150000,
      payMax: 180000,
      payCurrency: "USD",
      payPeriod: "year",
      equity: true,
      yearsExperience: 5,
      workplace: "remote",
      officeDaysPerWeek: null,
      companyStage: "series-b",
      headcount: 120,
    },
  },
  {
    name: "sparse posting",
    title: "Operations Associate",
    text: "Operations Associate\nHelp us run the business. Competitive salary.",
    want: {
      payMin: null,
      payMax: null,
      payCurrency: null,
      payPeriod: null,
      equity: null,
      yearsExperience: null,
      workplace: null,
      officeDaysPerWeek: null,
      companyStage: null,
      headcount: null,
    },
  },
  {
    name: "adversarial funding-heavy posting",
    title: "Founding Engineer",
    text: [
      "Fernhollow raised £3.5m in seed funding and serves 2,000 customers and 40,000 users.",
      "We were founded 4 years ago. No equity for contractors; this is a contract role at £500 per day.",
      "Onsite five days a week at our Bristol studio.",
    ].join("\n"),
    want: {
      payMin: 500,
      payMax: 500,
      payCurrency: "GBP",
      payPeriod: "day",
      equity: false,
      yearsExperience: null,
      workplace: "onsite",
      officeDaysPerWeek: 5,
      companyStage: "seed",
      headcount: null,
    },
  },
  {
    name: "investor deal announcement",
    title: "Ottermill Capital leads £2.5m seed in Pebblewise",
    location: "London, UK",
    text: [
      "Ottermill Capital has led a £2.5m seed round in Pebblewise, a London sleep app.",
      "Partner Sam Sample said the fund, which has a £50m fund, writes a first cheque of £400k to £1.2m.",
      "Pebblewise has 120,000 users, 35 staff and is 4 years old.",
    ].join("\n"),
    want: {
      payMin: null,
      payMax: null,
      payCurrency: null,
      payPeriod: null,
      equity: null,
      yearsExperience: null,
      workplace: null,
      officeDaysPerWeek: null,
      companyStage: "seed",
      headcount: null,
    },
  },
];

export const ALL_CASES: ExtractCase[] = [
  ...PAY_CASES,
  ...PAY_FORMAT_CASES,
  ...EQUITY_CASES,
  ...YEARS_CASES,
  ...WORKPLACE_CASES,
  ...COMPANY_CASES,
  ...FULL_CASES,
];
