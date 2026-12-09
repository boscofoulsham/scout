# Adding a source

A source turns something outside scout (a job board, a feed, a file) into `RawItem`s. Everything after that point, dedupe, extraction, scoring and drafting, is shared. So a new source is a small, pure piece of code plus tests.

There is a working example in `templates/source-adapter/`. It adapts a made-up vendor, "Plankboard", whose board is `GET https://plankboard.example/api/boards/{board}/roles`. Its tests run in `npm run check` (through `tests/templates/template.test.ts`), so it cannot go stale.

| File | What it is |
|---|---|
| `templates/source-adapter/plankboard.ts` | `parsePlankboard`, `renderPlankboard`, `fetchPlankboard` |
| `templates/source-adapter/plankboard.test.ts` | parsing, hostile input, render round trip, fetch that never throws |
| `templates/source-adapter/fixtures/plankboard.json` | a response with two good postings and two bad ones |

## The shape every adapter has

Copy the real ones in `src/sources/ats/` (`ashby.ts` is a short one to start from) and you get the same three pieces:

1. **parse**: `(body: string, meta: BoardMeta) => ParsedBoard`, where `ParsedBoard` is `{ items: RawItem[], listed: number }`. Pure. No network, no clock (the fetch time comes in as `meta.fetchedAt`). It throws only when the whole body is unreadable: not JSON, or the wrong top-level shape. A bad single posting is skipped, not fatal. `listed` is how many postings the response held before the cap and before bad ones were skipped; `fetchAtsBoard` uses it to mark a board that was cut short as partial.
2. **render**: `(items: RawItem[]) => string`. The inverse of parse. `scripts/make-demo-fixtures.ts` uses it to build replay fixtures, and the round-trip test uses it to prove parse reads what render writes.
3. **fetch**: never throws. A missing board, a 5xx, a timeout or a body that will not parse comes back as `{ items: [], signals: [], warnings: ["<source id>: <what happened>"] }`. One broken board must never stop a run. For ATS boards `fetchAtsBoard` in `src/sources/ats/index.ts` already does this, so you do not write a fetch function; you register your parser (below).

Rules for the parse function:

- Treat every field as hostile. `line()` reduces a value to one plain line, `html()` strips tags, scripts and comments, `str()` returns a trimmed string or `undefined`. Do not use `as` casts on response data; use `isRecord` and friends from `src/sources/ats/shared.ts`.
- Cap what you read with `capPostings(list)` from `shared.ts`: it returns the first `MAX_POSTINGS` (5,000) entries and how many the list held. Pass the count back as `listed`. A board cut short is then marked partial, and a partial board never closes leads, so a posting you did not read is not treated as gone. The HTTP client already caps a response at 5 MB.
- Only accept `http(s)` links for a lead's URL.
- Put vendor-specific fields (department, remote flag, pay text) in `extra`, not in new `RawItem` fields. Criteria can read them as `extra.<key>`.
- Return the posting id as `externalId` when the vendor has one. It is what makes the same posting dedupe cleanly across runs.

## Steps for a new ATS board

1. Copy `templates/source-adapter/plankboard.ts` to `src/sources/ats/<vendor>.ts`. Change the two imports to `../../types.ts` and `./shared.ts`. Delete `fetchPlankboard` and `plankboardUrl`: `fetchAtsBoard` replaces them.
2. Rewrite `parse` and `render` for the vendor's real response. Use a real response from the vendor's public documentation or one you recorded, not a guess.
3. Register it. Adding the vendor name to the `AtsType` union in `src/types.ts` makes `tsc` list the rest, but for the record:
   - `src/types.ts`: add to `AtsType`.
   - `src/config/schema.ts`: add to `AtsTypeSchema`, so `type: <vendor>` is valid in pipeline YAML.
   - `src/sources/ats/endpoints.ts`: add an `ATS_ENDPOINTS` entry with `listUrl`, `boardPageUrl`, the URL `patterns` that capture the board id (discovery uses them to find the board from a careers page), and the `format`. If the vendor returns one page at a time, add `paging` (the page size and a function that gives the URL for a later `offset`, as Teamtailor does): `fetchAtsBoard` then follows the pages, up to 20.
   - `src/sources/ats/index.ts`: add the parser to `PARSERS`.
   - `src/sources/ats/render.ts`: add the renderer to the `switch`.
   - `src/sources/index.ts`: add the `case` for the new type in `buildSource`.
   - `src/watchlist/shape.ts`: add the check that a response looks like this vendor's board. Discovery uses it to reject guessed slugs that return an error page with a 200.
   - `src/sources/careers-page.ts`: add the vendor's host to `ATS_HOSTS`.
   - `src/commands/templates/jobs.yml`: the starter pipeline lists the supported vendors in a comment. Add the new one there.
4. Tests. Move `plankboard.test.ts` to `tests/ats/`, point its imports at `../../src/sources/ats/<vendor>.ts` and its fixture at `tests/fixtures/ats/` (or add cases to `tests/ats/parse.test.ts`, `render.test.ts` and `fetch.test.ts`; the last two loop over every vendor in `BOARD_ATS`, and `fetch.test.ts` fails if a vendor has no case). The fixture goes in `tests/fixtures/ats/` either way. `tests/watchlist/helpers.ts` also needs a sample body for the new vendor.
5. Add a row to `docs/sources.md` with the endpoint and what the vendor's own documentation says about public and automated use. If you cannot find that, say "not stated". Do not guess.
6. Run `npm run check`.

## A source that is not a job board

Feeds, files and APIs that return companies, news or investors follow the same pattern but are not ATS boards.

1. Keep `fetchPlankboard`-style code: a function that takes the context and returns a `SourceResult`, wraps every failure in a warning, and uses `ctx.http` for all network access.
2. Add a source type to the `SourceConfigSchema` union in `src/config/schema.ts` (strict, with only the keys you need).
3. Add a `case` to `buildSource` in `src/sources/index.ts` that calls your function.
4. Test it with `fakeHttp` from `src/http/index.ts` or `replayHttp` with a recorded fixture. Tests must not use the network or sleep.

## Fictional data

Fixtures use made-up companies. Domains end in `.example`, board slugs end in `-demo`, people are like `Alex Example`. Real vendor hostnames are fine where they are part of an endpoint URL. See [CONTRIBUTING.md](../CONTRIBUTING.md).
