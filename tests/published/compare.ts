import { readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";

/** What one version of the package does. Both versions get the same calls. */
export type Cases = Record<string, () => unknown>;

export interface Difference {
  published: string;
  now: string;
}

/** Differences that are meant to be there, with the reason for each group. */
export interface Approved {
  /** The published version they were approved against. */
  baseline: string;
  /** Approved for every call, such as another class for the same errors. */
  everywhere: (Difference & { reason: string })[];
  differences: { reason: string; cases: Record<string, Difference> }[];
}

/** Given to new differences by `pnpm run compare:update`. Never approved. */
export const UNEXPLAINED = "EXPLAIN THIS DIFFERENCE, OR FIX IT";

const FILE = resolve(__dirname, "approved.json");

/** A small repeatable generator, so both versions see the same numbers. */
export function numbers(seed: number) {
  const next = () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  return (min: number, max: number) =>
    min + Math.floor(next() * (max - min + 1));
}

function text(value: string): string {
  return (
    value
      // Ids are random, and the hashes cover them
      .replace(/[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}/g, "<id>")
      .replace(/\b[0-9a-f]{64}\b/g, "<hash>")
      // Characters that nobody can see in a review
      .replace(
        /[\p{Cf}\u00a0\u202f]/gu,
        (char) => `[U+${char.codePointAt(0)!.toString(16).padStart(4, "0")}]`,
      )
  );
}

/** Writes a result as text, without anything that differs on every run. */
function describeValue(value: any): string {
  if (typeof value === "string") return JSON.stringify(text(value));
  if (typeof value === "bigint") return `${value}n`;
  if (typeof value === "function") return "function";
  if (typeof value !== "object" || value === null) return String(value);
  if (value instanceof Date) return value.toISOString();
  if (Array.isArray(value)) return `[${value.map(describeValue).join(", ")}]`;
  if (typeof value.minor === "bigint") {
    return `${value.minor} ${value.currency.code}/${value.currency.decimals}`;
  }
  return `{${Object.keys(value)
    .sort()
    .map((key) => `${key}: ${describeValue(value[key])}`)
    .join(", ")}}`;
}

/**
 * The name of a case in approved.json.
 *
 * Some names contain text that `Intl` wrote, which differs between versions of
 * Node.js. So an approved case that did not run says nothing.
 */
const nameOf = text;

/** The result of a call as text, or the name of the error it throws. */
async function outcome(run: () => unknown): Promise<string> {
  try {
    return describeValue(await run());
  } catch (error) {
    return `throws ${(error as Error).name}`;
  }
}

/** Runs the same calls on both versions and returns what is not the same. */
export async function differences(
  published: Cases,
  now: Cases,
): Promise<Record<string, Difference>> {
  const found: Record<string, Difference> = {};
  for (const name of Object.keys(now)) {
    const before = await outcome(published[name]);
    const after = await outcome(now[name]);
    if (before !== after) {
      found[nameOf(name)] = { published: before, now: after };
    }
  }
  return found;
}

export function readApproved(): Approved {
  return JSON.parse(readFileSync(FILE, "utf8"));
}

const same = (a: Difference | undefined, b: Difference) =>
  a?.published === b.published && a.now === b.now;

/** Differences that are not approved, and approved ones that are gone. */
export function review(
  found: Record<string, Difference>,
  approved: Approved,
  cases: string[],
): string[] {
  const ran = new Set(cases.map(nameOf));
  const problems: string[] = [];
  const left = { ...found };
  for (const rule of approved.everywhere) {
    const names = Object.keys(left).filter((name) => same(left[name], rule));
    const change = `${rule.published} -> ${rule.now}`;
    if (!rule.reason.trim())
      problems.push(`approved without a reason: ${change}`);
    if (!names.length)
      problems.push(`approved, but no longer different: ${change}`);
    names.forEach((name) => delete left[name]);
  }
  const known = new Map<string, Difference>();
  for (const { reason, cases } of approved.differences) {
    for (const [name, difference] of Object.entries(cases)) {
      if (known.has(name)) problems.push(`approved twice: ${name}`);
      known.set(name, difference);
      if (!reason.trim() || reason === UNEXPLAINED) {
        problems.push(`approved without a reason: ${name}`);
      }
    }
  }
  for (const [name, { published, now }] of Object.entries(left)) {
    const expected = known.get(name);
    if (!expected) {
      problems.push(
        `${name}\n    published: ${published}\n    now:       ${now}`,
      );
    } else if (!same(expected, { published, now })) {
      problems.push(
        `${name}\n    approved: ${expected.published} -> ${expected.now}\n    now:      ${published} -> ${now}`,
      );
    }
  }
  for (const name of known.keys()) {
    if (ran.has(name) && !left[name])
      problems.push(`approved, but no longer different: ${name}`);
  }
  return problems;
}

/** Keeps the reasons, and leaves new differences for someone to explain. */
export function updateApproved(
  found: Record<string, Difference>,
  baseline: string,
  cases: string[],
): void {
  const ran = new Set(cases.map(nameOf));
  const approved = readApproved();
  const left = { ...found };
  const everywhere = approved.everywhere.filter((rule) => {
    const names = Object.keys(left).filter((name) => same(left[name], rule));
    names.forEach((name) => delete left[name]);
    return names.length > 0;
  });
  const groups = approved.differences.map(({ reason, cases }) => {
    const kept: Record<string, Difference> = {};
    for (const [name, difference] of Object.entries(cases)) {
      if (ran.has(name) && !same(left[name], difference)) continue;
      kept[name] = difference;
      delete left[name];
    }
    return { reason, cases: kept };
  });
  if (Object.keys(left).length) {
    groups.push({ reason: UNEXPLAINED, cases: left });
  }
  const result: Approved = {
    baseline,
    everywhere,
    differences: groups.filter(({ cases }) => Object.keys(cases).length),
  };
  writeFileSync(FILE, `${JSON.stringify(result, null, 2)}\n`);
}
