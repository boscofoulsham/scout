// A second table, written after the extractors and run once before any further change, to check
// that they generalise beyond the cases they were developed against. Same shape as cases.ts.

import type { ExtractCase } from "./cases.ts";

export const HOLDOUT_CASES: ExtractCase[] = [
  {
    name: "salary band label",
    text: "Salary band: £42,000–£48,000 (pro rata for part-time).",
    want: { payMin: 42000, payMax: 48000, payCurrency: "GBP", payPeriod: "year" },
  },
  {
    // Base pay is what the role guarantees, so it wins over OTE (changed deliberately after this table was written).
    name: "OTE with base in brackets",
    text: "OTE £90k (£60k base).",
    want: { payMin: 60000, payMax: 60000, payCurrency: "GBP", payPeriod: "year" },
  },
  {
    name: "US hourly words",
    text: "We pay $32 per hour plus overtime.",
    want: { payMin: 32, payMax: 32, payCurrency: "USD", payPeriod: "hour" },
  },
  {
    name: "USD code before k range",
    text: "Range: USD 140k - 170k depending on level.",
    want: { payMin: 140000, payMax: 170000, payCurrency: "USD", payPeriod: "year" },
  },
  {
    name: "maximum wording",
    text: "Maximum salary £58,000.",
    want: { payMin: null, payMax: 58000, payCurrency: "GBP" },
  },
  {
    name: "starting at",
    text: "Salaries starting at $85,000.",
    want: { payMin: 85000, payMax: null, payCurrency: "USD" },
  },
  {
    name: "series A amount then salary",
    text: "Our $20m Series A closed in May. Salary $130,000-$160,000.",
    want: { payMin: 130000, payMax: 160000, payCurrency: "USD", companyStage: "series-a" },
  },
  {
    name: "pcm",
    text: "Paid internship: £2,200 pcm.",
    want: { payMin: 2200, payMax: 2200, payCurrency: "GBP", payPeriod: "month" },
  },
  {
    name: "euros with k",
    text: "€65k–€80k + stock options",
    want: { payMin: 65000, payMax: 80000, payCurrency: "EUR", payPeriod: "year", equity: true },
  },
  {
    name: "valuation not pay",
    text: "Now valued at £40,000,000 after the round.",
    want: { payMin: null },
  },
  {
    name: "share option scheme",
    text: "Join our share option scheme from day one.",
    want: { equity: true },
  },
  {
    name: "equity research role is not equity comp",
    text: "Background in equity research is a plus.",
    want: { equity: null },
  },
  {
    name: "without equity",
    text: "The role is offered without equity.",
    want: { equity: false },
  },
  {
    name: "yrs plus",
    text: "3+ yrs in a customer-facing role.",
    want: { yearsExperience: 3 },
  },
  {
    name: "seven years words",
    text: "Seven years' professional experience in software.",
    want: { yearsExperience: 7 },
  },
  {
    name: "been in business",
    text: "We've been trading for 12 years.",
    want: { yearsExperience: null },
  },
  {
    name: "requirement after company age",
    text: "Established 20 years ago. Requires 4 years of experience in finance.",
    want: { yearsExperience: 4 },
  },
  {
    name: "three days on-site",
    text: "Three days on-site in Reading each week.",
    want: { officeDaysPerWeek: 3, workplace: "hybrid" },
  },
  {
    name: "2-3 days lower bound",
    text: "Expect 2-3 days per week in our Glasgow office.",
    want: { officeDaysPerWeek: 2, workplace: "hybrid" },
  },
  {
    name: "fully onsite",
    text: "This is a fully on-site role.",
    want: { workplace: "onsite", officeDaysPerWeek: null },
  },
  {
    name: "100% remote",
    text: "100% remote, async-friendly team.",
    want: { workplace: "remote", officeDaysPerWeek: null },
  },
  {
    name: "remote-friendly",
    text: "Remote-friendly; we have a hub in Leeds.",
    want: { workplace: "remote" },
  },
  {
    name: "in person",
    text: "This role is in person at our Oxford studio.",
    want: { workplace: "onsite" },
  },
  {
    name: "Monday to Friday in the office",
    text: "Monday to Friday in the office, 9 to 5.",
    want: { officeDaysPerWeek: 5, workplace: "onsite" },
  },
  {
    name: "seed backed",
    text: "Seed-backed and growing quickly.",
    want: { companyStage: "seed" },
  },
  {
    name: "Series C",
    text: "We're a Series C scale-up.",
    want: { companyStage: "series-c-plus" },
  },
  {
    name: "NASDAQ listed",
    text: "Ottermill is a NASDAQ-listed company.",
    want: { companyStage: "public" },
  },
  {
    name: "never raised",
    text: "We've never raised outside funding.",
    want: { companyStage: "bootstrapped" },
  },
  {
    name: "raising now means current stage unknown",
    text: "We're currently raising a Series A.",
    want: { companyStage: null },
  },
  {
    name: "30-strong team",
    text: "Join a 30-strong team in Belfast.",
    want: { headcount: 30 },
  },
  {
    name: "we are N employees",
    text: "We are 85 employees in three countries.",
    want: { headcount: 85 },
  },
  {
    name: "patients are not staff",
    text: "Our clinicians support 5,000 patients and 300 people a day.",
    want: { headcount: null },
  },
  {
    name: "team of about",
    text: "A small team of about 9 people.",
    want: { headcount: 9 },
  },
  {
    name: "funding count of employees with million users",
    text: "Used by 2 million people, we're a team of 60.",
    want: { headcount: 60 },
  },
];
