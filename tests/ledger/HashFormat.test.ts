import { createHash } from "node:crypto";
import { describe, expect, it } from "vitest";
import { Money, money } from "../../src";
import type { Entry } from "../../src/ledger/types";
import {
  canonicalJournalEntry,
  canonicalLedgerEntry,
  emptyLedgerChecksum,
  emptyLedgerChecksumSync,
  journalEntryHash,
  journalEntryHashSync,
  LEDGER_HASH_VERSION,
  ledgerEntryHash,
  ledgerEntryHashSync,
  verifyChain,
  verifyChainSync,
} from "../../src/ledger/verification";

// Stored ledgers are verified by rebuilding these strings. If one of these
// tests fails, existing hashes no longer verify: add a new hashVersion instead
// of changing the expected text.
const sha256 = (text: string) =>
  createHash("sha256").update(text).digest("hex");
const createdAt = new Date("2026-01-02T03:04:05.678Z");

describe("hash format version 2", () => {
  it("is still version 2", () => {
    expect(LEDGER_HASH_VERSION).toBe(2);
  });

  const entry = {
    id: "e1",
    money: money("12.34", "USD"),
    metadata: {
      type: "credit",
      description: 'line 1\nline 2 "quoted" \\ \r end',
      zeta: { b: [1, "two", null, true], a: 5n, skipped: undefined },
      alpha: Money.fromMinor(700, "JPY"),
      at: createdAt,
      none: undefined,
      call: () => 1,
      sym: Symbol("x"),
      nested: { fn: () => 1, keep: false },
      list: [undefined],
    },
    createdAt,
    previousHash: "prev",
  };
  const ledgerText = [
    '"e1"',
    "1234 USD",
    '"alpha"={"amount":"700","currency":"JPY","precision":0}',
    '"at"="2026-01-02T03:04:05.678Z"',
    '"description"="line 1\\nline 2 \\"quoted\\" \\\\ \\r end"',
    '"list"=[null]',
    '"nested"={"keep":false}',
    '"type"="credit"',
    '"zeta"={"a":"5","b":[1,"two",null,true]}',
    "2026-01-02T03:04:05.678Z",
    "prev",
  ].join("\n");

  it("fixes the text of a Ledger entry", async () => {
    expect(canonicalLedgerEntry(entry)).toBe(ledgerText);
    expect(ledgerEntryHashSync(entry)).toBe(sha256(ledgerText));
    expect(await ledgerEntryHash(entry)).toBe(sha256(ledgerText));
  });

  it("ends a first entry with an empty previous hash", () => {
    expect(
      canonicalLedgerEntry({
        ...entry,
        money: { minor: -5n, currency: "EUR" },
        metadata: {},
        previousHash: null,
      }),
    ).toBe('"e1"\n-5 EUR\n2026-01-02T03:04:05.678Z\n');
  });

  it.each(["\\", '"', "\n", "\r"])("escapes %j on its own", (character) => {
    const text = canonicalLedgerEntry({
      ...entry,
      metadata: { note: `a${character}b` },
    });
    expect(text).toContain(`"note"=${JSON.stringify(`a${character}b`)}\n`);
  });

  const journal = {
    id: "j1",
    entryNumber: 7,
    lines: [
      {
        accountId: "cash",
        amount: money("5.00", "USD"),
        type: "debit",
        memo: "till\n1",
      },
      { accountId: "sales", amount: money("5.00", "USD"), type: "credit" },
    ],
    metadata: { description: "Sale" },
    createdAt,
    previousHash: null,
    isPosted: true,
    isVoided: false,
  };
  const journalText = [
    '"j1"',
    "7",
    "2",
    '"cash"',
    "500 USD",
    '"debit"',
    '"till\\n1"',
    '"sales"',
    "500 USD",
    '"credit"',
    "",
    '"description"="Sale"',
    "2026-01-02T03:04:05.678Z",
    "",
    "10",
  ].join("\n");

  it("fixes the text of a DoubleEntryLedger entry", async () => {
    expect(canonicalJournalEntry(journal)).toBe(journalText);
    expect(journalEntryHashSync(journal)).toBe(sha256(journalText));
    expect(await journalEntryHash(journal)).toBe(sha256(journalText));
    expect(
      canonicalJournalEntry({
        ...journal,
        previousHash: "p",
        isPosted: false,
        isVoided: true,
      }).endsWith("\np\n01"),
    ).toBe(true);
  });

  it("fixes the checksum of an empty ledger", async () => {
    expect(emptyLedgerChecksumSync()).toBe(sha256("ledger:empty"));
    expect(await emptyLedgerChecksum()).toBe(sha256("ledger:empty"));
  });
});

describe("chain links", () => {
  const link = (id: string, previousHash: string | null): Entry => {
    const content = {
      id,
      money: money("1.00", "USD"),
      metadata: { type: "credit" },
      createdAt,
      previousHash,
      hashVersion: LEDGER_HASH_VERSION,
    };
    return { ...content, hash: ledgerEntryHashSync(content) };
  };

  // Every hash here is right for its own entry, so only the link can give the
  // removed or swapped entry away.
  it("rejects a removed entry even when each remaining hash is valid", async () => {
    const a = link("a", null);
    const b = link("b", a.hash);
    const c = link("c", b.hash);

    expect(verifyChainSync([a, b, c])).toBe(true);
    expect(await verifyChain([a, b, c])).toBe(true);
    for (const broken of [
      [a, c],
      [b, c],
      [a, c, b],
      [a, link("x", null)],
    ]) {
      expect(verifyChainSync(broken)).toBe(false);
      expect(await verifyChain(broken)).toBe(false);
    }
  });
});
