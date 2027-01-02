import { InvalidArgumentError } from "../errors/InvalidArgumentError";
import { Money } from "../money/Money";
import { RoundingMode } from "../rounding/strategies";
import {
  addRational,
  divideRational,
  Rational,
  scaleMinor,
  toRational,
} from "../money/decimal";
import { power } from "./power";

export interface LoanScheduleEntry {
  period: number;
  payment: Money;
  principal: Money;
  interest: Money;
  balance: Money;
}

export interface LoanOptions {
  principal: Money;
  annualRate: number; // e.g., 0.05 for 5%
  periods: number; // Total number of payments
  periodsPerYear?: number; // Default: 12 (monthly)
  rounding?: RoundingMode;
}

export interface InterestOnlyOptions {
  principal: Money;
  annualRate: number; // e.g., 0.05 for 5%
  periodsPerYear?: number; // Default: 12 (monthly)
  rounding?: RoundingMode;
}

export interface RemainingBalanceOptions {
  principal: Money;
  annualRate: number; // e.g., 0.05 for 5%
  totalPeriods: number; // Total number of payments
  paymentsMade: number; // Payments already made
  periodsPerYear?: number; // Default: 12 (monthly)
  rounding?: RoundingMode;
}

interface AmortizationState {
  principal: Money;
  periods: number;
  periodicRate: Rational;
  payment: Money;
  rounding: RoundingMode;
}

function assertRateTerms(annualRate: number, periodsPerYear: number): void {
  if (!Number.isFinite(periodsPerYear) || periodsPerYear <= 0) {
    throw new InvalidArgumentError(
      "Periods per year must be a positive number",
    );
  }
  if (!Number.isFinite(annualRate)) {
    throw new InvalidArgumentError("Annual rate must be a finite number");
  }
  if (annualRate / periodsPerYear <= -1) {
    throw new InvalidArgumentError(
      "Annual rate must be greater than -100% per period",
    );
  }
}

/** Annual rate over periods per year, kept exact so no residue reaches a cent. */
function exactPeriodicRate(
  annualRate: number,
  periodsPerYear: number,
): Rational {
  return divideRational(toRational(annualRate), toRational(periodsPerYear));
}

function scaleMoney(
  money: Money,
  factor: Rational,
  rounding: RoundingMode,
): Money {
  return Money.fromMinor(
    scaleMinor(money.minor, factor, rounding),
    money.currency,
  );
}

function resolveAmortization(options: LoanOptions): AmortizationState {
  const {
    principal,
    annualRate,
    periods,
    periodsPerYear = 12,
    rounding = RoundingMode.HALF_EVEN,
  } = options;

  if (!Number.isInteger(periods) || periods <= 0) {
    throw new InvalidArgumentError("Periods must be a positive integer");
  }
  assertRateTerms(annualRate, periodsPerYear);

  const periodicRate = exactPeriodicRate(annualRate, periodsPerYear);
  let payment: Money;
  if (annualRate === 0) {
    payment = principal.divide(periods, { rounding });
  } else {
    // PMT formula: P * r / (1 - (1+r)^-n)
    const discount = power(
      addRational(toRational(1), periodicRate),
      toRational(-periods),
      // A tiny rate leaves a discount close to 1, and little of it below
      256 + periodicRate.denominator.toString(2).length,
    );
    const paidOff = {
      numerator: discount.denominator - discount.numerator,
      denominator: discount.denominator,
    };
    payment = scaleMoney(
      principal,
      divideRational(periodicRate, paidOff),
      rounding,
    );
  }

  return {
    principal,
    periods,
    periodicRate,
    payment,
    rounding,
  };
}

/**
 * One period of the rounded amortization used by `loan()`.
 *
 * A level payment that was rounded up can clear the balance early. The period
 * that clears it collects only what is owed, and the periods after it are zero,
 * so the borrower is never charged more than the principal plus interest.
 */
function amortizePeriod(
  state: AmortizationState,
  balance: Money,
  period: number,
): LoanScheduleEntry {
  const { principal, periods, periodicRate, payment, rounding } = state;

  const interest = scaleMoney(balance, periodicRate, rounding);

  // If payment < interest (negative amortization), principal payment is negative.
  // This implementation assumes standard amortization.
  let principalPayment = payment.subtract(interest);
  const remaining = balance.subtract(principalPayment);
  const overshoots = principal.isNegative()
    ? remaining.isPositive()
    : remaining.isNegative();

  // The last period also collects whatever rounding left behind.
  if (overshoots || period === periods) {
    principalPayment = balance;
  }

  return {
    period,
    payment: interest.add(principalPayment),
    principal: principalPayment,
    interest,
    balance: balance.subtract(principalPayment),
  };
}

/**
 * Calculates loan amortization schedule.
 *
 * The principal column always sums to the principal, and no payment is negative.
 *
 * @throws {InvalidArgumentError} If the term is not a positive integer, or a
 * rate option is not usable.
 */
export function loan(options: LoanOptions): LoanScheduleEntry[] {
  const state = resolveAmortization(options);
  const schedule: LoanScheduleEntry[] = [];
  let balance = state.principal;

  for (let period = 1; period <= state.periods; period++) {
    const entry = amortizePeriod(state, balance, period);
    schedule.push(entry);
    balance = entry.balance;
  }

  return schedule;
}

/**
 * Remaining principal after `paymentsMade` payments on a fully amortizing loan.
 *
 * The closed form
 * `P × [(1 + r)^n − (1 + r)^p] / [(1 + r)^n − 1]`
 * (and `P × (n − p) / n` when `r` is 0) is the unrounded outstanding balance.
 * `loan()` rounds the level payment once and rounds interest on the running
 * balance every period, then forces the final balance to zero. Those steps
 * diverge from the closed form. A zero-interest loan of $100.01 over two
 * periods is the clear case: half of $100.01 rounds to $50.00, so the closed
 * form returns $50.00 after one payment, while the schedule balance is $50.01
 * because the leftover cent stays on the principal until the last period.
 * The same gap appears with interest. On a $10,000 loan at 5% for 12 months,
 * the closed form rounds to $9,185.59 after the first payment and the
 * schedule balance is $9,185.60.
 *
 * This function walks that same per-period rounding and returns the balance
 * `loan()` would publish after `paymentsMade` payments. Zero payments returns
 * the original principal. The final payment returns zero.
 *
 * @param options - Loan terms and how many payments have already been made.
 * @returns Remaining principal as Money, in the principal's currency.
 * @throws {InvalidArgumentError} If the term or payment count is out of range.
 *
 * @example
 * ```typescript
 * const principal = Money.fromMajor("10000.00", USD);
 * const balance = remainingBalance({
 *   principal,
 *   annualRate: 0.05,
 *   totalPeriods: 12,
 *   paymentsMade: 1,
 * });
 * // "$9,185.60" — the same balance as loan() after period 1
 * ```
 */
export function remainingBalance(options: RemainingBalanceOptions): Money {
  const {
    principal,
    annualRate,
    totalPeriods,
    paymentsMade,
    periodsPerYear = 12,
    rounding = RoundingMode.HALF_EVEN,
  } = options;

  if (!Number.isInteger(totalPeriods) || totalPeriods <= 0) {
    throw new InvalidArgumentError("Total periods must be a positive integer");
  }
  if (
    !Number.isInteger(paymentsMade) ||
    paymentsMade < 0 ||
    paymentsMade > totalPeriods
  ) {
    throw new InvalidArgumentError(
      "Payments made must be an integer from 0 through total periods",
    );
  }

  const state = resolveAmortization({
    principal,
    annualRate,
    periods: totalPeriods,
    periodsPerYear,
    rounding,
  });

  let balance = principal;
  for (let period = 1; period <= paymentsMade; period++) {
    balance = amortizePeriod(state, balance, period).balance;
  }

  return balance;
}

/**
 * Calculates monthly payment amount.
 */
export function pmt(
  options: Omit<LoanOptions, "rounding"> & { rounding?: RoundingMode },
): Money {
  const schedule = loan(options);
  return schedule[0].payment;
}

/**
 * Calculates total interest over the life of the loan using the payment formula.
 */
export function totalInterest(options: LoanOptions): Money {
  const {
    principal,
    annualRate,
    periods,
    rounding = RoundingMode.HALF_EVEN,
  } = options;

  if (annualRate === 0) {
    return Money.zero(principal.currency);
  }

  const payment = pmt(options);
  const totalPaid = payment.multiply(periods, { rounding });
  return totalPaid.subtract(principal);
}

/**
 * Sums the interest column from a loan schedule.
 */
export function totalInterestFromSchedule(
  schedule: LoanScheduleEntry[],
): Money {
  if (schedule.length === 0) {
    throw new InvalidArgumentError("Schedule must have at least one entry");
  }

  const currency = schedule[0].interest.currency;
  return schedule.reduce(
    (sum, entry) => sum.add(entry.interest),
    Money.zero(currency),
  );
}

/**
 * Calculates the periodic payment for an interest-only loan.
 *
 * In an interest-only loan, the borrower pays only the interest each period,
 * with the full principal due at maturity or refinancing. This is common in:
 * - Commercial real estate
 * - Construction loans
 * - Home Equity Lines of Credit (HELOCs)
 *
 * Formula: Payment = Principal × Periodic Rate
 * Where Periodic Rate = Annual Rate / Periods Per Year
 *
 * @param options - Interest-only loan configuration
 * @returns The periodic interest payment as a Money object
 *
 * @example
 * ```typescript
 * const principal = Money.fromMajor("100000", USD);
 * const payment = interestOnlyPayment({
 *   principal,
 *   annualRate: 0.06, // 6% annual
 *   periodsPerYear: 12 // Monthly payments
 * });
 * // Returns $500.00 per month
 * ```
 */
export function interestOnlyPayment(options: InterestOnlyOptions): Money {
  const {
    principal,
    annualRate,
    periodsPerYear = 12,
    rounding = RoundingMode.HALF_EVEN,
  } = options;

  assertRateTerms(annualRate, periodsPerYear);

  return scaleMoney(
    principal,
    exactPeriodicRate(annualRate, periodsPerYear),
    rounding,
  );
}
