import { afterEach, beforeEach, describe, it, expect, vi } from "vitest";
import { createHash } from "node:crypto";
import * as fc from "fast-check";
import {
  DoubleEntryLedger,
  Ledger,
  Money,
  openSealedDoubleEntryLedger,
  openSealedLedger,
  sealLedger,
} from "../../src";
import { canonicalJournalEntry } from "../../src/ledger/verification";
import { randomId, sha256, sha256Sync } from "../../src/platform/crypto";
import { sha256Hex } from "../../src/platform/sha256";
import legacy from "../fixtures/snapshots-v2.3.0.json";
import legacyDates from "../fixtures/snapshots-v2.3.0-dates.json";

const usd = (minor: bigint | number) => Money.fromMinor(minor, "USD");
const throughJson = <T>(value: T): T => JSON.parse(JSON.stringify(value));

describe("Ledger", () => {
  it("keeps the chain intact when entries are recorded at the same time", async () => {
    const ledger = new Ledger("USD");
    const recorded = [1, 2, 3, 4].map((n) =>
      ledger.recordAsync(usd(n), { type: "credit" }),
    );
    ledger.record(usd(5), { type: "credit" });
    const entries = await Promise.all(recorded);

    expect(entries.map((e) => e.money.minor)).toEqual([1n, 2n, 3n, 4n]);
    expect(ledger.getHistory()).toHaveLength(5);
    expect(ledger.getBalance().minor).toBe(15n);
    expect(ledger.verify()).toBe(true);
    expect(await ledger.verifyAsync()).toBe(true);
  });

  it("carries on after a rejected recordAsync call", async () => {
    const ledger = new Ledger("USD");
    await expect(
      ledger.recordAsync(Money.fromMinor(1, "EUR"), { type: "credit" }),
    ).rejects.toThrow(/Currency mismatch/);
    await ledger.recordAsync(usd(1), { type: "credit" });
    expect(ledger.verify()).toBe(true);
  });

  it("does not change when the caller edits the metadata afterwards", () => {
    const ledger = new Ledger("USD");
    const metadata = {
      type: "credit",
      tags: ["a"],
      timestamp: new Date(0),
      nested: { list: [1] },
    };
    ledger.record(usd(1), metadata);
    metadata.tags.push("b");
    metadata.timestamp.setFullYear(1999);
    metadata.nested.list.push(2);
    expect(ledger.verify()).toBe(true);
    expect(ledger.getHistory()[0].metadata.tags).toEqual(["a"]);
  });

  it("does not match untagged entries when filtering by tag", () => {
    const ledger = new Ledger("USD");
    ledger.record(usd(1), { type: "credit" });
    ledger.record(usd(2), { type: "credit", tags: ["x"] });
    expect(ledger.query({ tags: ["x"] }).map((e) => e.money.minor)).toEqual([2n]);
    expect(ledger.query({ tags: [] })).toHaveLength(2);
  });

  it("restores a snapshot that was stored as JSON", async () => {
    const ledger = new Ledger("USD");
    ledger.record(usd(500), {
      type: "credit",
      due: new Date(0),
      fee: usd(3),
      skipped: undefined,
      items: [{ b: 1, a: undefined }, null],
    });
    ledger.record(usd(-200), { type: "debit" });
    const stored = throughJson(ledger.snapshot());

    for (const restored of [
      Ledger.fromSnapshot(stored),
      await Ledger.fromSnapshotAsync(stored),
    ]) {
      expect(restored.getBalance().minor).toBe(300n);
      expect(restored.getHistory()[0].createdAt).toBeInstanceOf(Date);
      expect(restored.getHistory()[0].metadata.timestamp).toBeInstanceOf(Date);
      restored.record(usd(1), { type: "credit" });
      expect(restored.verify()).toBe(true);
    }
  });

  it("restores an empty ledger from JSON", () => {
    const stored = throughJson(new Ledger("USD").snapshot());
    expect(Ledger.fromSnapshot(stored).getHistory()).toHaveLength(0);
  });

  it("rejects a snapshot with missing entries, or damaged values", async () => {
    const ledger = new Ledger("USD");
    ledger.record(usd(500), { type: "credit" });
    ledger.record(usd(-200), { type: "debit" });
    const snapshot = ledger.snapshot();
    const truncated = { ...snapshot, entries: snapshot.entries.slice(0, 1) };
    expect(() => Ledger.fromSnapshot(truncated)).toThrow(/integrity/);
    await expect(Ledger.fromSnapshotAsync(truncated)).rejects.toThrow(/integrity/);

    const stored = throughJson(snapshot) as any;
    stored.entries[0].createdAt = "not a date";
    expect(() => Ledger.fromSnapshot(stored)).toThrow(/invalid date/);
    stored.entries[0].createdAt = snapshot.createdAt;
    stored.entries[0].money = { amount: 5 };
    expect(() => Ledger.fromSnapshot(stored)).toThrow(/invalid amount/);
  });
});

describe("DoubleEntryLedger", () => {
  let ledger: DoubleEntryLedger;
  const sale = (minor: number, date?: Date) =>
    ledger.post({
      lines: [
        { accountId: "cash", amount: usd(minor), type: "debit" },
        { accountId: "revenue", amount: usd(minor), type: "credit" },
      ],
      metadata: { description: "Sale", date },
    });

  beforeEach(() => {
    ledger = new DoubleEntryLedger("USD");
    ledger.createAccount({ id: "cash", name: "Cash", type: "asset", currency: "USD" });
    ledger.createAccount({ id: "revenue", name: "Revenue", type: "revenue", currency: "USD" });
    ledger.createAccount({
      id: "closed",
      name: "Closed",
      type: "asset",
      currency: "USD",
      isActive: false,
    });
  });

  it("ends the account history on the account balance after a void", () => {
    sale(500);
    ledger.void(sale(1000).id, "typo");
    const history = ledger.getAccountHistory("cash");
    expect(history.map((h) => h.runningBalance.minor)).toEqual([500n, 1500n, 500n]);
    expect(ledger.getAccount("cash")!.getBalance().minor).toBe(500n);
  });

  it("limits a trial balance to entries dated up to the cut-off", () => {
    sale(100, new Date("2026-01-31"));
    sale(200, new Date("2026-02-28"));
    const at = (date: string) => ledger.getTrialBalance(new Date(date));
    expect(at("2025-12-31").entries).toHaveLength(0);
    expect(at("2026-01-31").totalDebits.minor).toBe(100n);
    expect(at("2026-12-31").totalDebits.minor).toBe(300n);
    expect(at("2026-01-31").isBalanced).toBe(true);
    expect(ledger.getTrialBalance().totalDebits.minor).toBe(300n);
  });

  it.each([
    ["no lines", [], /at least one line/],
    ["a negative amount", [{ accountId: "cash", amount: usd(-1), type: "debit" }], /negative/],
    ["an unknown type", [{ accountId: "cash", amount: usd(1), type: "Debit" }], /"debit" or "credit"/],
    ["an inactive account", [{ accountId: "closed", amount: usd(1), type: "debit" }], /inactive/],
  ])("rejects %s and leaves the ledger alone", (_name, lines, message) => {
    expect(() =>
      ledger.post({ lines: lines as any, metadata: { description: "" } }),
    ).toThrow(message);
    expect(ledger.getJournalEntries()).toHaveLength(0);
    expect(ledger.getAccount("cash")!.getBalance().isZero()).toBe(true);
  });

  it("counts and can void entries on an account that is inactive by now", () => {
    const entry = sale(100);
    const stored = throughJson(ledger.snapshot());
    stored.accounts.find((a) => a.id === "cash")!.isActive = false;
    const restored = DoubleEntryLedger.fromSnapshot(stored);

    expect(restored.getTrialBalance().totalDebits.minor).toBe(100n);
    expect(restored.getTrialBalance().isBalanced).toBe(true);
    restored.void(entry.id, "closing");
    expect(restored.getAccount("cash")!.getBalance().isZero()).toBe(true);
  });

  it("restores a snapshot with a voided entry that was stored as JSON", () => {
    sale(500, new Date("2026-01-31"));
    ledger.void(sale(1000).id, "typo");
    const restored = DoubleEntryLedger.fromSnapshot(throughJson(ledger.snapshot()));
    expect(restored.getAccount("cash")!.getBalance().minor).toBe(500n);
    expect(restored.query({ toDate: new Date("2026-02-01") })).toHaveLength(1);
    expect(restored.void(restored.getJournalEntries()[0].id, "undo").entryNumber).toBe(4);
    expect(restored.verify()).toBe(true);
  });

  it("detects changed void flags, links and entry numbers", () => {
    sale(500);
    ledger.void(sale(1000).id, "typo");
    const snapshot = ledger.snapshot();
    const change = (index: number, fields: object) => ({
      ...snapshot,
      journalEntries: snapshot.journalEntries.map((entry, i) =>
        i === index ? { ...entry, ...fields } : entry,
      ),
    });
    for (const tampered of [
      change(0, { isVoided: true }),
      change(1, { isVoided: false }),
      change(1, { isVoided: false, voidedBy: undefined }),
      change(1, { voidedBy: "someone-else" }),
      change(2, { voids: undefined }),
      change(0, { voids: snapshot.journalEntries[1].id }),
      { ...snapshot, nextEntryNumber: 2 },
    ]) {
      expect(() => DoubleEntryLedger.fromSnapshot(tampered)).toThrow(/integrity/);
    }
  });

  it("returns nothing for a query limit of zero", () => {
    sale(1);
    expect(ledger.query({ limit: 0 })).toHaveLength(0);
  });

  it("does not let a memo pass for another journal line", () => {
    const entry = {
      id: "i",
      entryNumber: 1,
      metadata: {},
      createdAt: new Date(0),
      previousHash: null,
      isPosted: true,
      isVoided: false,
    };
    const one = canonicalJournalEntry({
      ...entry,
      lines: [
        { accountId: "cash", amount: usd(1), type: "debit", memo: "x\nrevenue\n9 USD\ncredit\ny" },
      ],
    });
    const two = canonicalJournalEntry({
      ...entry,
      lines: [
        { accountId: "cash", amount: usd(1), type: "debit", memo: "x" },
        { accountId: "revenue", amount: usd(9), type: "credit", memo: "y" },
      ],
    });
    expect(one).not.toBe(two);
  });
});

describe("snapshots written by v2.3.0", () => {
  it("still restore, and accept new entries", () => {
    const simple = Ledger.fromSnapshot(legacy.ledger as any);
    expect(simple.getBalance().toDecimalString()).toBe("74.50");
    simple.record(usd(50), { type: "credit" });
    expect(simple.verify()).toBe(true);

    const double = DoubleEntryLedger.fromSnapshot(legacy.doubleEntry as any);
    expect(double.getAccount("cash")!.getBalance().toDecimalString()).toBe("500.00");
    expect(double.getAccountHistory("cash").at(-1)!.runningBalance.toDecimalString()).toBe("500.00");
    double.void(double.getJournalEntries()[0].id, "undo");
    expect(double.verify()).toBe(true);
  });
});

// 2.3.0 did not check dates, so plain JavaScript could pass text or a number
describe("dates that v2.3.0 stored as text or a number", () => {
  const MOMENTS = [
    "2024-01-15T00:00:00.000Z",
    "2024-02-15T12:26:40.000Z",
    "2024-03-01T06:30:00.000Z",
    "2024-04-01T00:00:00.000Z",
    "2024-05-01T00:00:00.000Z",
  ];
  const simple = () => Ledger.fromSnapshot(legacyDates.ledger as any);
  const double = () =>
    DoubleEntryLedger.fromSnapshot(legacyDates.doubleEntry as any);
  const datesOf = (ledger: Ledger | DoubleEntryLedger) =>
    (ledger instanceof Ledger
      ? ledger.getHistory().map((e) => e.metadata.timestamp!)
      : ledger.getJournalEntries().map((e) => e.metadata.date!)
    ).slice(0, MOMENTS.length);

  it("load as real, read-only dates", async () => {
    const viaAsync = await Ledger.fromSnapshotAsync(legacyDates.ledger as any);
    for (const ledger of [simple(), viaAsync, double()]) {
      const dates = datesOf(ledger);
      expect(dates.map((date) => date.toISOString())).toEqual(MOMENTS);
      for (const date of dates) {
        expect(date).toBeInstanceOf(Date);
        expect(() => date.setTime(0)).toThrow(TypeError);
        expect(Object.isFrozen(date)).toBe(true);
      }
      expect(ledger.verify()).toBe(true);
    }
    expect(await viaAsync.verifyAsync()).toBe(true);
    expect(simple().getBalance().toDecimalString()).toBe("150.00");
  });

  it("count in date filters and statements", () => {
    const from = new Date("2024-02-01");
    const to = new Date("2024-03-31");
    const found = double().query({
      fromDate: from,
      toDate: to,
      includeVoided: true,
    });
    expect(found.map((e) => e.metadata.reference)).toEqual(["R1", "R2"]);
    const income = double().getIncomeStatement({ from, to });
    expect(income.netIncome.toDecimalString()).toBe("50.00");
  });

  it("keep their stored form, however often they are saved", () => {
    const stored = legacyDates.ledger.entries.map((e) => e.metadata);
    let ledger = simple();
    let books = double();
    for (let i = 0; i < 3; i++) {
      const snapshot = throughJson(ledger.snapshot());
      expect(snapshot.entries.map((e) => e.metadata)).toEqual(stored);
      ledger = Ledger.fromSnapshot(snapshot);
      books = DoubleEntryLedger.fromSnapshot(throughJson(books.snapshot()));
    }
    // Without JSON in between
    ledger = Ledger.fromSnapshot(ledger.snapshot());
    books = DoubleEntryLedger.fromSnapshot(books.snapshot());
    for (const restored of [ledger, books]) {
      expect(datesOf(restored).map((d) => d.toISOString())).toEqual(MOMENTS);
      expect(restored.verify()).toBe(true);
    }
  });

  it("can be sealed", () => {
    const key = "test-key-with-at-least-32-bytes!!";
    expect(
      openSealedLedger(sealLedger(simple(), key), key).verify(),
    ).toBe(true);
    expect(
      openSealedDoubleEntryLedger(sealLedger(double(), key), key).verify(),
    ).toBe(true);
  });

  it("do not get in the way of new entries", () => {
    const ledger = simple();
    ledger.record(usd(5), { type: "credit" });
    expect(Ledger.fromSnapshot(throughJson(ledger.snapshot())).verify()).toBe(
      true,
    );

    const books = double();
    books.void(books.getJournalEntries()[0].id, "undo");
    books.closePeriod({
      through: new Date("2024-12-31T23:59:59.999Z"),
      retainedEarningsAccount: "retained",
    });
    const restored = DoubleEntryLedger.fromSnapshot(
      throughJson(books.snapshot()),
    );
    expect(restored.verify()).toBe(true);
    expect(restored.getClosedThrough()).toEqual(books.getClosedThrough());
  });

  it("are copied as normal dates into a new entry", () => {
    const [timestamp] = datesOf(simple());
    const ledger = new Ledger("USD");
    ledger.record(usd(1), { type: "credit", timestamp });
    expect(JSON.stringify(ledger.getHistory()[0].metadata.timestamp)).toBe(
      JSON.stringify(MOMENTS[0]),
    );
  });

  it.each([
    ["the same moment in another form", "2024-01-15T00:00:00.000Z"],
    ["another day", "2024-01-16"],
    ["a number", 1705276800000],
  ])("cannot be replaced by %s", (_, value) => {
    const ledger = throughJson(legacyDates.ledger) as any;
    ledger.entries[0].metadata.timestamp = value;
    expect(() => Ledger.fromSnapshot(ledger)).toThrow(/integrity check/);
    const books = throughJson(legacyDates.doubleEntry) as any;
    books.journalEntries[0].metadata.date = value;
    expect(() => DoubleEntryLedger.fromSnapshot(books)).toThrow(
      /integrity check/,
    );
  });

  it.each(["yesterday", "", null, true, {}])(
    "are refused when %j is not a date",
    (value) => {
      const ledger = throughJson(legacyDates.ledger) as any;
      ledger.entries[0].metadata.timestamp = value;
      expect(() => Ledger.fromSnapshot(ledger)).toThrow(/invalid date/);
    },
  );

  it("cannot hide another moment behind the stored form", () => {
    const ledger = throughJson(legacyDates.ledger) as any;
    const date = new Date(0);
    date.toJSON = () => "2024-01-15";
    ledger.entries[0].metadata.timestamp = date;
    const [restored] = datesOf(Ledger.fromSnapshot(ledger));
    expect(restored.toISOString()).toBe(MOMENTS[0]);
  });

  it("are not accepted in entries written by this version", () => {
    const ledger = new Ledger("USD");
    ledger.record(usd(1), { type: "credit", timestamp: new Date(0) });
    const snapshot = throughJson(ledger.snapshot()) as any;
    snapshot.entries[0].metadata.timestamp = 0;
    expect(() => Ledger.fromSnapshot(snapshot)).toThrow(/invalid date/);
  });
});

describe("hashing outside Node.js", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    delete (globalThis as any).__MONETRA_DISABLE_NODE_CRYPTO__;
  });

  const nodeHash = (data: string) => createHash("sha256").update(data).digest("hex");

  it("matches the published SHA-256 test vectors", () => {
    expect(sha256Hex("")).toBe(
      "e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855",
    );
    expect(sha256Hex("abc")).toBe(
      "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad",
    );
  });

  it("matches Node.js at every padding length and for any text", async () => {
    for (let length = 0; length <= 200; length++) {
      const text = "a".repeat(length);
      expect(sha256Hex(text)).toBe(nodeHash(text));
    }
    await fc.assert(
      fc.property(fc.string({ unit: "binary", maxLength: 300 }), (text) => {
        expect(sha256Hex(text)).toBe(nodeHash(text));
      }),
    );
  });

  it("gives the same hash on every path", async () => {
    (globalThis as any).__MONETRA_DISABLE_NODE_CRYPTO__ = true;
    expect(sha256Sync("abc")).toBe(nodeHash("abc"));
    const viaSubtle = sha256("abc");
    expect(viaSubtle).toBeInstanceOf(Promise);
    expect(await viaSubtle).toBe(nodeHash("abc"));
  });

  it("creates version 4 UUIDs from whatever randomness there is", () => {
    const v4 = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
    const web = globalThis.crypto;
    expect(randomId()).toMatch(v4);
    (globalThis as any).__MONETRA_DISABLE_NODE_CRYPTO__ = true;
    expect(randomId()).toMatch(v4);
    vi.stubGlobal("crypto", { getRandomValues: (a: Uint8Array) => web.getRandomValues(a) });
    expect(randomId()).toMatch(v4);
    vi.stubGlobal("crypto", undefined);
    expect(() => randomId()).toThrow(/secure random/);
  });
});
