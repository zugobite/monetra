import { describe, it, expect } from "vitest";
import {
  loan,
  pmt,
  totalInterest,
  totalInterestFromSchedule,
  interestOnlyPayment,
  remainingBalance,
} from "../../src/financial/loan";
import { Money } from "../../src/money/Money";
import { USD } from "../../src/currency/iso4217";
import { RoundingMode } from "../../src/rounding/strategies";
import { InvalidArgumentError } from "../../src/errors/InvalidArgumentError";

describe("Financial - Loan", () => {
  it("should calculate loan schedule", () => {
    const principal = Money.fromMajor("10000.00", USD);
    const schedule = loan({
      principal,
      annualRate: 0.05,
      periods: 12,
    });

    expect(schedule.length).toBe(12);

    // Total principal paid should equal original principal
    const totalPrincipal = schedule.reduce(
      (sum, entry) => sum.add(entry.principal),
      Money.zero(USD),
    );
    expect(totalPrincipal.equals(principal)).toBe(true);

    // Balance at end should be zero
    expect(schedule[11].balance.isZero()).toBe(true);
  });

  it("should calculate PMT", () => {
    const principal = Money.fromMajor("10000.00", USD);
    const payment = pmt({
      principal,
      annualRate: 0.05,
      periods: 12,
    });

    // Approx check: 10000 * (0.05/12) / (1 - (1+0.05/12)^-12) ~= 856.07
    expect(payment.format()).toBe("$856.07");
  });

  it("should calculate total interest using payment formula", () => {
    const principal = Money.fromMajor("10000.00", USD);
    const options = { principal, annualRate: 0.05, periods: 12 };

    const interest = totalInterest(options);

    // Verify against known value (calculated externally)
    expect(interest.format()).toBe("$272.84");

    // Cross-check against manual calculation: payment * periods - principal
    const payment = pmt(options);
    const manual = payment.multiply(options.periods).subtract(principal);
    expect(interest.equals(manual)).toBe(true);
  });

  it("should calculate total interest from loan schedule", () => {
    const principal = Money.fromMajor("10000.00", USD);

    const schedule = loan({
      principal,
      annualRate: 0.05,
      periods: 12,
    });
    const interest = totalInterestFromSchedule(schedule);

    const sum = schedule.reduce(
      (sum, entry) => sum.add(entry.interest),
      Money.zero(USD),
    );

    expect(interest.equals(sum)).toBe(true);
  });

  it("should throw error for empty schedule in totalInterestFromSchedule", () => {
    expect(() => totalInterestFromSchedule([])).toThrow(
      /Schedule must have at least one entry/,
    );
  });

  it("should return zero interest for zero-interest loans", () => {
    const principal = Money.fromMajor("10000.00", USD);

    const interest = totalInterest({
      principal,
      annualRate: 0,
      periods: 12,
    });

    expect(interest.isZero()).toBe(true);
  });

  it("should calculate zero-interest loan payments using rounding", () => {
    const principal = Money.fromMajor("100.01", USD);

    const scheduleHalfEven = loan({
      principal,
      annualRate: 0,
      periods: 2,
      rounding: RoundingMode.HALF_EVEN,
    });

    const scheduleHalfUp = loan({
      principal,
      annualRate: 0,
      periods: 2,
      rounding: RoundingMode.HALF_UP,
    });

    // 100.01 / 2 = 50.005
    // HALF_EVEN -> 50.00, HALF_UP -> 50.01
    expect(scheduleHalfEven[0].payment.format()).toBe("$50.00");
    expect(scheduleHalfUp[0].payment.format()).toBe("$50.01");

    // Interest should be zero for all periods when annualRate is zero
    expect(scheduleHalfEven.every((e) => e.interest.isZero())).toBe(true);
    expect(scheduleHalfUp.every((e) => e.interest.isZero())).toBe(true);
  });

  it("should charge interest for non-zero interest loans", () => {
    const principal = Money.fromMajor("1000.00", USD);
    const schedule = loan({
      principal,
      annualRate: 0.12,
      periods: 12,
    });

    expect(schedule[0].interest.isZero()).toBe(false);
  });

  describe("Interest-Only Loans", () => {
    it("should calculate monthly interest-only payment", () => {
      const principal = Money.fromMajor("100000.00", USD);
      const payment = interestOnlyPayment({
        principal,
        annualRate: 0.06, // 6% annual rate
        periodsPerYear: 12, // Monthly payments
      });

      // Monthly payment = 100,000 × (0.06 / 12) = 100,000 × 0.005 = 500.00
      expect(payment.format()).toBe("$500.00");
    });

    it("should calculate quarterly interest-only payment", () => {
      const principal = Money.fromMajor("50000.00", USD);
      const payment = interestOnlyPayment({
        principal,
        annualRate: 0.08, // 8% annual rate
        periodsPerYear: 4, // Quarterly payments
      });

      // Quarterly payment = 50,000 × (0.08 / 4) = 50,000 × 0.02 = 1,000.00
      expect(payment.format()).toBe("$1,000.00");
    });

    it("should calculate annual interest-only payment", () => {
      const principal = Money.fromMajor("200000.00", USD);
      const payment = interestOnlyPayment({
        principal,
        annualRate: 0.05, // 5% annual rate
        periodsPerYear: 1, // Annual payment
      });

      // Annual payment = 200,000 × (0.05 / 1) = 200,000 × 0.05 = 10,000.00
      expect(payment.format()).toBe("$10,000.00");
    });

    it("should return zero for zero interest rate", () => {
      const principal = Money.fromMajor("100000.00", USD);
      const payment = interestOnlyPayment({
        principal,
        annualRate: 0,
        periodsPerYear: 12,
      });

      expect(payment.isZero()).toBe(true);
    });

    it("should handle commercial real estate example", () => {
      // $5M commercial property with 5.5% interest-only for 5 years
      const principal = Money.fromMajor("5000000.00", USD);
      const monthlyPayment = interestOnlyPayment({
        principal,
        annualRate: 0.055,
        periodsPerYear: 12,
      });

      // Monthly = 5,000,000 × (0.055 / 12) = 5,000,000 × 0.00458333... = 22,916.67
      expect(monthlyPayment.format()).toBe("$22,916.67");
    });
  });

  it("should handle edge case where balance might go negative in amortization", () => {
    // Create a scenario with very small principal and high interest that could cause
    // computational rounding to produce a slightly negative balance
    const principal = Money.fromMajor("1.00", USD);
    const schedule = loan({
      principal,
      annualRate: 0.99, // Very high rate
      periods: 2,
      rounding: RoundingMode.HALF_UP,
    });

    // All balances should be >= 0
    schedule.forEach((entry) => {
      expect(entry.balance.isNegative()).toBe(false);
    });

    // Final balance should be zero
    expect(schedule[schedule.length - 1].balance.isZero()).toBe(true);
  });

  it("should handle balance going negative due to rounding in principal calculation", () => {
    // Create a very specific scenario to trigger the negative-balance clamp.
    // We need: balance.subtract(principalPayment) to go negative in a non-final period
    //
    // Use CEILING rounding to make payment slightly too large, combined with
    // small principal and few periods to exaggerate rounding effects

    const principal = Money.fromMajor("0.04", USD); // 4 cents
    const schedule = loan({
      principal,
      annualRate: 0.01, // Small interest
      periods: 3,
      periodsPerYear: 1, // Annual periods (makes rate/period larger)
      rounding: RoundingMode.CEIL, // Round up to make payment larger
    });

    // Verify all balances are non-negative (a negative balance is clamped to zero)
    schedule.forEach((entry) => {
      expect(entry.balance.isNegative()).toBe(false);
    });

    expect(schedule[schedule.length - 1].balance.isZero()).toBe(true);
  });
});

describe("remainingBalance", () => {
  function expectMatchesSchedule(options: {
    principal: Money;
    annualRate: number;
    periods: number;
    periodsPerYear?: number;
    rounding?: RoundingMode;
  }) {
    const schedule = loan(options);

    const beforeAnyPayment = remainingBalance({
      principal: options.principal,
      annualRate: options.annualRate,
      totalPeriods: options.periods,
      paymentsMade: 0,
      periodsPerYear: options.periodsPerYear,
      rounding: options.rounding,
    });
    expect(beforeAnyPayment).toBeInstanceOf(Money);
    expect(beforeAnyPayment.equals(options.principal)).toBe(true);

    schedule.forEach((entry, index) => {
      const balance = remainingBalance({
        principal: options.principal,
        annualRate: options.annualRate,
        totalPeriods: options.periods,
        paymentsMade: index + 1,
        periodsPerYear: options.periodsPerYear,
        rounding: options.rounding,
      });
      expect(balance.equals(entry.balance)).toBe(true);
    });
  }

  it("matches the loan schedule after the first payment", () => {
    const principal = Money.fromMajor("10000.00", USD);
    const schedule = loan({
      principal,
      annualRate: 0.05,
      periods: 12,
    });

    const balance = remainingBalance({
      principal,
      annualRate: 0.05,
      totalPeriods: 12,
      paymentsMade: 1,
    });

    expect(balance.equals(schedule[0].balance)).toBe(true);
    expect(balance.format()).toBe("$9,185.60");
  });

  it("is zero after the final payment", () => {
    const principal = Money.fromMajor("10000.00", USD);
    const schedule = loan({
      principal,
      annualRate: 0.05,
      periods: 12,
    });

    const balance = remainingBalance({
      principal,
      annualRate: 0.05,
      totalPeriods: 12,
      paymentsMade: 12,
    });

    expect(balance.equals(schedule[11].balance)).toBe(true);
    expect(balance.isZero()).toBe(true);
    expect(balance.format()).toBe("$0.00");
  });

  it("matches every period of an interest-bearing schedule", () => {
    const principal = Money.fromMajor("10000.00", USD);
    const expected = [
      "$9,185.60",
      "$8,367.80",
      "$7,546.60",
      "$6,721.97",
      "$5,893.91",
      "$5,062.40",
      "$4,227.42",
      "$3,388.96",
      "$2,547.01",
      "$1,701.55",
      "$852.57",
      "$0.00",
    ];

    expectMatchesSchedule({
      principal,
      annualRate: 0.05,
      periods: 12,
    });

    expected.forEach((formatted, index) => {
      expect(
        remainingBalance({
          principal,
          annualRate: 0.05,
          totalPeriods: 12,
          paymentsMade: index + 1,
        }).format(),
      ).toBe(formatted);
    });
  });

  it("matches a zero-interest schedule, including the unpaid rounding remainder", () => {
    const principal = Money.fromMajor("100.01", USD);
    const schedule = loan({
      principal,
      annualRate: 0,
      periods: 2,
      rounding: RoundingMode.HALF_EVEN,
    });

    const afterFirst = remainingBalance({
      principal,
      annualRate: 0,
      totalPeriods: 2,
      paymentsMade: 1,
      rounding: RoundingMode.HALF_EVEN,
    });

    // Closed form P * (n - p) / n rounds 100.01 / 2 to $50.00.
    // The schedule keeps the leftover cent until the final payment.
    const closedForm = principal.divide(2, {
      rounding: RoundingMode.HALF_EVEN,
    });
    expect(closedForm.format()).toBe("$50.00");
    expect(afterFirst.format()).toBe("$50.01");
    expect(afterFirst.equals(schedule[0].balance)).toBe(true);

    const afterFinal = remainingBalance({
      principal,
      annualRate: 0,
      totalPeriods: 2,
      paymentsMade: 2,
    });
    expect(afterFinal.equals(schedule[1].balance)).toBe(true);
    expect(afterFinal.isZero()).toBe(true);
  });

  it("matches zero-interest balances that drift from the closed form", () => {
    const principal = Money.fromMajor("10000.00", USD);
    const schedule = loan({
      principal,
      annualRate: 0,
      periods: 12,
    });

    expectMatchesSchedule({
      principal,
      annualRate: 0,
      periods: 12,
    });

    const afterTwo = remainingBalance({
      principal,
      annualRate: 0,
      totalPeriods: 12,
      paymentsMade: 2,
    });
    // P * (12 - 2) / 12 = 8333.333... rounds to $8,333.33.
    const closedForm = principal
      .multiply(10)
      .divide(12, { rounding: RoundingMode.HALF_EVEN });

    expect(afterTwo.equals(schedule[1].balance)).toBe(true);
    expect(afterTwo.format()).toBe("$8,333.34");
    expect(closedForm.format()).toBe("$8,333.33");
  });

  it("follows the schedule instead of the rounded closed form when interest is charged", () => {
    const principal = Money.fromMajor("10000.00", USD);
    const periodicRate = 0.05 / 12;
    const periods = 12;
    const paymentsMade = 1;
    const factor =
      (Math.pow(1 + periodicRate, periods) -
        Math.pow(1 + periodicRate, paymentsMade)) /
      (Math.pow(1 + periodicRate, periods) - 1);
    const closedForm = principal.multiply(factor, {
      rounding: RoundingMode.HALF_EVEN,
    });

    const balance = remainingBalance({
      principal,
      annualRate: 0.05,
      totalPeriods: periods,
      paymentsMade,
    });

    expect(closedForm.format()).toBe("$9,185.59");
    expect(balance.format()).toBe("$9,185.60");
  });

  it("matches quarterly and non-default rounding schedules", () => {
    const quarterly = Money.fromMajor("50000.00", USD);
    expectMatchesSchedule({
      principal: quarterly,
      annualRate: 0.08,
      periods: 16,
      periodsPerYear: 4,
    });
    expect(
      remainingBalance({
        principal: quarterly,
        annualRate: 0.08,
        totalPeriods: 16,
        paymentsMade: 1,
        periodsPerYear: 4,
      }).format(),
    ).toBe("$47,317.49");

    const halfUp = Money.fromMajor("100.01", USD);
    expectMatchesSchedule({
      principal: halfUp,
      annualRate: 0,
      periods: 2,
      rounding: RoundingMode.HALF_UP,
    });
    expect(
      remainingBalance({
        principal: halfUp,
        annualRate: 0,
        totalPeriods: 2,
        paymentsMade: 1,
        rounding: RoundingMode.HALF_UP,
      }).format(),
    ).toBe("$50.00");
  });

  it("matches a long mortgage schedule, including balances the closed form misses", () => {
    const principal = Money.fromMajor("250000.00", USD);
    expectMatchesSchedule({
      principal,
      annualRate: 0.055,
      periods: 360,
    });

    expect(
      remainingBalance({
        principal,
        annualRate: 0.055,
        totalPeriods: 360,
        paymentsMade: 12,
      }).format(),
    ).toBe("$246,632.30");
    expect(
      remainingBalance({
        principal,
        annualRate: 0.055,
        totalPeriods: 360,
        paymentsMade: 180,
      }).format(),
    ).toBe("$173,724.98");
    expect(
      remainingBalance({
        principal,
        annualRate: 0.055,
        totalPeriods: 360,
        paymentsMade: 359,
      }).format(),
    ).toBe("$1,415.28");
  });

  it("matches schedules that clamp a negative intermediate balance", () => {
    const principal = Money.fromMajor("0.04", USD);
    expectMatchesSchedule({
      principal,
      annualRate: 0.01,
      periods: 3,
      periodsPerYear: 1,
      rounding: RoundingMode.CEIL,
    });

    expect(
      remainingBalance({
        principal,
        annualRate: 0.01,
        totalPeriods: 3,
        paymentsMade: 1,
        periodsPerYear: 1,
        rounding: RoundingMode.CEIL,
      }).format(),
    ).toBe("$0.03");

    // $0.05 over 10 periods rounds each payment up to $0.01, so the principal
    // is gone before the final period and later balances clamp to zero.
    const overpaid = Money.fromMajor("0.05", USD);
    expectMatchesSchedule({
      principal: overpaid,
      annualRate: 0,
      periods: 10,
      rounding: RoundingMode.CEIL,
    });
    expect(
      remainingBalance({
        principal: overpaid,
        annualRate: 0,
        totalPeriods: 10,
        paymentsMade: 6,
        rounding: RoundingMode.CEIL,
      }).isZero(),
    ).toBe(true);
  });

  it("returns the original principal when no payments have been made", () => {
    const principal = Money.fromMajor("10000.00", USD);
    const balance = remainingBalance({
      principal,
      annualRate: 0.05,
      totalPeriods: 12,
      paymentsMade: 0,
    });

    expect(balance.equals(principal)).toBe(true);
  });

  it("rejects a term or payment count outside the schedule", () => {
    const principal = Money.fromMajor("1000.00", USD);

    expect(() =>
      remainingBalance({
        principal,
        annualRate: 0.05,
        totalPeriods: 0,
        paymentsMade: 0,
      }),
    ).toThrow(InvalidArgumentError);
    expect(() =>
      remainingBalance({
        principal,
        annualRate: 0.05,
        totalPeriods: 12.5,
        paymentsMade: 1,
      }),
    ).toThrow(/Total periods must be a positive integer/);
    expect(() =>
      remainingBalance({
        principal,
        annualRate: 0.05,
        totalPeriods: 12,
        paymentsMade: -1,
      }),
    ).toThrow(/Payments made must be an integer from 0 through total periods/);
    expect(() =>
      remainingBalance({
        principal,
        annualRate: 0.05,
        totalPeriods: 12,
        paymentsMade: 13,
      }),
    ).toThrow(InvalidArgumentError);
    expect(() =>
      remainingBalance({
        principal,
        annualRate: 0.05,
        totalPeriods: 12,
        paymentsMade: 1.5,
      }),
    ).toThrow(InvalidArgumentError);
    expect(() =>
      remainingBalance({
        principal,
        annualRate: Number.NaN,
        totalPeriods: 12,
        paymentsMade: 1,
      }),
    ).toThrow(/Annual rate must be a finite number/);
    expect(() =>
      remainingBalance({
        principal,
        annualRate: 0.05,
        totalPeriods: 12,
        paymentsMade: 1,
        periodsPerYear: 0,
      }),
    ).toThrow(/Periods per year must be a positive number/);
  });

  it("does not return a schedule for a zero rate and a zero term", () => {
    const principal = Money.fromMajor("1000.00", USD);
    expect(() =>
      loan({
        principal,
        annualRate: 0,
        periods: 0,
      }),
    ).toThrow(/Periods must be a positive integer/);
  });
});
