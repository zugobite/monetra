import * as fc from "fast-check";
import { describe, expect, it } from "vitest";
import {
  allocateTransactionPrice,
  CurrencyMismatchError,
  decliningBalanceDepreciation,
  InvalidArgumentError,
  Money,
  money,
  recognitionSchedule,
  sumOfYearsDigitsDepreciation,
  unitsOfProductionDepreciation,
} from "../../src";

const usd = (amount: string) => money(amount, "USD");
const utc = (text: string) => new Date(`${text}T00:00:00.000Z`);
const text = (rows: Money[]) => rows.map((row) => row.toDecimalString());

describe("allocateTransactionPrice", () => {
  // Example 33 of ASC 606 divides $100 over products of 50, 25 and 75 like this
  it("matches the worked example in the standard", () => {
    const result = allocateTransactionPrice(usd("100.00"), [
      { id: "A", standalonePrice: usd("50.00") },
      { id: "B", standalonePrice: usd("25.00") },
      { id: "C", standalonePrice: usd("75.00") },
    ]);
    expect(result.map(({ id }) => id)).toEqual(["A", "B", "C"]);
    expect(text(result.map((r) => r.allocatedPrice))).toEqual([
      "33.33",
      "16.67",
      "50.00",
    ]);
  });

  it("always adds up, for prices of any size", async () => {
    await fc.assert(
      fc.property(
        fc.bigInt({ min: 0n, max: 10n ** 30n }),
        fc.array(fc.bigInt({ min: 0n, max: 10n ** 30n }), {
          minLength: 1,
          maxLength: 8,
        }),
        (price, standalone) => {
          fc.pre(standalone.some((value) => value > 0n));
          const parts = allocateTransactionPrice(
            Money.fromMinor(price, "USD"),
            standalone.map((value, i) => ({
              id: String(i),
              standalonePrice: Money.fromMinor(value, "USD"),
            })),
          );
          expect(
            parts.reduce((sum, p) => sum + p.allocatedPrice.minor, 0n),
          ).toBe(price);
        },
      ),
    );
  });

  it("refuses input it cannot divide", () => {
    const one = { id: "A", standalonePrice: usd("1.00") };
    const allocate = (price: Money, list: any[]) => () =>
      allocateTransactionPrice(price, list);
    expect(allocate(usd("-1.00"), [one])).toThrow(/negative/);
    expect(allocate(usd("1.00"), [])).toThrow(InvalidArgumentError);
    expect(
      allocate(usd("1.00"), [{ id: "A", standalonePrice: usd("0.00") }]),
    ).toThrow(/standalone/);
    expect(
      allocate(usd("1.00"), [one, { id: "B", standalonePrice: usd("-1.00") }]),
    ).toThrow(/negative/);
    expect(allocate(usd("1.00"), [one, one])).toThrow(/unique/);
    expect(allocate(money("1.00", "EUR"), [one])).toThrow(
      CurrencyMismatchError,
    );
  });
});

describe("recognitionSchedule", () => {
  it("spreads a year by the days of each month", () => {
    const rows = recognitionSchedule({
      amount: usd("1200.00"),
      serviceStart: utc("2024-01-01"),
      serviceEnd: utc("2024-12-31"),
    });
    expect(rows).toHaveLength(12);
    // 31, 29 and 31 of 366 days
    expect(text(rows.slice(0, 3).map((r) => r.amount))).toEqual([
      "101.64",
      "95.08",
      "101.64",
    ]);
    expect(rows[1].end).toEqual(utc("2024-02-29"));
    expect(rows[11].deferred.isZero()).toBe(true);
    expect(rows[11].recognized.format()).toBe("$1,200.00");
  });

  it("counts part months, and both the first and last day", () => {
    const rows = recognitionSchedule({
      amount: usd("100.00"),
      serviceStart: new Date("2024-01-31T18:00:00Z"),
      serviceEnd: utc("2024-02-09"),
    });
    expect(rows.map((r) => [r.start, r.end])).toEqual([
      [utc("2024-01-31"), utc("2024-01-31")],
      [utc("2024-02-01"), utc("2024-02-09")],
    ]);
    expect(text(rows.map((r) => r.amount))).toEqual(["10.00", "90.00"]);
    expect(text(rows.map((r) => r.deferred))).toEqual(["90.00", "0.00"]);
  });

  it("always adds up, without gaps between the periods", async () => {
    await fc.assert(
      fc.property(
        fc.bigInt({ min: 0n, max: 10n ** 20n }),
        fc.integer({ min: 0, max: 40_000 }),
        fc.integer({ min: 0, max: 2_000 }),
        (amount, start, length) => {
          const rows = recognitionSchedule({
            amount: Money.fromMinor(amount, "USD"),
            serviceStart: new Date(start * 86_400_000),
            serviceEnd: new Date((start + length) * 86_400_000),
          });
          expect(rows.reduce((sum, r) => sum + r.amount.minor, 0n)).toBe(
            amount,
          );
          let days = 0;
          rows.forEach((row, i) => {
            days += (+row.end - +row.start) / 86_400_000 + 1;
            expect(row.amount.isNegative()).toBe(false);
            expect(row.start.getUTCMonth()).toBe(row.end.getUTCMonth());
            if (i > 0) expect(+row.start - +rows[i - 1].end).toBe(86_400_000);
          });
          expect(days).toBe(length + 1);
        },
      ),
    );
  });

  it("refuses invalid input", () => {
    const good = {
      amount: usd("1.00"),
      serviceStart: utc("2024-01-02"),
      serviceEnd: utc("2024-01-02"),
    };
    expect(recognitionSchedule(good)).toHaveLength(1);
    expect(() =>
      recognitionSchedule({ ...good, amount: usd("-1.00") }),
    ).toThrow(/negative/);
    expect(() =>
      recognitionSchedule({ ...good, serviceEnd: utc("2024-01-01") }),
    ).toThrow(/before it starts/);
    expect(() =>
      recognitionSchedule({ ...good, serviceEnd: new Date("x") }),
    ).toThrow(/valid dates/);
    expect(() =>
      recognitionSchedule({ ...good, serviceStart: "2024-01-02" as any }),
    ).toThrow(/valid dates/);
  });
});

describe("accelerated depreciation", () => {
  const asset = {
    cost: usd("10000.00"),
    salvageValue: usd("1000.00"),
    usefulLife: 5,
  };
  const of = (rows: { depreciation: Money }[]) =>
    text(rows.map((r) => r.depreciation));

  it("matches the textbook double-declining schedule", () => {
    const rows = decliningBalanceDepreciation(asset);
    expect(of(rows)).toEqual([
      "4000.00",
      "2400.00",
      "1440.00",
      "864.00",
      "296.00",
    ]);
    expect(text(rows.map((r) => r.bookValue))).toEqual([
      "6000.00",
      "3600.00",
      "2160.00",
      "1296.00",
      "1000.00",
    ]);
    expect(rows.map((r) => r.period)).toEqual([1, 2, 3, 4, 5]);
  });

  it("switches to straight-line once that is larger, unless told not to", () => {
    const noSalvage = { ...asset, salvageValue: usd("0.00") };
    expect(of(decliningBalanceDepreciation(noSalvage))).toEqual([
      "4000.00",
      "2400.00",
      "1440.00",
      "1080.00",
      "1080.00",
    ]);
    const pure = decliningBalanceDepreciation({
      ...noSalvage,
      switchToStraightLine: false,
    });
    expect(of(pure)).toEqual([
      "4000.00",
      "2400.00",
      "1440.00",
      "864.00",
      "518.40",
    ]);
    expect(pure[4].bookValue.format()).toBe("$777.60");
  });

  it("supports other factors", () => {
    expect(of(decliningBalanceDepreciation({ ...asset, factor: 1.5 }))[0]).toBe(
      "3000.00",
    );
    for (const factor of [0, -1, NaN, Infinity]) {
      expect(() => decliningBalanceDepreciation({ ...asset, factor })).toThrow(
        /Factor/,
      );
    }
  });

  it("matches the textbook sum-of-the-years'-digits schedule", () => {
    expect(of(sumOfYearsDigitsDepreciation(asset))).toEqual([
      "3000.00",
      "2400.00",
      "1800.00",
      "1200.00",
      "600.00",
    ]);
  });

  it("follows the units produced, and stops at the salvage value", () => {
    const rows = unitsOfProductionDepreciation({
      ...asset,
      totalUnits: 90_000,
      unitsPerPeriod: [20_000, 0, 50_000.5, 30_000, 10],
    });
    expect(of(rows)).toEqual(["2000.00", "0.00", "5000.05", "1999.95", "0.00"]);
    expect(rows[4].bookValue.format()).toBe("$1,000.00");
    expect(rows.map((r) => r.period)).toEqual([1, 2, 3, 4, 5]);
    const run = (totalUnits: number, unitsPerPeriod: number[]) => () =>
      unitsOfProductionDepreciation({ ...asset, totalUnits, unitsPerPeriod });
    expect(run(0, [1])).toThrow(/Total units/);
    expect(run(NaN, [1])).toThrow(/Total units/);
    expect(run(1, [-1])).toThrow(/negative/);
    expect(run(1, [Infinity])).toThrow(/negative/);
  });

  it("always ends exactly at the salvage value and never goes below", async () => {
    const value = fc.bigInt({ min: 0n, max: 10n ** 15n });
    await fc.assert(
      fc.property(
        value,
        value,
        fc.integer({ min: 1, max: 40 }),
        fc.double({ min: 0.1, max: 50, noNaN: true }),
        (a, b, usefulLife, factor) => {
          const [low, high] = a < b ? [a, b] : [b, a];
          const input = {
            cost: Money.fromMinor(high, "USD"),
            salvageValue: Money.fromMinor(low, "USD"),
            usefulLife,
          };
          for (const rows of [
            decliningBalanceDepreciation({ ...input, factor }),
            sumOfYearsDigitsDepreciation(input),
          ]) {
            expect(rows).toHaveLength(usefulLife);
            expect(rows[usefulLife - 1].bookValue.minor).toBe(low);
            for (const row of rows) {
              expect(row.depreciation.isNegative()).toBe(false);
              expect(row.bookValue.minor >= low).toBe(true);
            }
          }
        },
      ),
    );
  });

  it("refuses invalid assets", () => {
    for (const method of [
      decliningBalanceDepreciation,
      sumOfYearsDigitsDepreciation,
    ]) {
      expect(() => method({ ...asset, usefulLife: 2.5 })).toThrow(
        /whole number/,
      );
      expect(() => method({ ...asset, usefulLife: 0 })).toThrow(/whole number/);
      expect(() => method({ ...asset, salvageValue: usd("10000.01") })).toThrow(
        /Salvage/,
      );
      expect(() => method({ ...asset, salvageValue: usd("-1.00") })).toThrow(
        /Salvage/,
      );
      expect(() =>
        method({ ...asset, salvageValue: money("1.00", "EUR") }),
      ).toThrow(CurrencyMismatchError);
    }
  });
});
