import type { MiddlewareHandler } from "hono";
import type { AppEnv } from "../env";
import { officeOnlyPage } from "../lib/accessPages";
import { reportError, scrubPath } from "../lib/observability";

export interface Addr {
  v: 4 | 6;
  value: bigint;
}

export interface Rule {
  v: 4 | 6;
  base: bigint;
  bits: number;
}

export interface Allowlist {
  rules: Rule[];
  invalid: string[];
}

const V4_MAPPED = 0xffffn;

function parseV4(raw: string): bigint | null {
  const parts = raw.split(".");
  if (parts.length !== 4) return null;
  let value = 0n;
  for (const part of parts) {
    if (!/^(0|[1-9]\d{0,2})$/.test(part)) return null;
    const n = Number(part);
    if (n > 255) return null;
    value = (value << 8n) | BigInt(n);
  }
  return value;
}

function parseGroups(raw: string, allowV4Tail: boolean): bigint[] | null {
  if (raw === "") return [];
  const groups: bigint[] = [];
  const parts = raw.split(":");
  for (let i = 0; i < parts.length; i++) {
    const part = parts[i]!;
    if (part.includes(".")) {
      if (!allowV4Tail || i !== parts.length - 1) return null;
      const v4 = parseV4(part);
      if (v4 === null) return null;
      groups.push(v4 >> 16n, v4 & 0xffffn);
    } else {
      if (!/^[0-9a-fA-F]{1,4}$/.test(part)) return null;
      groups.push(BigInt(`0x${part}`));
    }
  }
  return groups;
}

function parseV6(raw: string): bigint | null {
  const halves = raw.split("::");
  if (halves.length > 2) return null;
  const head = parseGroups(halves[0]!, halves.length === 1);
  const tail = halves.length === 2 ? parseGroups(halves[1]!, true) : [];
  if (!head || !tail) return null;
  let groups: bigint[];
  if (halves.length === 2) {
    const missing = 8 - head.length - tail.length;
    if (missing < 1) return null;
    groups = [...head, ...Array<bigint>(missing).fill(0n), ...tail];
  } else {
    if (head.length !== 8) return null;
    groups = head;
  }
  return groups.reduce((acc, g) => (acc << 16n) | g, 0n);
}

export function parseIp(raw: string | null | undefined): Addr | null {
  const s = (raw ?? "").trim();
  if (!s) return null;
  if (!s.includes(":")) {
    const v4 = parseV4(s);
    return v4 === null ? null : { v: 4, value: v4 };
  }
  const v6 = parseV6(s);
  if (v6 === null) return null;
  if (v6 >> 32n === V4_MAPPED) return { v: 4, value: v6 & 0xffffffffn };
  return { v: 6, value: v6 };
}

function parseRule(entry: string): Rule | null {
  const slash = entry.indexOf("/");
  const addrPart = slash < 0 ? entry : entry.slice(0, slash);
  const addr = parseIp(addrPart);
  if (!addr) return null;
  const size = addr.v === 4 ? 32 : 128;
  let bits = size;
  if (slash >= 0) {
    const prefix = entry.slice(slash + 1);
    if (!/^\d{1,3}$/.test(prefix)) return null;
    bits = Number(prefix);
    if (addr.v === 4 && addrPart.includes(":")) bits -= 96;
    if (bits < 0 || bits > size) return null;
  }
  const shift = BigInt(size - bits);
  return { v: addr.v, base: (addr.value >> shift) << shift, bits };
}

export function parseAllowlist(raw: string): Allowlist {
  const rules: Rule[] = [];
  const invalid: string[] = [];
  for (const entry of raw.split(/[\s,]+/).filter(Boolean)) {
    const rule = parseRule(entry);
    if (rule) rules.push(rule);
    else invalid.push(entry);
  }
  return { rules, invalid };
}

export function ipAllowed(ip: string | null | undefined, rules: Rule[]): boolean {
  const addr = parseIp(ip);
  if (!addr) return false;
  return rules.some((rule) => {
    if (rule.v !== addr.v) return false;
    const shift = BigInt((rule.v === 4 ? 32 : 128) - rule.bits);
    return addr.value >> shift === rule.base >> shift;
  });
}

const parsed = new Map<string, Allowlist>();

function allowlistOf(raw: string): Allowlist {
  let list = parsed.get(raw);
  if (!list) {
    list = parseAllowlist(raw);
    parsed.clear();
    parsed.set(raw, list);
    if (list.invalid.length) {
      reportError("INTRANET_ALLOWED_IPS has entries that are not an IP address or CIDR range", new Error(list.invalid.join(", ")), {
        component: "intranet.network",
      });
    }
  }
  return list;
}

export const OFFICE_ONLY_DETAIL = "This service is only available from the office network.";

export const networkGate: MiddlewareHandler<AppEnv> = async (c, next) => {
  const settings = c.var.settings;
  const raw = settings.intranetAllowedIps.trim();
  if (!settings.intranetMode || !raw) return next();
  const ip = c.req.raw.headers.get("cf-connecting-ip")?.trim() || null;
  if (ipAllowed(ip, allowlistOf(raw).rules)) return next();
  const path = new URL(c.req.url).pathname;
  console.warn("intranet network gate refused a request", { ip, method: c.req.method, path: scrubPath(path) });
  const isApi = path === "/api" || path.startsWith("/api/") || path === "/health";
  const res = isApi ? c.json({ detail: OFFICE_ONLY_DETAIL, client_ip: ip }, 403) : officeOnlyPage(ip);
  res.headers.set("cache-control", "no-store");
  return res;
};
