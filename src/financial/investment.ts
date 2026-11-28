import { Money } from "../money/Money";
import { assertSameCurrency } from "../money/guards";
import { RoundingMode } from "../rounding/strategies";
import { CurrencyMismatchError } from "../errors/CurrencyMismatchError";
import { InvalidArgumentError } from "../errors/InvalidArgumentError";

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
 */
export function roi(initialValue: Money, finalValue: Money): number {
  if (initialValue.currency.code !== finalValue.currency.code) {
    throw new CurrencyMismatchError(
      initialValue.currency.code,
      finalValue.currency.code,
    );
  }

  const gain = finalValue.subtract(initialValue);
  return Number(gain.minor) / Number(initialValue.minor);
}

/**
 * Calculates Net Present Value of cash flows.
 */
export function npv(
  discountRate: number,
  cashFlows: Money[], // First is initial investment (usually negative)
): Money {
  if (cashFlows.length === 0) {
    throw new Error("At least one cash flow required");
  }

  const currency = cashFlows[0].currency;

  let total = Money.zero(currency);

  for (let i = 0; i < cashFlows.length; i++) {
    const discountFactor = Math.pow(1 + discountRate, i);
    const discounted = cashFlows[i].divide(discountFactor, {
      rounding: RoundingMode.HALF_EVEN,
    });
    total = total.add(discounted);
  }

  return total;
}

/**
 * Calculates Internal Rate of Return using Newton-Raphson method.
 * @returns The IRR as a decimal (e.g., 0.12 for 12%)
 */
export function irr(cashFlows: Money[], guess: number = 0.1): number {
  const values = cashFlows.map((cf) => Number(cf.minor));

  const maxIterations = 100;
  const tolerance = 1e-7;
  let rate = guess;

  for (let i = 0; i < maxIterations; i++) {
    let npvValue = 0;
    let derivative = 0;

    for (let j = 0; j < values.length; j++) {
      const denominator = Math.pow(1 + rate, j);
      npvValue += values[j] / denominator;

      if (j > 0) {
        derivative -= (j * values[j]) / Math.pow(1 + rate, j + 1);
      }
    }

    const newRate = rate - npvValue / derivative;

    if (Math.abs(newRate - rate) < tolerance) {
      return newRate;
    }

    rate = newRate;
  }

  throw new Error("IRR calculation did not converge");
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
