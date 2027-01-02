import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { resolve } from "node:path";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import * as published from "monetra-published";
import * as now from "../../src";
import {
  Approved,
  Cases,
  Difference,
  differences,
  readApproved,
  review,
  UNEXPLAINED,
  updateApproved,
} from "./compare";
import { financialCases } from "./financial-cases";
import { books, ledgerCases, log } from "./ledger-cases";
import { moneyCases } from "./money-cases";

// Makes the same calls on the version people have installed and on this one.
// Anything that is not the same has to be in approved.json, with a reason.
// See "Changing what the package does" in CONTRIBUTING.md.

/** The exports that the cases use. */
const used = new Set<string>();
function watched(lib: object): any {
  return new Proxy(lib, {
    get(target, name, receiver) {
      used.add(String(name));
      return Reflect.get(target, name, receiver);
    },
  });
}

function casesOf(lib: object): Cases {
  return { ...moneyCases(lib), ...financialCases(lib), ...ledgerCases(lib) };
}

/** Everything that can be imported, so that nothing disappears by accident. */
function exportsOf(lib: object): Cases {
  return {
    exports: () =>
      Object.entries(lib)
        .map(([name, value]) => `${name} ${typeof value}`)
        .sort(),
  };
}

function publishedVersion(): string {
  const entry = createRequire(__filename).resolve("monetra-published");
  return JSON.parse(readFileSync(resolve(entry, "../../package.json"), "utf8"))
    .version;
}

describe("compared with the published version", () => {
  const cases = casesOf(watched(now));
  let found: Record<string, Difference>;

  beforeAll(async () => {
    vi.useFakeTimers({
      now: new Date("2026-06-15T12:00:00Z"),
      toFake: ["Date"],
    });
    found = await differences(
      { ...casesOf(published), ...exportsOf(published) },
      { ...cases, ...exportsOf(now) },
    );
    if (process.env.UPDATE_APPROVED) {
      updateApproved(found, publishedVersion(), Object.keys(cases));
    }
  }, 60_000);

  afterAll(() => vi.useRealTimers());

  it("gives the same results, except for the approved differences", () => {
    const problems = review(found, readApproved(), Object.keys(cases));
    expect(
      problems,
      `${problems.length} unapproved:\n${problems.slice(0, 30).join("\n")}`,
    ).toEqual([]);
  });

  it("is compared with the version the differences were approved for", () => {
    expect(readApproved().baseline).toBe(publishedVersion());
  });

  it("calls every function and class that both versions have", () => {
    const shared = Object.keys(now).filter(
      (name) => typeof (now as any)[name] === "function" && name in published,
    );
    expect(shared.filter((name) => !used.has(name))).toEqual([]);
    expect(Object.keys(cases).length).toBeGreaterThan(5000);
  });
});

describe("ledgers that the published version stored", () => {
  const stored = (ledger: any) => JSON.parse(JSON.stringify(ledger.snapshot()));

  it("load with the same balances", () => {
    const old = log(published);
    const copy = now.Ledger.fromSnapshot(stored(old));
    expect(copy.verify()).toBe(true);
    expect(copy.getBalance().minor).toBe(old.getBalance().minor);
    expect(copy.getHistory().map(({ hash }) => hash)).toEqual(
      old.getHistory().map(({ hash }: any) => hash),
    );
  });

  it("load with the same accounts", () => {
    const old = books(published);
    const copy = now.DoubleEntryLedger.fromSnapshot(stored(old));
    const balances = (ledger: any) =>
      ledger
        .getAccounts()
        .map((account: any) => [account.id, account.getBalance().minor]);
    expect(copy.verify()).toBe(true);
    expect(balances(copy)).toEqual(balances(old));
  });
});

describe("the review of differences", () => {
  const change = { published: "1", now: "2" };
  const approved = (reason: string): Approved => ({
    baseline: "1.0.0",
    everywhere: [],
    differences: [{ reason, cases: { a: change } }],
  });
  const everywhere = (reason: string): Approved => ({
    baseline: "1.0.0",
    everywhere: [{ ...change, reason }],
    differences: [],
  });

  it("accepts a difference with a reason", () => {
    expect(review({ a: change }, approved("It was wrong"), ["a"])).toEqual([]);
    expect(
      review({ a: change, b: change }, everywhere("It was wrong"), ["a", "b"]),
    ).toEqual([]);
  });

  it("ignores an approved difference that did not run", () => {
    expect(review({}, approved("It was wrong"), ["b"])).toEqual([]);
  });

  it.each([
    ["is new", { a: change, b: change }, approved("It was wrong")],
    [
      "has another result",
      { a: { ...change, now: "3" } },
      approved("It was wrong"),
    ],
    ["is gone", {}, approved("It was wrong")],
    ["has no reason", { a: change }, approved(" ")],
    ["is not explained yet", { a: change }, approved(UNEXPLAINED)],
    [
      "differs from a general one",
      { a: change, b: { ...change, now: "3" } },
      everywhere("It was wrong"),
    ],
    ["is gone from a general one", {}, everywhere("It was wrong")],
    ["has a general one without a reason", { a: change }, everywhere("")],
  ])("refuses a difference that %s", (_, found, list) => {
    expect(review(found, list, ["a", "b"])).toHaveLength(1);
  });
});
