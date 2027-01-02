import * as fc from "fast-check";
import { describe, expect, it } from "vitest";
import {
  futureValue,
  loan,
  Money,
  money,
  pmt,
  presentValue,
  Rate,
  RoundingMode,
} from "../../src";
import { InvalidArgumentError } from "../../src/errors";

const usd = (minor: bigint) => Money.fromMinor(minor, "USD");

/** Half to even, for positive numbers. Written apart from the library. */
function divide(numerator: bigint, denominator: bigint): bigint {
  const quotient = numerator / denominator;
  const twice = 2n * (numerator % denominator);
  const up = twice > denominator || (twice === denominator && quotient % 2n === 1n);
  return up ? quotient + 1n : quotient;
}

describe("compound interest", () => {
  it("is exact where a float was a cent off", () => {
    const amount = money("10000000.00", "USD");
    const options = { rate: 0.09, years: 40, compoundingPerYear: 365 };
    expect(futureValue(amount, options).toDecimalString()).toBe("365819971.16");
  });

  it("matches whole-number arithmetic for any amount, rate and term", async () => {
    await fc.assert(
      fc.property(
        fc.bigInt({ min: 1n, max: 10n ** 24n }),
        fc.integer({ min: 1, max: 3000 }),
        fc.integer({ min: 1, max: 40 }),
        fc.constantFrom(1, 2, 4, 12, 365),
        (minor, basisPoints, years, perYear) => {
          const options = { rate: basisPoints / 10000, years, compoundingPerYear: perYear };
          const periods = BigInt(years * perYear);
          const top = BigInt(perYear * 10000 + basisPoints) ** periods;
          const bottom = BigInt(perYear * 10000) ** periods;
          expect(futureValue(usd(minor), options).minor).toBe(divide(minor * top, bottom));
          expect(presentValue(usd(minor), options).minor).toBe(divide(minor * bottom, top));
        },
      ),
      { numRuns: 150 },
    );
  }, 30_000);

  it("is precise for part of a period", () => {
    // 1.21 ^ 0.5 is 1.1, so these are exactly half a cent and a whole cent
    const half = { rate: 0.21, years: 0.5, compoundingPerYear: 1 };
    const round = (minor: bigint, rounding: RoundingMode) =>
      futureValue(usd(minor), { ...half, rounding }).minor;
    expect(round(5n, RoundingMode.HALF_EVEN)).toBe(6n);
    expect(round(15n, RoundingMode.HALF_EVEN)).toBe(16n);
    expect(round(15n, RoundingMode.HALF_UP)).toBe(17n);
    expect(round(15n, RoundingMode.HALF_DOWN)).toBe(16n);
    expect(round(-15n, RoundingMode.HALF_UP)).toBe(-17n);
    expect(round(10n, RoundingMode.CEIL)).toBe(11n);
    expect(round(10n, RoundingMode.FLOOR)).toBe(11n);
    expect(presentValue(usd(11n * 10n ** 30n), half).minor).toBe(10n ** 31n);
    // √2 to 40 digits, and its inverse
    const two = { rate: 1, years: 0.5, compoundingPerYear: 1 };
    expect(futureValue(usd(10n ** 40n), two).minor).toBe(
      14142135623730950488016887242096980785697n,
    );
    expect(presentValue(usd(10n ** 40n), two).minor).toBe(
      7071067811865475244008443621048490392848n,
    );
  });

  it("handles shrinking amounts, negative terms and no interest", () => {
    const amount = money("1000.00", "USD");
    const at = (rate: number, years: number) =>
      futureValue(amount, { rate, years, compoundingPerYear: 1 }).toDecimalString();
    expect(at(-0.5, 2)).toBe("250.00");
    expect(at(-0.99, 0.5)).toBe("100.00");
    expect(at(0.25, -2)).toBe("640.00");
    expect(at(0, 5)).toBe("1000.00");
    expect(at(0.05, 0)).toBe("1000.00");
    expect(at(99, 1.5)).toBe("1000000.00");
  });

  it("stays fast when an exact power would be huge", () => {
    const amount = money("1000000.00", "USD");
    const start = performance.now();
    // Nearly continuous interest. Checked with 60-digit decimals
    const nearly = futureValue(amount, { rate: 0.07, years: 100, compoundingPerYear: 1e8 });
    expect(nearly.toDecimalString()).toBe("1096633155.74");
    expect(futureValue(amount, { rate: 1e-300, years: 1e6 }).equals(amount)).toBe(true);
    expect(performance.now() - start).toBeLessThan(1000);
  });
});

describe("loan payments", () => {
  it("are exact for amounts of any size", async () => {
    await fc.assert(
      fc.property(
        fc.bigInt({ min: 1000n, max: 10n ** 24n }),
        fc.integer({ min: 1, max: 3000 }),
        fc.integer({ min: 1, max: 360 }),
        (minor, basisPoints, periods) => {
          const payment = pmt({ principal: usd(minor), annualRate: basisPoints / 10000, periods });
          // P × i × (1 + i)^n / ((1 + i)^n - 1), with i = basis points / 120000
          const top = BigInt(120000 + basisPoints) ** BigInt(periods);
          const bottom = 120000n ** BigInt(periods);
          if (periods === 1) return; // The only payment also repays the rest
          expect(payment.minor).toBe(
            divide(minor * BigInt(basisPoints) * top, 120000n * (top - bottom)),
          );
        },
      ),
      { numRuns: 150 },
    );
  }, 30_000);

  it("work for a rate close to nothing over a long term", () => {
    const schedule = loan({ principal: money("5000.00", "USD"), annualRate: 1e-300, periods: 5000 });
    expect(schedule[0].payment.toDecimalString()).toBe("1.00");
    expect(schedule[4999].balance.isZero()).toBe(true);
  });
});

describe("Rate", () => {
  it.each(["7,25", "1,000", "1 000", "0x10", "5-6", "1.2.3", "7.25% 1", "5\u0665", "", "%", "."])(
    "refuses %j instead of reading the first digits",
    (text) => {
      expect(() => Rate.percent(text)).toThrow(InvalidArgumentError);
      expect(() => Rate.decimal(text)).toThrow(InvalidArgumentError);
    },
  );

  it.each([
    ["7.25", 7.25],
    ["7.25%", 7.25],
    [" 7.25 % ", 7.25],
    ["-0.5", -0.5],
    ["+3", 3],
    [".5", 0.5],
    ["5.", 5],
    ["1e-2", 0.01],
    ["5 per year", 5],
  ])("still reads %j", (text, expected) => {
    expect(Rate.percent(text).toPercent()).toBe(expected);
  });

  it("multiplies and divides decimals exactly", () => {
    expect(Rate.percent(5).multiply(1.1).toString()).toBe("5.5%");
    expect(Rate.percent(6).divide(1.2).equals(Rate.percent(5))).toBe(true);
    for (let percent = 1; percent < 100; percent++) {
      for (let factor = 1; factor < 100; factor++) {
        const product = Rate.percent(percent).multiply(factor / 100);
        const expected = Rate.percent(Number(`${percent * factor}e-2`));
        expect(product.equals(expected), `${percent}% × ${factor / 100}`).toBe(true);
      }
    }
  });

  it("rounds the last decimal instead of cutting it off", () => {
    expect(Rate.percent(200).divide(3).equals(Rate.decimal("0.666666666666666667"))).toBe(false);
    expect(Rate.decimal(2).divide(3).multiply(3).equals(Rate.decimal(2))).toBe(false);
    expect(Rate.decimal(2).divide(3).multiply(3).toDecimal()).toBe(2);
  });

  it.each([NaN, Infinity, -Infinity])("refuses a factor of %s", (factor) => {
    const rate = Rate.percent(5);
    expect(() => rate.multiply(factor)).toThrow(InvalidArgumentError);
    expect(() => rate.divide(factor)).toThrow(InvalidArgumentError);
    expect(() => rate.periodic(factor)).toThrow(InvalidArgumentError);
  });

  it("refuses to divide by zero", () => {
    expect(() => Rate.percent(5).divide(0)).toThrow(InvalidArgumentError);
    expect(() => Rate.percent(5).periodic(0)).toThrow(InvalidArgumentError);
  });
});
