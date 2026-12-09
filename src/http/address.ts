// Which addresses a fetch may reach. Fetched pages choose where redirects go, so without this check a
// careers page could point scout at a cloud metadata service or a router on the local network.
import { lookup } from "node:dns/promises";
import { isIP } from "node:net";

/** Every address a hostname resolves to. Injected in tests so they never touch DNS. */
export type Resolver = (hostname: string) => Promise<string[]>;

export const systemResolver: Resolver = async (hostname) =>
  (await lookup(hostname, { all: true, verbatim: true })).map((a) => a.address);

function ipv4Octets(ip: string): number[] | null {
  const parts = ip.split(".");
  if (parts.length !== 4) return null;
  const octets = parts.map((p) => (/^\d{1,3}$/.test(p) ? Number(p) : NaN));
  return octets.every((o) => o >= 0 && o <= 255) ? octets : null;
}

function privateIpv4([a, b]: number[]): boolean {
  if (a === undefined || b === undefined) return true;
  return (
    a === 0 || // 0.0.0.0/8, "this network"
    a === 10 ||
    a === 127 ||
    (a === 100 && b >= 64 && b <= 127) || // 100.64.0.0/10, carrier NAT; some clouds serve metadata here
    (a === 169 && b === 254) ||
    (a === 172 && b >= 16 && b <= 31) ||
    (a === 192 && b === 168) ||
    (a === 198 && (b === 18 || b === 19)) || // 198.18.0.0/15, benchmarking; lab networks use it
    a >= 224 // 224.0.0.0/4 multicast, 240.0.0.0/4 reserved, and 255.255.255.255 broadcast within it
  );
}

/** Eight 16-bit groups, or null when the text is not an IPv6 address. Handles "::" and a dotted IPv4 tail. */
function ipv6Groups(ip: string): number[] | null {
  let text = ip.split("%")[0] ?? "";
  if (!text.includes(":")) return null;
  if (text.includes(".")) {
    // "::ffff:127.0.0.1": rewrite the dotted tail as two hex groups.
    const cut = text.lastIndexOf(":") + 1;
    const v4 = ipv4Octets(text.slice(cut));
    if (!v4) return null;
    const [a = 0, b = 0, c = 0, d = 0] = v4;
    text = `${text.slice(0, cut)}${((a << 8) | b).toString(16)}:${((c << 8) | d).toString(16)}`;
  }
  const halves = text.split("::");
  if (halves.length > 2) return null;
  const parse = (s: string) => (s ? s.split(":") : []).map((g) => (/^[0-9a-f]{1,4}$/i.test(g) ? parseInt(g, 16) : NaN));
  const head = parse(halves[0] ?? "");
  const rest = halves.length === 2 ? parse(halves[1] ?? "") : [];
  const fill = halves.length === 2 ? 8 - head.length - rest.length : 0;
  if (fill < 0) return null;
  const groups = [...head, ...Array<number>(fill).fill(0), ...rest];
  return groups.length === 8 && groups.every((g) => Number.isInteger(g)) ? groups : null;
}

/** The IPv4 address held in two 16-bit groups. */
function v4From(hi: number, lo: number): number[] {
  return [hi >> 8, hi & 0xff, lo >> 8, lo & 0xff];
}

function privateIpv6(g: number[]): boolean {
  const [g0 = 0, g1 = 0, g2 = 0, , g4 = 0, g5 = 0, g6 = 0, g7 = 0] = g;
  const zeroUpTo = (n: number) => g.slice(0, n).every((x) => x === 0);
  if (zeroUpTo(8) || (zeroUpTo(7) && g7 === 1)) return true; // :: and ::1
  if ((g0 & 0xfe00) === 0xfc00 || (g0 & 0xffc0) === 0xfe80) return true; // fc00::/7 unique local, fe80::/10 link-local
  // IPv4-mapped (::ffff:a.b.c.d) and the old IPv4-compatible form (::a.b.c.d) reach the IPv4 address inside.
  if (zeroUpTo(4) && g4 === 0 && (g5 === 0xffff || g5 === 0)) return privateIpv4(v4From(g6, g7));
  // NAT64 (64:ff9b::/96) and 6to4 (2002::/16) are translated or tunnelled to the IPv4 address they
  // carry, so a gateway on the path would deliver them to that address.
  if (g0 === 0x64 && g1 === 0xff9b && g.slice(2, 6).every((x) => x === 0)) return privateIpv4(v4From(g6, g7));
  if (g0 === 0x2002) return privateIpv4(v4From(g1, g2));
  return false;
}

/**
 * True for loopback, private, link-local, unique-local, carrier-NAT, benchmarking, multicast, reserved,
 * broadcast and unspecified addresses, including IPv4 ones wrapped in IPv6 (mapped, NAT64, 6to4).
 * Text that is not an IP address counts as private: refusing is the safe answer.
 */
export function isPrivateAddress(ip: string): boolean {
  const bare = ip.replace(/^\[|\]$/g, "");
  const v4 = ipv4Octets(bare);
  if (v4) return privateIpv4(v4);
  const v6 = ipv6Groups(bare);
  return v6 ? privateIpv6(v6) : true;
}

/** Throws when the URL's host is, or resolves to, an address scout must not reach. */
export async function assertPublicHost(url: URL, resolve: Resolver): Promise<void> {
  const host = url.hostname.replace(/^\[|\]$/g, "");
  let addresses: string[];
  if (isIP(host)) addresses = [host];
  else {
    try {
      addresses = await resolve(host);
    } catch (err) {
      throw new Error(`could not resolve ${host}: ${(err as Error).message}`, { cause: err });
    }
  }
  if (addresses.length === 0) throw new Error(`could not resolve ${host}: no addresses`);
  const blocked = addresses.find(isPrivateAddress);
  if (blocked !== undefined) {
    throw new Error(`refusing to fetch ${url.href}: ${host} is a private or local address (${blocked})`);
  }
}
