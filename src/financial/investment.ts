import { Money } from "../money/Money";
import { assertSameCurrency } from "../money/guards";
import { divideWithRounding, RoundingMode } from "../rounding";
import {
  computedToRational,
  divideRational,
  scaleMinor,
} from "../money/decimal";
import { CurrencyMismatchError } from "../errors/CurrencyMismatchError";
import { InvalidArgumentError } from "../errors/InvalidArgumentError";
import { MonetraError, MonetraErrorCode } from "../errors/BaseError";

/**
 * Ratio of two minor-unit amounts. Currencies must already match so the
 * scale cancels out.
 */
function minorRatio(numerator: bigint, denominator: bigint): number {
  return Number(numerator) / Number(denominator);
}

/**
 * Calculates Return on Investment (ROI).
 * ROI = (Final Value - Initial Value) / Initial Value
 *
 * @param initialValue - The initial investment cost.
 * @param finalValue - The final value of the investment.
 * @returns The ROI as a decimal (e.g., 0.15 for 15%).
 * @throws {CurrencyMismatchError} If currencies differ.
 * @throws {InvalidArgumentError} If the initial value is zero or negative.
 */
export function roi(initialValue: Money, finalValue: Money): number {
  if (initialValue.currency.code !== finalValue.currency.code) {
    throw new CurrencyMismatchError(
      initialValue.currency.code,
      finalValue.currency.code,
    );
  }

  if (initialValue.minor <= 0n) {
    throw new InvalidArgumentError("Initial value must be positive");
  }

  const gain = finalValue.subtract(initialValue);
  return Number(gain.minor) / Number(initialValue.minor);
}

/**
 * Extra decimal places carried on each discounted cash flow, so that only the
 * total is rounded to a minor unit.
 */
const NPV_GUARD = 10n ** 12n;

/**
 * Calculates Net Present Value of cash flows.
 *
 * Only the total is rounded. Rounding each flow first drifts by several cents
 * over a long schedule.
 *
 * @param discountRate - Rate per period as a decimal (e.g., 0.1 for 10%).
 * @param cashFlows - One amount per period. The first is not discounted.
 * @throws {CurrencyMismatchError} If the cash flows use different currencies.
 * @throws {InvalidArgumentError} If the rate is not finite, or is -100% or less.
 */
export function npv(
  discountRate: number,
  cashFlows: Money[], // First is initial investment (usually negative)
): Money {
  if (cashFlows.length === 0) {
    throw new InvalidArgumentError("At least one cash flow required");
  }
  if (!Number.isFinite(discountRate) || discountRate <= -1) {
    throw new InvalidArgumentError(
      "Discount rate must be a finite number greater than -1",
    );
  }

  const currency = cashFlows[0].currency;
  const one = computedToRational(1);
  let total = 0n;

  for (let i = 0; i < cashFlows.length; i++) {
    assertSameCurrency(cashFlows[0], cashFlows[i]);
    const factor = Math.pow(1 + discountRate, i);
    // So far out that the flow is worth nothing today.
    if (factor === Infinity) continue;
    total += scaleMinor(
      cashFlows[i].minor * NPV_GUARD,
      divideRational(one, computedToRational(factor)),
      RoundingMode.HALF_EVEN,
    );
  }

  return Money.fromMinor(
    divideWithRounding(total, NPV_GUARD, RoundingMode.HALF_EVEN),
    currency,
  );
}

const IRR_MAX_ITERATIONS = 100;
const IRR_TOLERANCE = 1e-7;

/**
 * Newton-Raphson from `guess`. Returns undefined when it leaves the valid
 * range or does not settle.
 */
function irrNewton(values: number[], guess: number): number | undefined {
  let rate = guess;

  for (let i = 0; i < IRR_MAX_ITERATIONS; i++) {
    let value = 0;
    let derivative = 0;
    for (let j = 0; j < values.length; j++) {
      value += values[j] / Math.pow(1 + rate, j);
      derivative -= (j * values[j]) / Math.pow(1 + rate, j + 1);
    }

    const next = rate - value / derivative;
    if (!Number.isFinite(next) || next <= -1) return undefined;
    if (Math.abs(next - rate) < IRR_TOLERANCE) return next;
    rate = next;
  }

  return undefined;
}

/**
 * Sign of the net present value at the log growth rate `x = ln(1 + r)`.
 * The polynomial is evaluated from whichever end keeps the powers below one,
 * so a long schedule does not overflow.
 */
function npvSign(values: number[], x: number): number {
  const step = Math.exp(-Math.abs(x));
  let sum = 0;
  if (x >= 0) {
    for (let j = values.length - 1; j >= 0; j--) sum = sum * step + values[j];
  } else {
    for (let j = 0; j < values.length; j++) sum = sum * step + values[j];
  }
  return Math.sign(sum);
}

/**
 * Scans growth rates from about -99.9999999% to +10^9% for sign changes and
 * bisects the one closest to `guess`.
 */
function irrBracket(values: number[], guess: number): number | undefined {
  const limit = 20;
  const steps = 2000;
  const target = Math.log1p(guess);
  let best: { low: number; high: number } | undefined;

  let low = -limit;
  let lowSign = npvSign(values, low);
  for (let i = 1; i <= steps; i++) {
    const high = -limit + (2 * limit * i) / steps;
    const highSign = npvSign(values, high);
    if (lowSign !== highSign) {
      const distance = Math.abs((low + high) / 2 - target);
      if (!best || distance < Math.abs((best.low + best.high) / 2 - target)) {
        best = { low, high };
      }
    }
    low = high;
    lowSign = highSign;
  }
  if (!best) return undefined;

  const startSign = npvSign(values, best.low);
  for (let i = 0; i < 100; i++) {
    const middle = (best.low + best.high) / 2;
    if (npvSign(values, middle) === startSign) {
      best.low = middle;
    } else {
      best.high = middle;
    }
  }
  return Math.expm1((best.low + best.high) / 2);
}

/**
 * Calculates Internal Rate of Return.
 *
 * Uses Newton-Raphson, and falls back to bracketing the root when that
 * diverges, as it does for steep losses and long schedules. Cash flows that
 * change sign more than once can have several rates. The one found first from
 * `guess` is returned.
 *
 * @param cashFlows - One amount per period, with at least one inflow and one outflow.
 * @param guess - Starting rate as a decimal. Must be greater than -1.
 * @returns The IRR as a decimal (e.g., 0.12 for 12%)
 * @throws {CurrencyMismatchError} If the cash flows use different currencies.
 * @throws {InvalidArgumentError} If the cash flows never change sign, or `guess` is not valid.
 */
export function irr(cashFlows: Money[], guess: number = 0.1): number {
  if (!Number.isFinite(guess) || guess <= -1) {
    throw new InvalidArgumentError(
      "IRR guess must be a finite number greater than -1",
    );
  }
  for (const cashFlow of cashFlows) {
    assertSameCurrency(cashFlows[0], cashFlow);
  }
  if (
    !cashFlows.some((cashFlow) => cashFlow.isPositive()) ||
    !cashFlows.some((cashFlow) => cashFlow.isNegative())
  ) {
    throw new InvalidArgumentError(
      "IRR calculation did not converge: cash flows need at least one inflow and one outflow",
    );
  }

  const values = cashFlows.map((cashFlow) => Number(cashFlow.minor));
  const rate = irrNewton(values, guess) ?? irrBracket(values, guess);
  if (rate === undefined) {
    throw new MonetraError(
      "IRR calculation did not converge",
      MonetraErrorCode.NO_CONVERGENCE,
    );
  }
  return rate;
}

/**
 * Calculates the Current Yield of a bond.
 * Current Yield = Annual Coupon Payment / Current Market Price
 *
 * @param annualCoupon - The total annual coupon payment.
 * @param currentPrice - The current market price of the bond.
 * @returns The current yield as a decimal (e.g., 0.05 for 5%).
 * @throws {CurrencyMismatchError} If currencies differ.
 * @throws {InvalidArgumentError} If price is zero or negative.
 */
export function currentYield(annualCoupon: Money, currentPrice: Money): number {
  if (annualCoupon.currency.code !== currentPrice.currency.code) {
    throw new CurrencyMismatchError(
      annualCoupon.currency.code,
      currentPrice.currency.code,
    );
  }

  if (currentPrice.minor <= 0n) {
    throw new InvalidArgumentError("Current price must be positive");
  }

  return Number(annualCoupon.minor) / Number(currentPrice.minor);
}

/**
 * Inputs for a holding period return.
 *
 * Every `Money` value must use the same currency.
 */
export interface HoldingPeriodOptions {
  /** Value of the position at the start of the holding period. Must be positive. */
  beginningValue: Money;
  /** Value of the position at the end of the holding period. */
  endingValue: Money;
  /**
   * Income received while the position was held (dividends, interest, distributions).
   * Defaults to zero in the same currency as `beginningValue`.
   */
  income?: Money;
}

/**
 * Calculates the holding period return (HPR).
 *
 * HPR = (Ending Value - Beginning Value + Income) / Beginning Value
 *
 * The result is the total return over the time the investment was held.
 * It is not annualized. A 12% holding period return earned over two years
 * is still `0.12`; converting that figure to a yearly rate requires a
 * separate annualization step.
 *
 * @param options - Beginning value, ending value, and optional income.
 * @returns The holding period return as a decimal (e.g., 0.12 for 12%).
 * @throws {CurrencyMismatchError} If the Money inputs do not share a currency.
 * @throws {InvalidArgumentError} If the beginning value is zero or negative.
 *
 * @example
 * ```typescript
 * const hpr = holdingPeriodReturn({
 *   beginningValue: Money.fromMajor("1000.00", USD),
 *   endingValue: Money.fromMajor("1100.00", USD),
 *   income: Money.fromMajor("20.00", USD),
 * });
 * // 0.12 (12% over the holding period, not an annual rate)
 * ```
 */
export function holdingPeriodReturn(options: HoldingPeriodOptions): number {
  const { beginningValue, endingValue } = options;
  const income = options.income ?? Money.zero(beginningValue.currency);

  if (beginningValue.currency.code !== endingValue.currency.code) {
    throw new CurrencyMismatchError(
      beginningValue.currency.code,
      endingValue.currency.code,
    );
  }

  if (income.currency.code !== beginningValue.currency.code) {
    throw new CurrencyMismatchError(
      beginningValue.currency.code,
      income.currency.code,
    );
  }

  if (beginningValue.minor <= 0n) {
    throw new InvalidArgumentError("Beginning value must be positive");
  }

  const gain = endingValue.subtract(beginningValue).add(income);
  return Number(gain.minor) / Number(beginningValue.minor);
}

/**
 * Payback period for a uniform cash flow, in periods (typically years).
 *
 * Payback Period = Initial Investment / Periodic Cash Flow
 *
 * Ignores cash flows after recovery and the time value of money: a later
 * dollar counts the same as an earlier one. For discounted analysis, use
 * {@link npv}. Discounted payback period is not implemented.
 *
 * @param initialInvestment - Positive amount to recover.
 * @param annualCashFlow - Constant positive cash flow each period.
 * @returns Periods required to recover the investment. May be fractional.
 * @throws {CurrencyMismatchError} If the amounts use different currencies.
 * @throws {InvalidArgumentError} If the investment is not positive, or is
 *   never recovered because the periodic cash flow is not positive.
 */
export function paybackPeriod(
  initialInvestment: Money,
  annualCashFlow: Money,
): number {
  assertSameCurrency(initialInvestment, annualCashFlow);

  if (!initialInvestment.isPositive()) {
    throw new InvalidArgumentError("Initial investment must be positive");
  }

  if (!annualCashFlow.isPositive()) {
    throw new InvalidArgumentError("Investment is never recovered");
  }

  return minorRatio(initialInvestment.minor, annualCashFlow.minor);
}

/**
 * Payback period for uneven cash flows, in periods (typically years).
 *
 * Walks `cashFlows` in order (period 1 first). The initial investment is
 * not part of that array. When recovery falls inside a period, the
 * fractional part is the still-unrecovered amount divided by that period's
 * cash flow.
 *
 * Cash flows after the recovery period are ignored. Zero or negative cash
 * flows increase the unrecovered balance (or leave it unchanged) and are
 * not used for interpolation. The metric also ignores the time value of
 * money. For discounted analysis, use {@link npv}. Discounted payback
 * period is not implemented.
 *
 * @param initialInvestment - Positive amount to recover.
 * @param cashFlows - Cash flow of each successive period.
 * @returns Periods required to recover the investment. `2.6` means recovery
 *   during the third period.
 * @throws {CurrencyMismatchError} If any cash flow uses a different currency
 *   than the initial investment.
 * @throws {InvalidArgumentError} If the investment is not positive or the
 *   cumulative cash flows never recover it.
 */
export function paybackPeriodUneven(
  initialInvestment: Money,
  cashFlows: Money[],
): number {
  for (const cashFlow of cashFlows) {
    assertSameCurrency(initialInvestment, cashFlow);
  }

  if (!initialInvestment.isPositive()) {
    throw new InvalidArgumentError("Initial investment must be positive");
  }

  let unrecovered = initialInvestment.minor;

  for (let i = 0; i < cashFlows.length; i++) {
    const flow = cashFlows[i].minor;

    if (flow < unrecovered) {
      unrecovered -= flow;
      continue;
    }

    return i + minorRatio(unrecovered, flow);
  }

  throw new InvalidArgumentError("Investment is never recovered");
}
