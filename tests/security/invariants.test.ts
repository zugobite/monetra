import * as fc from "fast-check";
import { describe, expect, it } from "vitest";
import * as monetra from "../../src";
import {
  Converter,
  CurrencyMismatchError,
  DoubleEntryLedger,
  Ledger,
  Money,
  money,
  RoundingMode,
  RoundingRequiredError,
} from "../../src";

// One block for each item under "Critical Financial Invariants" in SECURITY.md.

const minor = fc.bigInt({ min: -(10n ** 30n), max: 10n ** 30n });
const usd = (value: bigint) => Money.fromMinor(value, "USD");
const modes = Object.values(RoundingMode);

describe("silent rounding", () => {
  const factor = fc
    .tuple(fc.integer({ min: 1, max: 10 ** 9 }), fc.integer({ min: 0, max: 9 }))
    .map(([digits, scale]) => ({
      text: `${digits}e-${scale}`,
      decimal: (() => {
        const padded = String(digits).padStart(scale + 1, "0");
        const split = padded.length - scale;
        return scale === 0
          ? padded
          : `${padded.slice(0, split)}.${padded.slice(split)}`;
      })(),
      numerator: BigInt(digits),
      denominator: 10n ** BigInt(scale),
    }));

  it("never happens in multiply and divide without a rounding mode", async () => {
    await fc.assert(
      fc.property(minor, factor, (value, by) => {
        const exact = (top: bigint, bottom: bigint, run: () => Money) => {
          if (top % bottom === 0n) expect(run().minor).toBe(top / bottom);
          else expect(run).toThrow(RoundingRequiredError);
        };
        exact(value * by.numerator, by.denominator, () =>
          usd(value).multiply(by.decimal),
        );
        exact(value * by.denominator, by.numerator, () =>
          usd(value).divide(by.decimal),
        );
      }),
      { numRuns: 2000 },
    );
  });

  it("is off by less than one minor unit when a mode is given", async () => {
    await fc.assert(
      fc.property(
        minor,
        factor,
        fc.constantFrom(...modes),
        (value, by, rounding) => {
          const result = usd(value).multiply(by.decimal, { rounding }).minor;
          const error = result * by.denominator - value * by.numerator;
          expect(error < 0n ? -error : error).toBeLessThan(by.denominator);
        },
      ),
      { numRuns: 2000 },
    );
  });
});

describe("currency mismatch", () => {
  const a = money("1.00", "USD");
  const b = money("1.00", "EUR");

  it.each<[string, () => unknown]>([
    ["add", () => a.add(b)],
    ["subtract", () => a.subtract(b)],
    ["greaterThan", () => a.greaterThan(b)],
    ["greaterThanOrEqual", () => a.greaterThanOrEqual(b)],
    ["lessThan", () => a.lessThan(b)],
    ["lessThanOrEqual", () => a.lessThanOrEqual(b)],
    ["compare", () => a.compare(b)],
    ["clamp", () => a.clamp(b, b)],
    ["Money.min", () => Money.min(a, b)],
    ["Money.max", () => Money.max(a, b)],
    ["Ledger.record", () => new Ledger("USD").record(b, { type: "x" })],
    ["npv", () => monetra.npv(0.1, [a, b])],
    ["irr", () => monetra.irr([a.negate(), b])],
    ["roi", () => monetra.roi(a, b)],
    ["currentYield", () => monetra.currentYield(a, b)],
    ["currentRatio", () => monetra.currentRatio(a, b)],
    ["debtToEquity", () => monetra.debtToEquity(a, b)],
    ["grossMargin", () => monetra.grossMargin(a, b)],
    ["paybackPeriod", () => monetra.paybackPeriod(a, b)],
    ["optionPayoff", () => monetra.optionPayoff("call", a, b)],
    [
      "straightLineDepreciation",
      () =>
        monetra.straightLineDepreciation({
          cost: a,
          salvageValue: b,
          usefulLife: 1,
        }),
    ],
  ])("throws CurrencyMismatchError in %s", (_name, run) => {
    expect(run).toThrow(CurrencyMismatchError);
  });

  it("is not equal, and cannot enter a double-entry ledger", () => {
    expect(a.equals(b)).toBe(false);
    const books = new DoubleEntryLedger("USD");
    expect(() =>
      books.createAccount({
        id: "x",
        name: "x",
        type: "asset",
        currency: "EUR",
      }),
    ).toThrow(/currency/i);
    books.createAccount({ id: "x", name: "x", type: "asset", currency: "USD" });
    expect(() =>
      books.post({
        lines: [
          { accountId: "x", amount: b, type: "debit" },
          { accountId: "x", amount: b, type: "credit" },
        ],
        metadata: { description: "x" },
      }),
    ).toThrow(CurrencyMismatchError);
  });
});

describe("overflow", () => {
  it("does not exist: results match plain BigInt at any size", async () => {
    const huge = fc.bigInt({ min: -(2n ** 512n), max: 2n ** 512n });
    await fc.assert(
      fc.property(
        huge,
        huge,
        fc.integer({ min: -(10 ** 9), max: 10 ** 9 }),
        (x, y, n) => {
          expect(usd(x).add(usd(y)).minor).toBe(x + y);
          expect(usd(x).subtract(usd(y)).minor).toBe(x - y);
          expect(usd(x).multiply(n).minor).toBe(x * BigInt(n));
          expect(usd(x).negate().minor).toBe(-x);
          expect(usd(x).compare(usd(y))).toBe(x < y ? -1 : x > y ? 1 : 0);
        },
      ),
    );
  });

  it("does not disturb conversion between 0 and 18 decimals", () => {
    const converter = new Converter("USD", { JPY: 100, ETH: 0.0005 });
    const amount = usd(10n ** 40n);
    expect(converter.convert(amount, "JPY").minor).toBe(10n ** 40n);
    expect(converter.convert(amount, "ETH").minor).toBe(5n * 10n ** 52n);
  });
});

describe("allocation discrepancy", () => {
  it("does not exist for any amount, sign or weights", async () => {
    await fc.assert(
      fc.property(
        minor,
        // Up to three decimals. Scientific notation is refused on purpose
        fc.array(
          fc.integer({ min: 0, max: 10 ** 9 }).map((ratio) => ratio / 1000),
          { minLength: 1, maxLength: 20 },
        ),
        (value, ratios) => {
          fc.pre(ratios.some((ratio) => ratio > 0));
          const parts = usd(value).allocate(ratios);
          expect(parts).toHaveLength(ratios.length);
          expect(parts.reduce((sum, part) => sum + part.minor, 0n)).toBe(value);
          parts.forEach((part, i) => {
            if (ratios[i] === 0) expect(part.isZero()).toBe(true);
            // Nobody owes money when a payment is divided, or the reverse
            expect(value >= 0n ? part.minor >= 0n : part.minor <= 0n).toBe(
              true,
            );
          });
        },
      ),
      { numRuns: 1000 },
    );
  });

  it("does not exist when splitting, and parts differ by one unit at most", async () => {
    await fc.assert(
      fc.property(minor, fc.integer({ min: 1, max: 200 }), (value, ways) => {
        const parts = usd(value)
          .split(ways)
          .map((part) => part.minor);
        expect(parts.reduce((sum, part) => sum + part, 0n)).toBe(value);
        const sorted = [...parts].sort((x, y) => (x < y ? -1 : x > y ? 1 : 0));
        expect(sorted[ways - 1] - sorted[0]).toBeLessThanOrEqual(1n);
      }),
    );
  });
});

describe("books that do not balance", () => {
  it("cannot be produced by any sequence of posts, voids and restores", async () => {
    const accounts = ["cash", "bank", "loan", "sales", "costs"] as const;
    const action = fc.oneof(
      {
        weight: 6,
        arbitrary: fc.record({
          kind: fc.constant("post" as const),
          lines: fc.array(
            fc.record({
              accountId: fc.constantFrom(...accounts),
              amount: fc.bigInt({ min: -5n, max: 10n ** 20n }),
              type: fc.constantFrom("debit" as const, "credit" as const),
            }),
            { maxLength: 4 },
          ),
          balance: fc.boolean(),
        }),
      },
      {
        weight: 2,
        arbitrary: fc.record({
          kind: fc.constant("void" as const),
          index: fc.nat(20),
        }),
      },
      { weight: 1, arbitrary: fc.constant({ kind: "restore" as const }) },
    );

    await fc.assert(
      fc.property(fc.array(action, { maxLength: 25 }), (actions) => {
        let books = new DoubleEntryLedger("USD");
        (
          ["asset", "asset", "liability", "revenue", "expense"] as const
        ).forEach((type, i) =>
          books.createAccount({
            id: accounts[i],
            name: accounts[i],
            type,
            currency: "USD",
          }),
        );

        for (const step of actions) {
          const count = books.getJournalEntries().length;
          try {
            if (step.kind === "restore") {
              books = DoubleEntryLedger.fromSnapshot(
                JSON.parse(JSON.stringify(books.snapshot())),
              );
            } else if (step.kind === "void") {
              const entry = books.getJournalEntries()[step.index];
              books.void(entry?.id ?? "missing", "test");
            } else {
              const lines = step.lines.map((line) => ({
                ...line,
                amount: usd(line.amount),
              }));
              const net = step.lines.reduce(
                (sum, { type, amount }) =>
                  type === "debit" ? sum + amount : sum - amount,
                0n,
              );
              if (step.balance && net !== 0n) {
                lines.push({
                  accountId: "cash",
                  amount: usd(net < 0n ? -net : net),
                  type: net < 0n ? "debit" : "credit",
                });
              }
              books.post({ lines, metadata: { description: "x" } });
            }
          } catch (error) {
            expect(step.kind).not.toBe("restore");
            expect(books.getJournalEntries()).toHaveLength(count);
            expect(error).toBeInstanceOf(Error);
          }
          expect(books.getTrialBalance().isBalanced).toBe(true);
          expect(books.verify()).toBe(true);
        }
      }),
      { numRuns: 300 },
    );
  });
});
