import { describe, it, expect } from "vitest";
import * as fc from "fast-check";
import {
  futureValue,
  interestOnlyPayment,
  irr,
  loan,
  Money,
  npv,
  pmt,
  presentValue,
  Rate,
  remainingBalance,
  roi,
  RoundingMode,
  simpleInterest,
  simpleInterestTotal,
  straightLineDepreciation,
} from "../../src";
import { divideWithRounding } from "../../src/rounding";
import { CurrencyMismatchError, InvalidArgumentError } from "../../src/errors";
import { EUR, USD } from "../../src/currency/iso4217";

const usd = (minor: bigint | number) => Money.fromMinor(minor, USD);
const modes = fc.constantFrom(...Object.values(RoundingMode));

describe("interest is not nudged by binary residue", () => {
  it("simple interest rounds an exact half cent to even", () => {
    // 5% for 3 years on $1,000.30 is $150.045
    const options = { rate: Rate.percent(5), years: 3 };
    expect(simpleInterest(usd(100030), options).minor).toBe(15004n);
  });

  it("simple interest matches exact integer arithmetic", async () => {
    await fc.assert(
      fc.property(
        fc.bigInt({ min: 0n, max: 10n ** 11n }),
        fc.integer({ min: 1, max: 3000 }),
        fc.integer({ min: 1, max: 40 }),
        modes,
        (minor, basisPoints, years, rounding) => {
          const rate = Rate.percent(basisPoints / 100);
          expect(simpleInterest(usd(minor), { rate, years, rounding }).minor).toBe(
            divideWithRounding(
              minor * BigInt(basisPoints) * BigInt(years),
              10_000n,
              rounding,
            ),
          );
        },
      ),
      { numRuns: 1000 },
    );
  });

  it("the simple interest total is always principal plus interest", async () => {
    await fc.assert(
      fc.property(
        fc.bigInt({ min: 0n, max: 10n ** 11n }),
        fc.integer({ min: 1, max: 3000 }),
        fc.double({ min: 0.01, max: 30, noNaN: true }),
        modes,
        (minor, basisPoints, years, rounding) => {
          const options = { rate: Rate.percent(basisPoints / 100), years, rounding };
          const interest = simpleInterest(usd(minor), options);
          expect(simpleInterestTotal(usd(minor), options).minor).toBe(
            minor + interest.minor,
          );
        },
      ),
    );
  });

  it("simple interest accepts one day at one basis point", () => {
    const rate = Rate.percent(0.01);
    expect(simpleInterest(usd(100_000_000), { rate, years: 1 / 365 }).minor).toBe(27n);
  });

  it("interest-only payments match exact integer arithmetic", async () => {
    await fc.assert(
      fc.property(
        fc.bigInt({ min: 0n, max: 10n ** 11n }),
        fc.integer({ min: 0, max: 3000 }),
        modes,
        (minor, basisPoints, rounding) => {
          expect(
            interestOnlyPayment({
              principal: usd(minor),
              annualRate: basisPoints / 10_000,
              rounding,
            }).minor,
          ).toBe(divideWithRounding(minor * BigInt(basisPoints), 120_000n, rounding));
        },
      ),
      { numRuns: 1000 },
    );
  });

  it("compound growth rounds an exact half cent to even", () => {
    // $10.50 at 10% for 2 years is $12.705
    const options = { rate: 0.1, years: 2, compoundingPerYear: 1 };
    expect(futureValue(usd(1050), options).minor).toBe(1270n);
  });

  it.each([
    { rate: NaN, years: 1 },
    { rate: 0.1, years: Infinity },
    { rate: -13, years: 1 },
    { rate: 10, years: 1e6 },
  ])("compound functions reject %o", (options) => {
    expect(() => futureValue(usd(100), options)).toThrow(InvalidArgumentError);
    expect(() => presentValue(usd(100), options)).toThrow(InvalidArgumentError);
  });
});

describe("loan schedules", () => {
  it("never charges a negative payment and always repays the principal", async () => {
    await fc.assert(
      fc.property(
        fc.integer({ min: 1, max: 5_000_000 }),
        fc.integer({ min: 0, max: 3000 }),
        fc.integer({ min: 1, max: 480 }),
        modes,
        (minor, basisPoints, periods, rounding) => {
          const schedule = loan({
            principal: usd(minor),
            annualRate: basisPoints / 10_000,
            periods,
            rounding,
          });
          expect(schedule).toHaveLength(periods);
          let balance = BigInt(minor);
          for (const row of schedule) {
            expect(row.payment.isNegative()).toBe(false);
            expect(row.payment.minor).toBe(row.principal.minor + row.interest.minor);
            balance -= row.principal.minor;
            expect(row.balance.minor).toBe(balance);
          }
          expect(balance).toBe(0n);
        },
      ),
      { numRuns: 150 },
    );
  });

  it("stops charging once rounding has paid the loan off early", () => {
    // $100 over 360 periods rounds up to 28 cents, which clears it in 358
    const schedule = loan({ principal: usd(10_000), annualRate: 0, periods: 360 });
    expect(schedule.slice(356).map((row) => row.payment.minor)).toEqual([28n, 4n, 0n, 0n]);
  });

  it("the remaining balance follows the schedule after an early payoff", () => {
    const terms = { principal: usd(10_000), annualRate: 0 };
    const schedule = loan({ ...terms, periods: 360 });
    for (const paymentsMade of [357, 358, 359, 360]) {
      expect(
        remainingBalance({ ...terms, totalPeriods: 360, paymentsMade }).minor,
      ).toBe(schedule[paymentsMade - 1].balance.minor);
    }
  });

  it("keeps the payment accurate at extreme rates and terms", () => {
    const principal = usd(10_000_000);
    expect(pmt({ principal, annualRate: 1e-9, periods: 12 }).minor).toBe(833333n);
    expect(pmt({ principal, annualRate: 5, periods: 2500 }).minor).toBe(4166667n);
  });

  it.each([
    { periods: 0 },
    { periods: 2.5 },
    { periods: -1 },
    { annualRate: NaN },
    { annualRate: -12 },
    { periodsPerYear: 0 },
  ])("rejects %o", (override) => {
    const options = { principal: usd(1000), annualRate: 0.05, periods: 12, ...override };
    expect(() => loan(options)).toThrow(InvalidArgumentError);
    expect(() => pmt(options)).toThrow(InvalidArgumentError);
  });
});

describe("npv", () => {
  it("rounds the total once", () => {
    // 360 payments of $1.00 at 0.4%: the exact value is 19059.768 cents
    const flows = [usd(0), ...Array(360).fill(usd(100))];
    expect(npv(0.004, flows).minor).toBe(19060n);
  });

  it.each([-1, -1.5, NaN])("rejects the rate %s", (rate) => {
    expect(() => npv(rate, [usd(-100), usd(110)])).toThrow(InvalidArgumentError);
  });

  it("rejects mixed currencies", () => {
    const flows = [usd(-100), Money.fromMinor(110, EUR)];
    expect(() => npv(0.1, flows)).toThrow(CurrencyMismatchError);
  });
});

describe("irr", () => {
  it("recovers the rate that produced the cash flows", async () => {
    await fc.assert(
      fc.property(
        fc.integer({ min: -99, max: 1000 }),
        fc.integer({ min: 1, max: 8 }),
        (percent, periods) => {
          const rate = percent / 100;
          const paid = 1e12;
          const received = BigInt(Math.round(paid * (1 + rate) ** periods));
          fc.pre(received > 10_000n);
          const flows = [
            usd(-paid),
            ...Array(periods - 1).fill(usd(0)),
            usd(received),
          ];
          expect(irr(flows)).toBeCloseTo(rate, 5);
        },
      ),
    );
  });

  it("solves the long schedules and steep losses Newton alone cannot", () => {
    const mortgage = [usd(-100_000), ...Array(360).fill(usd(600))];
    expect(irr(mortgage)).toBeCloseTo(0.0050058, 6);
    expect(npv(irr(mortgage), mortgage).minor).toBe(0n);
    expect(irr([usd(-100_000), usd(500)])).toBeCloseTo(-0.995, 6);
  });

  it("rejects mixed currencies, one-sided cash flows and a bad guess", () => {
    expect(() => irr([usd(-100), Money.fromMinor(110, EUR)])).toThrow(CurrencyMismatchError);
    expect(() => irr([usd(-100), usd(-5)])).toThrow(InvalidArgumentError);
    expect(() => irr([])).toThrow(InvalidArgumentError);
    expect(() => irr([usd(-100), usd(110)], -1)).toThrow(InvalidArgumentError);
  });
});

describe("other inputs", () => {
  it("roi rejects an initial value of zero or less", () => {
    expect(() => roi(usd(0), usd(100))).toThrow(InvalidArgumentError);
    expect(() => roi(usd(-1), usd(100))).toThrow(InvalidArgumentError);
  });

  it("depreciation gives a book value part way through a year", () => {
    const asset = straightLineDepreciation({
      cost: usd(100_000),
      salvageValue: usd(0),
      usefulLife: 3,
    });
    expect(asset.bookValueAtYear(1.5).minor).toBe(50_000n);
    expect(() => asset.bookValueAtYear(NaN)).toThrow(InvalidArgumentError);
  });

  it("every hundredth of a percent survives a trip through Rate", () => {
    for (let i = 0; i <= 5000; i++) {
      expect(Rate.percent(i / 100).toPercent()).toBe(i / 100);
    }
    expect(Rate.percent(7).toString()).toBe("7%");
    expect(() => Rate.percent("abc")).toThrow(InvalidArgumentError);
    expect(() => Rate.decimal(NaN)).toThrow(InvalidArgumentError);
  });
});
