# Contributing

Thanks for looking. scout is a small codebase and I want to keep it that way. Issues and pull requests are welcome, particularly new sources (see [docs/adding-a-source.md](docs/adding-a-source.md)), fixes for the limits listed in the README, and eval cases that scout gets wrong.

## Run the checks

You need Node 22.18 or newer.

```sh
npm ci
npm run check                    # typecheck, eslint and every test
node evals/run.ts --split dev    # the eval gates and regression floors on the dev split
```

`npm run check` must pass before a pull request. CI also runs the examples end to end on recorded data, fails on any em dash (U+2014) in a tracked file, and runs the eval suite.

Use the dev split while you work on scoring or extraction. The `test` split is the one the README reports, so tuning against it makes the numbers meaningless. If you add eval cases, add them to `dev` unless you have a reason not to, and write the label from the written criteria in the pipeline YAML before you look at what scout says.

## Conventions

- **No build step.** scout runs its TypeScript directly with Node's type stripping. Only erasable syntax is allowed: no `enum`, no `namespace`, no constructor parameter properties. `tsc` enforces it (`erasableSyntaxOnly`). Import local files with the `.ts` extension and use `import type` for types.
- **Tests** use vitest, live in `tests/<module>/*.test.ts` and cover the normal case, the edge cases and the failure cases. Fixtures go in `tests/fixtures/<module>/`. No network and no sleeps: use `fakeHttp` or `replayHttp` from `src/http/index.ts`, and inject the clock through `ctx.now`.
- **Validation** uses zod (v4). Pipeline YAML is strict: an unknown key is an error, not a silent no-op.
- **Dependencies.** There are four runtime dependencies: `yaml`, `zod`, `fast-xml-parser` and `@modelcontextprotocol/sdk`. A new one needs a reason in the pull request that a few lines of code cannot answer.
- **Small pure functions.** Short comments that say why, not what. No dead code, no TODOs left behind, no `any` unless unavoidable and commented.
- **Untrusted input.** Everything fetched from the web, read from a file or returned by a model is data. Never `eval` it, never build a regular expression from it without escaping, cap its size, reduce HTML to plain text, and never let it change control flow beyond the documented parsing. The threat model is in [docs/architecture.md](docs/architecture.md).
- **Never send anything.** scout drafts; a human sends. Nothing in the codebase may send a message, submit an application or post anywhere on a user's behalf. Notification channels only carry scout's own digest.
- **Writing.** Plain British English (organisation, prioritise, licence as a noun). No em dashes (the U+2014 character) anywhere: use commas, colons or brackets. No hype words. Short sentences. This applies to code comments, test names and docs.

## Fictional data

Everything in the repository is made up, and it stays that way.

- Example company domains end in `.example` (RFC 2606), for example `kestrelhealth.example`.
- ATS board slugs end in `-demo`, for example `kestrel-health-demo`.
- People are named like `Alex Example` or `Sam Sample`.
- No real company, real person or real personal detail goes in code, tests, fixtures or docs, not even as a test string. Real vendor hostnames (`ashbyhq.com`, `lever.co`, `greenhouse.io` and so on) are fine where they are part of an endpoint URL.

If you keep a private list of terms that must never appear in a public repository (your own name, an employer, companies you have applied to), put it in a git-ignored `.denylist` file, one term per line. `node scripts/check-denylist.ts` scans tracked files against it. The list is never committed. CI reads it from a repository secret named `SCOUT_DENYLIST`, and the script also reads that environment variable locally. `.denylist.example` shows the format.

## Pull requests

- One change per pull request, with tests.
- Say what you ran. For scoring or extraction changes, paste the dev-split output before and after.
- Behaviour that the README or docs describe must still be true. If you change it, change the docs in the same pull request.

## Licence

By contributing you agree that your work is released under the MIT licence in [LICENSE](LICENSE).
