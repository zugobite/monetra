import { describe, it, expect } from "vitest";
import {
  npv,
  irr,
  roi,
  currentYield,
  holdingPeriodReturn,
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
});
