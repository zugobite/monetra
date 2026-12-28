import { createHash, createHmac } from "node:crypto";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import * as fc from "fast-check";
import { afterEach, describe, expect, it } from "vitest";
import {
  DoubleEntryLedger,
  Ledger,
  LedgerSealError,
  Money,
  money,
  openSealedDoubleEntryLedger,
  openSealedLedger,
  sealLedger,
} from "../../src";
import { canonicalJournalEntry } from "../../src/ledger/verification";
import { hmacSha256Sync } from "../../src/platform/crypto";

const KEY = "0123456789abcdef0123456789abcdef";
const usd = (amount: string) => money(amount, "USD");
const day = (n: number) => new Date(Date.UTC(2024, 0, n));

const TYPES = {
  cash: "asset",
  receivable: "asset",
  equipment: "asset",
  worn: "contra-asset",
  loan: "liability",
  capital: "equity",
  retained: "equity",
  sales: "revenue",
  returns: "contra-revenue",
  costs: "expense",
} as const;
type Id = keyof typeof TYPES;
const IDS = Object.keys(TYPES) as Id[];

function books() {
  const ledger = new DoubleEntryLedger("USD");
  for (const id of IDS) {
    ledger.createAccount({ id, name: id, type: TYPES[id], currency: "USD" });
  }
  return ledger;
}

function post(
  ledger: DoubleEntryLedger,
  date: Date,
  debit: Id,
  credit: Id,
  minor: bigint,
) {
  const amount = Money.fromMinor(minor, "USD");
  return ledger.post({
    lines: [
      { accountId: debit, amount, type: "debit" },
      { accountId: credit, amount, type: "credit" },
    ],
    metadata: { description: "x", date },
  });
}

function closedBooks() {
  const ledger = books();
  post(ledger, day(1), "cash", "sales", 500n);
  ledger.closePeriod({ through: day(5), retainedEarningsAccount: "retained" });
  ledger.closePeriod({ through: day(8) });
  ledger.reopenPeriod("late");
  post(ledger, day(7), "cash", "sales", 100n);
  return ledger;
}

describe("a closed period in a stored snapshot", () => {
  const json = (ledger: DoubleEntryLedger) =>
    JSON.parse(JSON.stringify(ledger.snapshot()));
  const open = (snapshot: any) => () =>
    DoubleEntryLedger.fromSnapshot(snapshot);

  it("cannot be shifted, removed or invented", () => {
    expect(open(json(closedBooks()))().verify()).toBe(true);
    for (const edit of [
      (e: any[]) => (e[1].closesThrough = day(2).toISOString()),
      (e: any[]) => (e[1].closesThrough = null),
      (e: any[]) => delete e[1].closesThrough,
      (e: any[]) => (e[0].closesThrough = e[0].metadata.date),
      (e: any[]) => (e[4].closesThrough = e[4].metadata.date),
      (e: any[]) => delete e[3].voids,
      (e: any[]) => {
        e[2].isVoided = false;
        delete e[2].voidedBy;
        delete e[3].voids;
      },
    ]) {
      const snapshot = json(closedBooks());
      edit(snapshot.journalEntries);
      expect(open(snapshot)).toThrow();
    }
  });

  /** Recalculates the whole chain, as someone with write access could. */
  function rehash(snapshot: any) {
    let previousHash: string | null = null;
    for (const entry of snapshot.journalEntries) {
      entry.previousHash = previousHash;
      entry.hash = previousHash = createHash("sha256")
        .update(
          canonicalJournalEntry({
            ...entry,
            isPosted: true,
            isVoided: false,
            lines: entry.lines.map((line: any) => ({
              ...line,
              amount: { minor: BigInt(line.amount.amount), currency: "USD" },
            })),
            createdAt: new Date(entry.createdAt),
            closesThrough: entry.closesThrough && new Date(entry.closesThrough),
          }),
        )
        .digest("hex");
    }
    return snapshot;
  }

  it("follows the rules even when every hash was recalculated", () => {
    const valid = rehash(json(closedBooks()));
    expect(open(valid)().getClosedThrough()).toEqual(day(5));

    const at = (n: number) => day(n).toISOString();
    const forgeries: Record<string, (e: any[]) => void> = {
      "an entry inside the closed period": (e) => (e[4].metadata.date = at(3)),
      "an entry on its last moment": (e) => (e[4].metadata.date = at(5)),
      "a closing with another date": (e) => (e[1].closesThrough = at(4)),
      "closings out of order": (e) => {
        e[2].closesThrough = e[2].metadata.date = at(4);
      },
      "a reopening of an earlier closing": (e) => {
        e[3].voids = e[1].id;
        e[2].isVoided = false;
        delete e[2].voidedBy;
        e[1].isVoided = true;
        e[1].voidedBy = e[3].id;
      },
    };
    for (const [name, forge] of Object.entries(forgeries)) {
      const snapshot = json(closedBooks());
      forge(snapshot.journalEntries);
      expect(open(rehash(snapshot)), name).toThrow(/integrity/);
    }
  });

  it("cannot be added to entries written by 2.3.0", () => {
    const { doubleEntry } = JSON.parse(
      readFileSync(
        resolve(__dirname, "../fixtures/snapshots-v2.3.0.json"),
        "utf8",
      ),
    );
    expect(open(doubleEntry)).not.toThrow();
    const last = doubleEntry.journalEntries.at(-1);
    last.closesThrough = last.metadata.date ?? last.createdAt;
    expect(open(doubleEntry)).toThrow(/integrity/);
  });

  it("cannot be unlocked in memory without verify() noticing", () => {
    const ledger = closedBooks();
    const { closings } = ledger as any;
    for (const other of [[], [ledger.getJournalEntries()[2]]]) {
      (ledger as any).closings = other;
      expect(ledger.verify()).toBe(false);
    }
    (ledger as any).closings = closings;
    expect(ledger.verify()).toBe(true);
  });
});

describe("financial statements of random books", () => {
  const amount = fc.bigInt({ min: 0n, max: 10n ** 20n });
  const action = fc.record({
    kind: fc.constantFrom(
      "post",
      "post",
      "post",
      "post",
      "void",
      "close",
      "lock",
      "reopen",
      "restore",
    ),
    day: fc.integer({ min: 1, max: 60 }),
    debit: fc.constantFrom(...IDS),
    credit: fc.constantFrom(...IDS),
    amount,
    index: fc.nat(20),
  });

  it("agree with each other and with the trial balance", async () => {
    let closed = 0;
    await fc.assert(
      fc.property(
        fc.array(action, { maxLength: 30 }),
        fc.integer({ min: 1, max: 60 }),
        fc.integer({ min: 0, max: 30 }),
        (actions, start, length) => {
          let ledger = books();
          for (const step of actions) {
            const lock = ledger.getClosedThrough();
            const count = ledger.getJournalEntries().length;
            const date = day(step.day);
            try {
              if (step.kind === "post") {
                post(ledger, date, step.debit, step.credit, step.amount);
                expect(!lock || date > lock).toBe(true);
              } else if (step.kind === "void") {
                const id = ledger.getJournalEntries()[step.index]?.id ?? "none";
                ledger.void(id, "x", { date });
              } else if (step.kind === "reopen") {
                ledger.reopenPeriod("x");
              } else if (step.kind === "restore") {
                ledger = openSealedDoubleEntryLedger(
                  sealLedger(ledger, KEY),
                  KEY,
                );
                expect(ledger.getClosedThrough()).toEqual(lock);
              } else {
                const net = ledger.getIncomeStatement({
                  from: day(0),
                  to: date,
                });
                ledger.closePeriod({
                  through: date,
                  retainedEarningsAccount:
                    step.kind === "close" ? "retained" : undefined,
                });
                closed++;
                expect(
                  ledger.getIncomeStatement({ from: day(0), to: date }),
                ).toEqual(net);
                if (step.kind === "close") {
                  expect(
                    ledger.getBalanceSheet(date).currentEarnings.isZero(),
                  ).toBe(true);
                }
              }
            } catch (error) {
              if ((error as Error).name === "AssertionError") throw error;
              expect(step.kind).not.toBe("restore");
              expect(ledger.getJournalEntries()).toHaveLength(count);
              expect(ledger.getClosedThrough()).toEqual(lock);
            }
          }
          expect(ledger.verify()).toBe(true);

          const from = day(start);
          const to = day(start + length);
          const before = ledger.getBalanceSheet(new Date(+from - 1));
          const after = ledger.getBalanceSheet(to);
          expect(before.isBalanced && after.isBalanced).toBe(true);
          expect(ledger.getTrialBalance(to).isBalanced).toBe(true);

          const income = ledger.getIncomeStatement({ from, to });
          const equity = ledger.getEquityStatement({ from, to });
          expect(equity.netIncome.minor).toBe(income.netIncome.minor);
          expect(equity.opening.minor).toBe(before.totalEquity.minor);
          expect(equity.closing.minor).toBe(after.totalEquity.minor);

          const cash = ledger.getCashFlowStatement({
            from,
            to,
            cashAccounts: ["cash"],
            activities: {
              loan: "financing",
              receivable: "operating",
              equipment: "investing",
              worn: "investing",
              // An expense that is not operating
              returns: "investing",
            },
          });
          const { operating, investing, financing, reconciliation } = cash;
          const cashIn = ({ assets }: typeof before) =>
            assets.lines.find(({ accountId }) => accountId === "cash")?.amount
              .minor ?? 0n;
          expect(cash.openingCash.minor).toBe(cashIn(before));
          expect(cash.closingCash.minor).toBe(cashIn(after));
          expect(reconciliation.total.minor).toBe(operating.total.minor);
          expect(reconciliation.netIncome.minor).toBe(income.netIncome.minor);

          const split = ledger.getClassifiedBalanceSheet({
            asOf: to,
            terms: {
              cash: "current",
              receivable: "current",
              equipment: "non-current",
              worn: "non-current",
              loan: "non-current",
            },
          });
          expect(
            split.currentAssets.total.add(split.nonCurrentAssets.total).minor,
          ).toBe(after.assets.total.minor);
          expect(split.nonCurrentLiabilities.total.minor).toBe(
            after.liabilities.total.minor,
          );
          expect(
            operating.total.add(investing.total).add(financing.total).minor,
          ).toBe(cash.netChange.minor);
        },
      ),
      { numRuns: 400 },
    );
    // The property is worth little if every closing was refused
    expect(closed).toBeGreaterThan(100);
  });
});

describe("sealed ledgers", () => {
  afterEach(() => {
    delete (globalThis as any).__MONETRA_DISABLE_NODE_CRYPTO__;
  });

  it("open again with the same key, also as stored JSON", () => {
    const ledger = closedBooks();
    const sealed = JSON.parse(JSON.stringify(sealLedger(ledger, KEY)));
    const restored = openSealedDoubleEntryLedger(sealed, KEY, {
      lastChecksum: sealed.checksum,
    });
    expect(restored.getClosedThrough()).toEqual(day(5));
    expect(restored.getAccount("cash")!.getBalance().format()).toBe("$6.00");

    const log = new Ledger("USD");
    log.record(usd("5.00"), { type: "credit" });
    const bytes = new TextEncoder().encode(KEY);
    expect(
      openSealedLedger(sealLedger(log, KEY), bytes).getBalance().format(),
    ).toBe("$5.00");
  });

  it("reject any changed character, signature or key", async () => {
    const sealed = sealLedger(closedBooks(), KEY);
    await fc.assert(
      fc.property(
        fc.nat(sealed.snapshot.length - 1),
        fc.string({ minLength: 1, maxLength: 1 }),
        (at, char) => {
          fc.pre(sealed.snapshot[at] !== char);
          const snapshot =
            sealed.snapshot.slice(0, at) + char + sealed.snapshot.slice(at + 1);
          expect(() =>
            openSealedDoubleEntryLedger({ ...sealed, snapshot }, KEY),
          ).toThrow(LedgerSealError);
        },
      ),
      { numRuns: 1000 },
    );
    const { signature } = sealed;
    const flipped = (signature[0] === "0" ? "1" : "0") + signature.slice(1);
    for (const bad of [
      "",
      flipped,
      signature + "0",
      signature.slice(1),
      undefined,
      null,
    ]) {
      expect(() =>
        openSealedDoubleEntryLedger(
          { ...sealed, signature: bad as string },
          KEY,
        ),
      ).toThrow(LedgerSealError);
    }
    expect(() =>
      openSealedDoubleEntryLedger(sealed, KEY.replace("0", "1")),
    ).toThrow(LedgerSealError);
    expect(() =>
      openSealedDoubleEntryLedger({ ...sealed, snapshot: {} as any }, KEY),
    ).toThrow(LedgerSealError);
  });

  it("reject an older snapshot when the last checksum is known", () => {
    const ledger = books();
    const atStart = sealLedger(ledger, KEY);
    post(ledger, day(1), "cash", "sales", 1n);
    const old = sealLedger(ledger, KEY);
    post(ledger, day(2), "cash", "sales", 1n);
    const now = sealLedger(ledger, KEY);
    const open = (sealed: typeof old, lastChecksum?: string) => () =>
      openSealedDoubleEntryLedger(sealed, KEY, { lastChecksum });
    expect(open(old)).not.toThrow();
    expect(open(old, now.checksum)).toThrow(/last recorded checksum/);
    expect(open(atStart, old.checksum)).toThrow(LedgerSealError);
    // A ledger that has grown since still contains the older entries
    expect(open(now, old.checksum)).not.toThrow();
    expect(open(now, atStart.checksum)).not.toThrow();

    const log = new Ledger("USD");
    log.record(usd("5.00"), { type: "credit" });
    expect(() =>
      openSealedLedger(sealLedger(log, KEY), KEY, { lastChecksum: "0" }),
    ).toThrow(LedgerSealError);
  });

  it("do not open as the other kind of ledger", () => {
    const double = sealLedger(books(), KEY);
    const single = sealLedger(new Ledger("USD"), KEY);
    expect(() => openSealedLedger(double, KEY)).toThrow(LedgerSealError);
    expect(() => openSealedDoubleEntryLedger(single, KEY)).toThrow(
      LedgerSealError,
    );
  });

  it("need a key of 32 bytes", () => {
    for (const key of [
      "",
      "short",
      KEY.slice(1),
      new Uint8Array(31),
      undefined,
      5,
    ]) {
      expect(() => sealLedger(books(), key as string)).toThrow(/32 bytes/);
    }
    expect(() => sealLedger(books(), "é".repeat(16))).not.toThrow();
  });

  it("apply posting controls again when opened", () => {
    const sealed = sealLedger(books(), KEY);
    const ledger = openSealedDoubleEntryLedger(sealed, KEY, {
      controls: { requireCreatedBy: true },
    });
    expect(() => post(ledger, day(1), "cash", "sales", 1n)).toThrow(
      /createdBy/,
    );
  });

  it("have the same signature without Node.js crypto", async () => {
    await fc.assert(
      fc.property(
        fc.uint8Array({ minLength: 0, maxLength: 200 }),
        fc.string({ unit: "binary", maxLength: 300 }),
        (key, text) => {
          delete (globalThis as any).__MONETRA_DISABLE_NODE_CRYPTO__;
          const expected = createHmac("sha256", key).update(text).digest("hex");
          expect(hmacSha256Sync(key, text)).toBe(expected);
          (globalThis as any).__MONETRA_DISABLE_NODE_CRYPTO__ = true;
          expect(hmacSha256Sync(key, text)).toBe(expected);
        },
      ),
    );
  });
});
