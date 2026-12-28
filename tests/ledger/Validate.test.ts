import * as fc from "fast-check";
import { describe, expect, it } from "vitest";
import {
  AccountNotFoundError,
  ClosedPeriodError,
  DoubleEntryLedger,
  InvalidArgumentError,
  JournalEntryInput,
  Money,
  money,
  PostingControlError,
  UnbalancedEntryError,
} from "../../src";

const usd = (amount: string) => money(amount, "USD");

function books(options?: ConstructorParameters<typeof DoubleEntryLedger>[1]) {
  const ledger = new DoubleEntryLedger("USD", options);
  ledger.createAccounts([
    { id: "cash", name: "Cash", type: "asset", currency: "USD" },
    { id: "sales", name: "Sales", type: "revenue", currency: "USD" },
    { id: "equity", name: "Retained", type: "equity", currency: "USD" },
  ]);
  return ledger;
}

const sale = (debit: string, credit = debit): JournalEntryInput => ({
  lines: [
    { accountId: "cash", amount: usd(debit), type: "debit" },
    { accountId: "sales", amount: usd(credit), type: "credit" },
  ],
  metadata: { description: "Sale" },
});

describe("DoubleEntryLedger.validate", () => {
  it("returns the totals, and leaves the ledger as it was", () => {
    const ledger = books();
    ledger.post(sale("5.00"));
    const before = JSON.stringify(ledger.snapshot().entries);

    const result = ledger.validate(sale("10.00"));

    expect(result).toEqual({
      valid: true,
      totalDebits: usd("10.00"),
      totalCredits: usd("10.00"),
    });
    expect(JSON.stringify(ledger.snapshot().entries)).toBe(before);
    expect(ledger.getAccount("cash")!.getBalance().equals(usd("5.00"))).toBe(
      true,
    );
    expect(ledger.post(sale("10.00")).entryNumber).toBe(2);
    expect(ledger.verify()).toBe(true);
  });

  const closed = books();
  closed.post({
    ...sale("1.00"),
    metadata: { description: "Old", date: new Date("2024-06-01") },
  });
  closed.closePeriod({
    through: new Date("2024-12-31T23:59:59.999Z"),
    retainedEarningsAccount: "equity",
  });

  it.each<[string, DoubleEntryLedger, JournalEntryInput, Function]>([
    ["unbalanced", books(), sale("10.00", "9.99"), UnbalancedEntryError],
    [
      "unknown account",
      books(),
      {
        lines: [{ accountId: "nope", amount: usd("1"), type: "debit" }],
        metadata: { description: "x" },
      },
      AccountNotFoundError,
    ],
    [
      "no lines",
      books(),
      { lines: [], metadata: { description: "x" } },
      InvalidArgumentError,
    ],
    [
      "closed period",
      closed,
      {
        ...sale("1.00"),
        metadata: { description: "Late", date: new Date("2024-07-01") },
      },
      ClosedPeriodError,
    ],
    [
      "missing author",
      books({ controls: { requireCreatedBy: true } }),
      sale("1.00"),
      PostingControlError,
    ],
  ])("reports the error post() throws: %s", (_name, ledger, input, type) => {
    const result = ledger.validate(input);
    expect(result.valid).toBe(false);
    if (result.valid) return;
    expect(result.error).toBeInstanceOf(type);
    expect(() => ledger.post(input)).toThrow(result.error.message);
  });

  it("agrees with post() for any entry", async () => {
    const line = fc.record({
      accountId: fc.constantFrom("cash", "sales", "equity", "nope"),
      amount: fc.integer({ min: -2, max: 3 }).map((n) => Money.fromMinor(n, "USD")),
      type: fc.constantFrom("debit" as const, "credit" as const),
    });
    await fc.assert(
      fc.property(fc.array(line, { maxLength: 4 }), (lines) => {
        const input = { lines, metadata: { description: "x" } };
        const ledger = books();
        const { valid } = ledger.validate(input);
        let posted = true;
        try {
          ledger.post(input);
        } catch {
          posted = false;
        }
        expect(valid).toBe(posted);
      }),
      { numRuns: 1000 },
    );
  });
});
