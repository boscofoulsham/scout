import { existsSync, mkdtempSync, readFileSync, readdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { isPrivateAddress } from "../../src/http/address.ts";
import { MAX_REDIRECTS, fakeHttp, liveHttp, recordingHttp } from "../../src/http/index.ts";

interface Call {
  url: string;
  method: string;
  headers: Record<string, string>;
}

/** A fetch stand-in: url -> response factory. Records every call with its headers. */
function fakeFetch(routes: Record<string, () => Response>) {
  const calls: Call[] = [];
  const impl = async (input: string | URL | Request, init?: RequestInit): Promise<Response> => {
    const url = String(input);
    calls.push({ url, method: init?.method ?? "GET", headers: { ...(init?.headers as Record<string, string>) } });
    const route = routes[url];
    return route ? route() : new Response("not found", { status: 404 });
  };
  return { calls, impl: impl as typeof fetch };
}

const redirect = (location: string, status = 302) => () => new Response(null, { status, headers: { location } });
const ok = (body = "ok") => () => new Response(body, { status: 200, headers: { "content-type": "text/plain" } });

/** Resolver for fictional hosts: anything not listed resolves to a documentation (public) address. */
function resolver(map: Record<string, string[]> = {}) {
  const asked: string[] = [];
  const resolve = async (host: string) => {
    asked.push(host);
    return map[host] ?? ["203.0.113.10"];
  };
  return { asked, resolve };
}

function client(routes: Record<string, () => Response>, extra: Parameters<typeof liveHttp>[0] = {}) {
  const f = fakeFetch(routes);
  const r = resolver();
  const http = liveHttp({ perHostIntervalMs: 0, fetchImpl: f.impl, resolve: r.resolve, ...extra });
  return { http, calls: f.calls, asked: r.asked };
}

describe("isPrivateAddress", () => {
  it.each([
    "127.0.0.1", "127.255.0.9", "10.1.2.3", "172.16.0.1", "172.31.255.254", "192.168.1.1", "169.254.169.254",
    "0.0.0.0", "100.64.0.1", "::1", "::", "fc00::1", "fd12:3456::1", "fe80::1", "febf::1", "fe80::1%eth0",
    "::ffff:127.0.0.1", "::ffff:7f00:1", "::ffff:a9fe:a9fe", "::ffff:10.0.0.1", "[::1]", "not-an-address", "1.2.3",
  ])("treats %s as private", (ip) => {
    expect(isPrivateAddress(ip)).toBe(true);
  });

  it.each([
    ["198.18.0.1", "benchmarking, low end"],
    ["198.19.255.254", "benchmarking, high end"],
    ["224.0.0.1", "multicast"],
    ["239.255.255.250", "multicast, SSDP"],
    ["240.0.0.1", "reserved"],
    ["255.255.255.255", "broadcast"],
    ["64:ff9b::7f00:1", "NAT64 of 127.0.0.1"],
    ["64:ff9b::169.254.169.254", "NAT64 of the metadata address, dotted"],
    ["64:ff9b::a00:1", "NAT64 of 10.0.0.1"],
    ["2002:7f00:1::", "6to4 of 127.0.0.1"],
    ["2002:a9fe:a9fe::1", "6to4 of 169.254.169.254"],
    ["2002:c0a8:101:5::9", "6to4 of 192.168.1.1"],
    ["2002:c612:1::", "6to4 of 198.18.0.1"],
  ])("treats %s as private (%s)", (ip) => {
    expect(isPrivateAddress(ip)).toBe(true);
  });

  it.each([
    "203.0.113.10", "198.51.100.7", "172.15.0.1", "172.32.0.1", "192.169.0.1", "100.128.0.1", "2001:db8::1", "::ffff:203.0.113.10", "fec0::1",
    "198.17.255.255", "198.20.0.1", "223.255.255.254",
    "64:ff9b::cb00:710a", "64:ff9b::203.0.113.10", "2002:cb00:710a::1",
  ])("treats %s as public", (ip) => {
    expect(isPrivateAddress(ip)).toBe(false);
  });
});

describe("liveHttp: private addresses", () => {
  it("refuses a GET to a host that resolves to a private address, before any request is sent", async () => {
    const f = fakeFetch({ "https://intranet.example/": ok() });
    const http = liveHttp({
      perHostIntervalMs: 0,
      fetchImpl: f.impl,
      resolve: async () => ["203.0.113.10", "10.0.0.7"],
    });
    await expect(http.request({ url: "https://intranet.example/" })).rejects.toThrow(/private or local address \(10\.0\.0\.7\)/);
    expect(f.calls).toHaveLength(0);
  });

  it("refuses literal loopback, metadata and IPv6 addresses without asking DNS", async () => {
    const { http, calls, asked } = client({});
    for (const url of ["http://127.0.0.1:8080/", "http://169.254.169.254/latest/meta-data/", "http://[::1]/", "http://[fd00::5]/", "http://0.0.0.0/"]) {
      await expect(http.request({ url })).rejects.toThrow(/private or local/);
    }
    expect(calls).toHaveLength(0);
    expect(asked).toEqual([]);
  });

  it("reaches private addresses when allowPrivate is set", async () => {
    const { http } = client({ "http://127.0.0.1:8080/": ok("local") }, { allowPrivate: true });
    expect((await http.request({ url: "http://127.0.0.1:8080/" })).body).toBe("local");
  });

  it("reports a host that does not resolve", async () => {
    const http = liveHttp({ perHostIntervalMs: 0, fetchImpl: fakeFetch({}).impl, resolve: async () => { throw new Error("ENOTFOUND"); } });
    await expect(http.request({ url: "https://gone.example/" })).rejects.toThrow(/could not resolve gone\.example: ENOTFOUND/);
  });

  it("refuses a redirect into the private network", async () => {
    const { http, calls } = client({ "https://careers.kestrelhealth.example/jobs": redirect("http://169.254.169.254/latest/meta-data/") });
    await expect(http.request({ url: "https://careers.kestrelhealth.example/jobs" })).rejects.toThrow(/169\.254\.169\.254/);
    expect(calls.map((c) => c.url)).toEqual(["https://careers.kestrelhealth.example/jobs"]);
  });

  it("refuses a redirect to a hostname that resolves privately", async () => {
    const f = fakeFetch({ "https://careers.kestrelhealth.example/": redirect("https://sneaky.example/") });
    const r = resolver({ "sneaky.example": ["fe80::1"] });
    const http = liveHttp({ perHostIntervalMs: 0, fetchImpl: f.impl, resolve: r.resolve });
    await expect(http.request({ url: "https://careers.kestrelhealth.example/" })).rejects.toThrow(/fe80::1/);
    expect(r.asked).toEqual(["careers.kestrelhealth.example", "sneaky.example"]);
  });
});

describe("liveHttp: redirects", () => {
  it("follows a relative redirect and reports the final URL", async () => {
    const { http, calls } = client({
      "https://kestrelhealth.example/careers": redirect("/careers/", 301),
      "https://kestrelhealth.example/careers/": ok("board"),
    });
    const res = await http.request({ url: "https://kestrelhealth.example/careers" });
    expect(res).toMatchObject({ status: 200, body: "board", url: "https://kestrelhealth.example/careers/" });
    expect(calls).toHaveLength(2);
  });

  it("keeps the caller's headers on the same origin and drops them all when the origin changes", async () => {
    const { http, calls } = client({
      "https://api.kestrelhealth.example/a": redirect("/b", 307),
      "https://api.kestrelhealth.example/b": redirect("https://elsewhere.example/c", 308),
      "https://elsewhere.example/c": redirect("https://api.kestrelhealth.example/d"),
      "https://api.kestrelhealth.example/d": ok(),
    });
    const secrets = { "x-api-key": "sk-demo", authorization: "Bearer demo", "x-custom": "demo" };
    await http.request({ url: "https://api.kestrelhealth.example/a", headers: secrets });
    const [first, second, third, fourth] = calls;
    expect(first?.headers).toMatchObject(secrets);
    expect(second?.headers).toMatchObject(secrets);
    for (const c of [third, fourth]) {
      expect(Object.keys(c?.headers ?? {}).sort()).toEqual(["accept", "user-agent"]);
    }
  });

  it("treats a switch from https to http as an origin change", async () => {
    const { http, calls } = client({
      "https://kestrelhealth.example/": redirect("http://kestrelhealth.example/"),
      "http://kestrelhealth.example/": ok(),
    });
    await http.request({ url: "https://kestrelhealth.example/", headers: { authorization: "Bearer demo" } });
    expect(calls[1]?.headers).not.toHaveProperty("authorization");
  });

  it(`follows at most ${MAX_REDIRECTS} redirects`, async () => {
    const chain = (n: number) =>
      Object.fromEntries(Array.from({ length: n }, (_, i) => [`https://loop.example/${i}`, redirect(`/${i + 1}`)]));
    const five = client({ ...chain(MAX_REDIRECTS), [`https://loop.example/${MAX_REDIRECTS}`]: ok("end") });
    expect((await five.http.request({ url: "https://loop.example/0" })).body).toBe("end");

    const six = client({ ...chain(MAX_REDIRECTS + 1), [`https://loop.example/${MAX_REDIRECTS + 1}`]: ok("end") });
    await expect(six.http.request({ url: "https://loop.example/0" })).rejects.toThrow(/too many redirects/);
    expect(six.calls).toHaveLength(MAX_REDIRECTS + 1);
  });

  it("refuses a redirect to a scheme other than http or https", async () => {
    const { http, calls } = client({ "https://kestrelhealth.example/": redirect("file:///etc/passwd") });
    await expect(http.request({ url: "https://kestrelhealth.example/" })).rejects.toThrow(/only http and https/);
    expect(calls).toHaveLength(1);
  });

  it("never follows a redirect for a POST: the 3xx comes back as it is", async () => {
    const { http, calls } = client({ "https://hooks.kestrelhealth.example/in": redirect("https://elsewhere.example/") });
    const res = await http.request({ url: "https://hooks.kestrelhealth.example/in", method: "POST", body: "{}" });
    expect(res.status).toBe(302);
    expect(res.headers["location"]).toBe("https://elsewhere.example/");
    expect(calls).toHaveLength(1);
  });

  it("returns a 3xx without a Location header as it is", async () => {
    const { http } = client({ "https://kestrelhealth.example/": () => new Response(null, { status: 304 }) });
    expect((await http.request({ url: "https://kestrelhealth.example/" })).status).toBe(304);
  });
});

describe("liveHttp: body size", () => {
  it("refuses a body whose declared length is over the limit without reading it", async () => {
    let pulls = 0;
    const body = new ReadableStream<Uint8Array>({
      pull(c) {
        pulls++;
        c.enqueue(new Uint8Array(1000));
      },
    });
    const { http } = client({ "https://big.example/": () => new Response(body, { headers: { "content-length": "999999999" } }) }, { maxBytes: 10_000 });
    await expect(http.request({ url: "https://big.example/" })).rejects.toThrow(/999999999 bytes, over the 10000 byte limit/);
    expect(pulls).toBeLessThanOrEqual(1);
  });

  it("stops reading an undeclared body as soon as it passes the limit, and cancels the stream", async () => {
    let pulls = 0;
    let cancelled = false;
    const endless = new ReadableStream<Uint8Array>({
      pull(c) {
        pulls++;
        c.enqueue(new Uint8Array(1000));
      },
      cancel() {
        cancelled = true;
      },
    });
    const { http } = client({ "https://big.example/": () => new Response(endless) }, { maxBytes: 10_000 });
    await expect(http.request({ url: "https://big.example/" })).rejects.toThrow(/more than 10000 bytes/);
    expect(cancelled).toBe(true);
    expect(pulls).toBeLessThan(20);
  });

  it("accepts a body exactly at the limit", async () => {
    const { http } = client({ "https://kestrelhealth.example/": ok("x".repeat(10_000)) }, { maxBytes: 10_000 });
    expect((await http.request({ url: "https://kestrelhealth.example/" })).body).toHaveLength(10_000);
  });

  it("decodes UTF-8 split across chunks", async () => {
    const bytes = new TextEncoder().encode("£100 per day");
    const split = new ReadableStream<Uint8Array>({
      start(c) {
        c.enqueue(bytes.slice(0, 1));
        c.enqueue(bytes.slice(1));
        c.close();
      },
    });
    const { http } = client({ "https://kestrelhealth.example/": () => new Response(split) });
    expect((await http.request({ url: "https://kestrelhealth.example/" })).body).toBe("£100 per day");
  });
});

describe("recordingHttp", () => {
  it("records GET responses without request headers", async () => {
    const dir = mkdtempSync(join(tmpdir(), "scout-rec-"));
    const inner = fakeHttp({ "https://jobs.ashbyhq.com/kestrel-demo": { body: "board", headers: { "content-type": "text/html", "set-cookie": "a=b" } } });
    const rec = recordingHttp(inner, dir, () => new Date("2026-12-09T00:00:00Z"));
    await rec.request({ url: "https://jobs.ashbyhq.com/kestrel-demo", headers: { authorization: "Bearer demo" } });
    const files = readdirSync(dir);
    expect(files).toHaveLength(1);
    const text = readFileSync(join(dir, files[0] ?? ""), "utf8");
    expect(text).toContain("board");
    expect(text).not.toContain("Bearer demo");
    expect(text).not.toContain("set-cookie");
  });

  it("refuses POST and HEAD requests, so webhook URLs and model prompts never reach a fixture", async () => {
    const dir = join(mkdtempSync(join(tmpdir(), "scout-rec-")), "fixtures");
    const inner = fakeHttp({});
    const rec = recordingHttp(inner, dir);
    const hook = "https://hooks.slack.example/services/T0000/B0000/SECRETSECRET";
    await expect(rec.request({ url: hook, method: "POST", body: "{}" })).rejects.toThrow(/refusing to record a POST request to https:\/\/hooks\.slack\.example:/);
    await expect(rec.request({ url: "https://kestrelhealth.example/", method: "HEAD" })).rejects.toThrow(/HEAD/);
    expect(inner.calls).toHaveLength(0);
    expect(existsSync(dir)).toBe(false);
  });
});
