import { afterEach, beforeEach, describe, it, expect, vi } from "vitest";
import { createHash } from "node:crypto";
import * as fc from "fast-check";
import { DoubleEntryLedger, Ledger, Money } from "../../src";
import { canonicalJournalEntry } from "../../src/ledger/verification";
import { randomId, sha256, sha256Sync } from "../../src/platform/crypto";
import { sha256Hex } from "../../src/platform/sha256";
import legacy from "../fixtures/snapshots-v2.3.0.json";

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

  it("matches Node.js at every padding length and for any text", () => {
    for (let length = 0; length <= 200; length++) {
      const text = "a".repeat(length);
      expect(sha256Hex(text)).toBe(nodeHash(text));
    }
    fc.assert(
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
