import { describe, it, expect } from "vitest";
import {
  npv,
  irr,
  roi,
  currentYield,
  holdingPeriodReturn,
  paybackPeriod,
  paybackPeriodUneven,
} from "../../src/financial/investment";
import { Money } from "../../src/money/Money";
import { USD, EUR } from "../../src/currency/iso4217";
import { CurrencyMismatchError } from "../../src/errors/CurrencyMismatchError";
import { InvalidArgumentError } from "../../src/errors/InvalidArgumentError";

describe("Financial - Investment", () => {
  it("should calculate ROI", () => {
    const initial = Money.fromMajor("1000.00", USD);
    const final = Money.fromMajor("1150.00", USD);
    expect(roi(initial, final)).toBe(0.15);
  });

  it("should calculate negative ROI", () => {
    const initial = Money.fromMajor("1000.00", USD);
    const final = Money.fromMajor("800.00", USD);
    expect(roi(initial, final)).toBe(-0.2);
  });

  it("should calculate zero ROI", () => {
    const initial = Money.fromMajor("1000.00", USD);
    const final = Money.fromMajor("1000.00", USD);
    expect(roi(initial, final)).toBe(0);
  });

  it("should throw error for currency mismatch in ROI", () => {
    const initial = Money.fromMajor("1000.00", USD);
    const final = Money.fromMajor("1150.00", EUR);

    try {
      roi(initial, final);
      expect.unreachable();
    } catch (error) {
      expect(error).toBeInstanceOf(CurrencyMismatchError);
      const err = error as CurrencyMismatchError;
      // This function defines the order explicitly: expected = initial, received = final
      expect(err.expected).toBe("USD");
      expect(err.received).toBe("EUR");
    }
  });

  it("should calculate NPV", () => {
    const cashFlows = [
      Money.fromMajor("-1000.00", USD), // Initial investment
      Money.fromMajor("200.00", USD),
      Money.fromMajor("300.00", USD),
      Money.fromMajor("500.00", USD),
      Money.fromMajor("500.00", USD),
    ];

    const result = npv(0.1, cashFlows); // 10% discount rate

    // -1000 + 200/1.1 + 300/1.21 + 500/1.331 + 500/1.4641
    // -1000 + 181.82 + 247.93 + 375.66 + 341.51 = 146.92
    expect(result.format()).toBe("$146.92");
  });

  it("should throw error for empty cash flows in NPV", () => {
    expect(() => npv(0.1, [])).toThrow(/At least one cash flow required/);
  });

  it("should calculate IRR", () => {
    const cashFlows = [
      Money.fromMajor("-1000.00", USD),
      Money.fromMajor("500.00", USD),
      Money.fromMajor("500.00", USD),
      Money.fromMajor("500.00", USD),
    ];

    const rate = irr(cashFlows);
    // Approx 23.38%
    expect(rate).toBeCloseTo(0.23375, 4);

    // Returned rate should approximately zero out NPV
    const values = cashFlows.map((cf) => Number(cf.minor));
    const npvAt = (r: number) =>
      values.reduce((sum, v, i) => sum + v / Math.pow(1 + r, i), 0);
    expect(npvAt(rate)).toBeCloseTo(0, 2);
  });

  it("should throw when IRR does not converge", () => {
    // All-positive cash flows cannot have a valid IRR (no sign change)
    const cashFlows = [
      Money.fromMajor("100.00", USD),
      Money.fromMajor("100.00", USD),
      Money.fromMajor("100.00", USD),
    ];

    expect(() => irr(cashFlows, 0.1)).toThrow(
      /IRR calculation did not converge/,
    );
  });

  it("should calculate current yield for bond at par", () => {
    const coupon = Money.fromMajor("50.00", USD);
    const price = Money.fromMajor("1000.00", USD);
    expect(currentYield(coupon, price)).toBe(0.05);
  });

  it("should calculate current yield for bond at premium", () => {
    const coupon = Money.fromMajor("50.00", USD);
    const price = Money.fromMajor("1100.00", USD);
    expect(currentYield(coupon, price)).toBeCloseTo(0.04545, 5);
  });

  it("should calculate current yield for bond at discount", () => {
    const coupon = Money.fromMajor("50.00", USD);
    const price = Money.fromMajor("900.00", USD);
    expect(currentYield(coupon, price)).toBeCloseTo(0.05556, 5);
  });

  it("should throw error for currency mismatch in current yield", () => {
    const coupon = Money.fromMajor("50.00", USD);
    const price = Money.fromMajor("1000.00", EUR);
    expect(() => currentYield(coupon, price)).toThrow(/Currency mismatch/);
  });

  it("should throw error for zero price in current yield", () => {
    const coupon = Money.fromMajor("50.00", USD);
    const price = Money.fromMajor("0.00", USD);
    expect(() => currentYield(coupon, price)).toThrow(
      /Current price must be positive/,
    );
  });

  it("should throw error for negative price in current yield", () => {
    const coupon = Money.fromMajor("50.00", USD);
    const price = Money.fromMajor("-1000.00", USD);
    expect(() => currentYield(coupon, price)).toThrow(
      /Current price must be positive/,
    );
  });

  describe("holdingPeriodReturn", () => {
    it("should calculate a gain as a decimal return", () => {
      // (1120 - 1000) / 1000 = 0.12
      const result = holdingPeriodReturn({
        beginningValue: Money.fromMajor("1000.00", USD),
        endingValue: Money.fromMajor("1120.00", USD),
      });
      expect(result).toBe(0.12);
    });

    it("should calculate a loss as a negative return", () => {
      // (800 - 1000) / 1000 = -0.20
      const result = holdingPeriodReturn({
        beginningValue: Money.fromMajor("1000.00", USD),
        endingValue: Money.fromMajor("800.00", USD),
      });
      expect(result).toBe(-0.2);
    });

    it("should include income such as dividends in the return", () => {
      // (1100 - 1000 + 50) / 1000 = 0.15
      const result = holdingPeriodReturn({
        beginningValue: Money.fromMajor("1000.00", USD),
        endingValue: Money.fromMajor("1100.00", USD),
        income: Money.fromMajor("50.00", USD),
      });
      expect(result).toBe(0.15);
    });

    it("should keep a loss negative when income does not cover the price decline", () => {
      // (900 - 1000 + 40) / 1000 = -0.06
      const result = holdingPeriodReturn({
        beginningValue: Money.fromMajor("1000.00", USD),
        endingValue: Money.fromMajor("900.00", USD),
        income: Money.fromMajor("40.00", USD),
      });
      expect(result).toBe(-0.06);
    });

    it("should treat omitted income as zero", () => {
      const beginningValue = Money.fromMajor("1000.00", USD);
      const endingValue = Money.fromMajor("1120.00", USD);

      expect(holdingPeriodReturn({ beginningValue, endingValue })).toBe(
        holdingPeriodReturn({
          beginningValue,
          endingValue,
          income: Money.zero(USD),
        }),
      );
    });

    it("should calculate a break-even return of zero", () => {
      const result = holdingPeriodReturn({
        beginningValue: Money.fromMajor("1000.00", USD),
        endingValue: Money.fromMajor("1000.00", USD),
      });
      expect(result).toBe(0);
    });

    it("should throw when ending value uses a different currency", () => {
      expect(() =>
        holdingPeriodReturn({
          beginningValue: Money.fromMajor("1000.00", USD),
          endingValue: Money.fromMajor("1120.00", EUR),
        }),
      ).toThrow(CurrencyMismatchError);
    });

    it("should throw when income uses a different currency", () => {
      expect(() =>
        holdingPeriodReturn({
          beginningValue: Money.fromMajor("1000.00", USD),
          endingValue: Money.fromMajor("1120.00", USD),
          income: Money.fromMajor("20.00", EUR),
        }),
      ).toThrow(CurrencyMismatchError);
    });

    it("should throw when the beginning value is zero", () => {
      expect(() =>
        holdingPeriodReturn({
          beginningValue: Money.zero(USD),
          endingValue: Money.fromMajor("100.00", USD),
        }),
      ).toThrow(InvalidArgumentError);
    });

    it("should throw when the beginning value is negative", () => {
      expect(() =>
        holdingPeriodReturn({
          beginningValue: Money.fromMajor("-1000.00", USD),
          endingValue: Money.fromMajor("100.00", USD),
        }),
      ).toThrow(/Beginning value must be positive/);
    });
  });

  describe("paybackPeriod", () => {
    it("should recover a uniform investment in a whole number of periods", () => {
      // $100,000 / $25,000 per year = 4 years
      const investment = Money.fromMajor("100000.00", USD);
      const annual = Money.fromMajor("25000.00", USD);
      expect(paybackPeriod(investment, annual)).toBe(4);
    });

    it("should return a fractional period for uniform cash flows", () => {
      // $42,000 / $12,000 = 3.5 years
      const investment = Money.fromMajor("42000.00", USD);
      const annual = Money.fromMajor("12000.00", USD);
      expect(paybackPeriod(investment, annual)).toBe(3.5);
    });

    it("should divide minor units so cents stay in the ratio", () => {
      // 10000 cents / 3333 cents
      const investment = Money.fromMajor("100.00", USD);
      const annual = Money.fromMajor("33.33", USD);
      expect(paybackPeriod(investment, annual)).toBeCloseTo(10000 / 3333, 10);
    });

    it("should accept matching non-USD currencies", () => {
      const investment = Money.fromMajor("1000.00", EUR);
      const annual = Money.fromMajor("250.00", EUR);
      expect(paybackPeriod(investment, annual)).toBe(4);
    });

    it("should throw when currencies differ", () => {
      const investment = Money.fromMajor("1000.00", USD);
      const annual = Money.fromMajor("250.00", EUR);

      try {
        paybackPeriod(investment, annual);
        expect.unreachable();
      } catch (error) {
        expect(error).toBeInstanceOf(CurrencyMismatchError);
        const err = error as CurrencyMismatchError;
        expect(err.expected).toBe("USD");
        expect(err.received).toBe("EUR");
      }
    });

    it("should throw when the periodic cash flow never recovers the investment", () => {
      const investment = Money.fromMajor("1000.00", USD);
      const zero = Money.fromMajor("0.00", USD);
      const outflow = Money.fromMajor("-100.00", USD);

      expect(() => paybackPeriod(investment, zero)).toThrow(
        InvalidArgumentError,
      );
      expect(() => paybackPeriod(investment, zero)).toThrow(
        /Investment is never recovered/,
      );
      expect(() => paybackPeriod(investment, outflow)).toThrow(
        /Investment is never recovered/,
      );
    });

    it("should throw when the initial investment is not positive", () => {
      const annual = Money.fromMajor("250.00", USD);
      const zero = Money.fromMajor("0.00", USD);
      const negative = Money.fromMajor("-1000.00", USD);

      expect(() => paybackPeriod(zero, annual)).toThrow(
        /Initial investment must be positive/,
      );
      expect(() => paybackPeriod(negative, annual)).toThrow(
        /Initial investment must be positive/,
      );
    });
  });

  describe("paybackPeriodUneven", () => {
    it("should interpolate a fractional period for uneven cash flows", () => {
      // Cumulative: 2,000 + 3,000 + 4,000 = 9,000; 1,000 / 5,000 = 0.2 → 3.2
      const investment = Money.fromMajor("10000.00", USD);
      const cashFlows = [
        Money.fromMajor("2000.00", USD),
        Money.fromMajor("3000.00", USD),
        Money.fromMajor("4000.00", USD),
        Money.fromMajor("5000.00", USD),
      ];
      expect(paybackPeriodUneven(investment, cashFlows)).toBeCloseTo(3.2, 10);
    });

    it("should match the standard 2.6-year project example", () => {
      // Cumulative after year 2 is 35,000; 15,000 / 25,000 = 0.6 → 2.6
      const investment = Money.fromMajor("50000.00", USD);
      const cashFlows = [
        Money.fromMajor("15000.00", USD),
        Money.fromMajor("20000.00", USD),
        Money.fromMajor("25000.00", USD),
      ];
      expect(paybackPeriodUneven(investment, cashFlows)).toBeCloseTo(2.6, 10);
    });

    it("should return a whole number when recovery lands on a period boundary", () => {
      const investment = Money.fromMajor("8000.00", USD);
      const cashFlows = [
        Money.fromMajor("3000.00", USD),
        Money.fromMajor("5000.00", USD),
      ];
      expect(paybackPeriodUneven(investment, cashFlows)).toBe(2);
    });

    it("should recover inside the first period", () => {
      const investment = Money.fromMajor("1000.00", USD);
      const cashFlows = [Money.fromMajor("4000.00", USD)];
      expect(paybackPeriodUneven(investment, cashFlows)).toBe(0.25);
    });

    it("should ignore cash flows after the investment is recovered", () => {
      const investment = Money.fromMajor("100.00", USD);
      const recovered = [
        Money.fromMajor("60.00", USD),
        Money.fromMajor("40.00", USD),
      ];
      const withLaterInflow = [...recovered, Money.fromMajor("9999.00", USD)];

      expect(paybackPeriodUneven(investment, recovered)).toBe(2);
      expect(paybackPeriodUneven(investment, withLaterInflow)).toBe(2);
    });

    it("should carry a negative cash flow into the unrecovered balance", () => {
      // Year 1 leaves 40 unrecovered; year 2's -20 raises that to 60;
      // 60 / 80 = 0.75 → 2.75
      const investment = Money.fromMajor("100.00", USD);
      const cashFlows = [
        Money.fromMajor("60.00", USD),
        Money.fromMajor("-20.00", USD),
        Money.fromMajor("80.00", USD),
      ];
      expect(paybackPeriodUneven(investment, cashFlows)).toBe(2.75);
    });

    it("should skip a zero cash flow without treating it as recovery", () => {
      const investment = Money.fromMajor("100.00", USD);
      const cashFlows = [
        Money.fromMajor("0.00", USD),
        Money.fromMajor("50.00", USD),
        Money.fromMajor("50.00", USD),
      ];
      expect(paybackPeriodUneven(investment, cashFlows)).toBe(3);
    });

    it("should agree with the uniform formula when every cash flow is equal", () => {
      const investment = Money.fromMajor("100.00", USD);
      const annual = Money.fromMajor("40.00", USD);
      const cashFlows = [annual, annual, annual];

      expect(paybackPeriod(investment, annual)).toBe(2.5);
      expect(paybackPeriodUneven(investment, cashFlows)).toBe(2.5);
    });

    it("should throw when cumulative cash flows never recover the investment", () => {
      const investment = Money.fromMajor("10000.00", USD);
      const cashFlows = [
        Money.fromMajor("2000.00", USD),
        Money.fromMajor("2000.00", USD),
        Money.fromMajor("2000.00", USD),
      ];

      expect(() => paybackPeriodUneven(investment, cashFlows)).toThrow(
        InvalidArgumentError,
      );
      expect(() => paybackPeriodUneven(investment, cashFlows)).toThrow(
        /Investment is never recovered/,
      );
    });

    it("should throw when there are no cash flows", () => {
      const investment = Money.fromMajor("1000.00", USD);
      expect(() => paybackPeriodUneven(investment, [])).toThrow(
        /Investment is never recovered/,
      );
    });

    it("should throw when a later cash flow uses a different currency", () => {
      const investment = Money.fromMajor("1000.00", USD);
      const cashFlows = [
        Money.fromMajor("400.00", USD),
        Money.fromMajor("700.00", EUR),
      ];

      try {
        paybackPeriodUneven(investment, cashFlows);
        expect.unreachable();
      } catch (error) {
        expect(error).toBeInstanceOf(CurrencyMismatchError);
        const err = error as CurrencyMismatchError;
        expect(err.expected).toBe("USD");
        expect(err.received).toBe("EUR");
      }
    });

    it("should throw when the initial investment is not positive", () => {
      const cashFlows = [Money.fromMajor("100.00", USD)];
      const zero = Money.fromMajor("0.00", USD);
      const negative = Money.fromMajor("-500.00", USD);

      expect(() => paybackPeriodUneven(zero, cashFlows)).toThrow(
        /Initial investment must be positive/,
      );
      expect(() => paybackPeriodUneven(negative, cashFlows)).toThrow(
        /Initial investment must be positive/,
      );
    });
  });

  it("does not turn a non-finite discount into money", () => {
    const flows = [
      Money.fromMajor("-100.00", USD),
      Money.fromMajor("110.00", USD),
    ];
    expect(() => npv(Number.POSITIVE_INFINITY, flows)).toThrow();
    expect(() => npv(Number.NaN, flows)).toThrow();
  });

  it("collapses minor units that differ only past 2^53 when the ratio uses Number(minor)", () => {
    const price = Money.fromMinor(1n, USD);
    const exact = Money.fromMinor(2n ** 53n, USD);
    const neighbor = Money.fromMinor(2n ** 53n + 1n, USD);
    expect(currentYield(exact, price)).toBe(currentYield(neighbor, price));
    // ROI subtracts in bigint first, so this one-minor gap stays visible.
    expect(roi(price, exact)).not.toBe(roi(price, neighbor));
  });
});
