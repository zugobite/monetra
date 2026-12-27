import { Money } from "../money/Money";
import { assertSameCurrency } from "../money/guards";

/**
 * Inputs for calculating current, quick, and cash ratios together.
 */
export interface LiquidityInputs {
  currentAssets: Money;
  currentLiabilities: Money;
  inventory: Money;
  cash: Money;
}

/**
 * Current, quick, and cash ratios as dimensionless numbers.
 *
 * A value of `2` means 2:1 coverage, not 200%.
 */
export interface LiquidityResult {
  currentRatio: number;
  quickRatio: number;
  cashRatio: number;
}

/**
 * Typical healthy minimums for liquidity ratios.
 *
 * These are rules of thumb for general credit analysis. Acceptable levels
 * vary by industry: retailers and grocers often operate with lower current
 * ratios than software or services firms, and cash ratios depend on how
 * quickly receivables convert. Compare a company with its own history and
 * with peers before treating a miss as distress.
 *
 * - Current ratio: greater than 1.5
 * - Quick ratio: greater than 1.0
 * - Cash ratio: greater than 0.2
 */
export const HEALTHY_LIQUIDITY_RANGES = {
  currentRatio: 1.5,
  quickRatio: 1.0,
  cashRatio: 0.2,
} as const;

/**
 * Divides two same-currency amounts and returns a dimensionless ratio.
 *
 * Zero current liabilities return `Infinity`. A balance sheet with no
 * short-term obligations is not liquidity-constrained, so the ratio is
 * unbounded rather than an error. This matches `interestCoverage`, which
 * returns `Infinity` when interest expense is zero. The same result is
 * used when the numerator is also zero.
 *
 * Currency is checked before the zero-liability short circuit, so a
 * mismatched currency still throws when liabilities are zero.
 */
function ratioOf(numerator: Money, denominator: Money): number {
  assertSameCurrency(numerator, denominator);
  if (denominator.isZero()) {
    return Infinity;
  }
  return Number(numerator.minor) / Number(denominator.minor);
}

/**
 * Calculates the current ratio.
 *
 * Formula: Current Assets / Current Liabilities
 *
 * The result is a dimensionless number, not a percentage. `2` means
 * current assets cover current liabilities twice.
 *
 * When current liabilities are zero, returns `Infinity`. A firm with no
 * short-term obligations is not liquidity-constrained, so the ratio is
 * unbounded rather than an error. Currency is validated first: mismatched
 * currencies still throw when liabilities are zero. The same `Infinity`
 * result is used when current assets are also zero.
 *
 * A current ratio above 1.5 is a typical healthy range. That threshold
 * varies by industry.
 *
 * @param currentAssets - Assets expected to convert to cash within one year
 * @param currentLiabilities - Obligations due within one year
 * @returns The current ratio as a number, or `Infinity` when liabilities are zero
 * @throws {CurrencyMismatchError} If the amounts use different currencies
 */
export function currentRatio(
  currentAssets: Money,
  currentLiabilities: Money,
): number {
  return ratioOf(currentAssets, currentLiabilities);
}

/**
 * Calculates the quick (acid-test) ratio.
 *
 * Formula: (Current Assets - Inventory) / Current Liabilities
 *
 * Inventory is excluded because it is usually the least liquid current
 * asset. The result is a dimensionless number, not a percentage.
 *
 * When current liabilities are zero, returns `Infinity`. Currency is
 * validated first, including inventory. If inventory exceeds current assets
 * the ratio is negative.
 *
 * A quick ratio above 1.0 is a typical healthy range. That threshold
 * varies by industry.
 *
 * @param currentAssets - Assets expected to convert to cash within one year
 * @param inventory - Inventory included in current assets
 * @param currentLiabilities - Obligations due within one year
 * @returns The quick ratio as a number, or `Infinity` when liabilities are zero
 * @throws {CurrencyMismatchError} If any amounts use different currencies
 */
export function quickRatio(
  currentAssets: Money,
  inventory: Money,
  currentLiabilities: Money,
): number {
  const quickAssets = currentAssets.subtract(inventory);
  return ratioOf(quickAssets, currentLiabilities);
}

/**
 * Calculates the cash ratio.
 *
 * Formula: Cash & Cash Equivalents / Current Liabilities
 *
 * This is the most conservative liquidity ratio: only cash and cash
 * equivalents count as coverage. The result is a dimensionless number,
 * not a percentage.
 *
 * When current liabilities are zero, returns `Infinity`. Currency is
 * validated first. The same `Infinity` result is used when cash is also zero.
 *
 * A cash ratio above 0.2 is a typical healthy range. That threshold
 * varies by industry.
 *
 * @param cash - Cash and cash equivalents
 * @param currentLiabilities - Obligations due within one year
 * @returns The cash ratio as a number, or `Infinity` when liabilities are zero
 * @throws {CurrencyMismatchError} If the amounts use different currencies
 */
export function cashRatio(cash: Money, currentLiabilities: Money): number {
  return ratioOf(cash, currentLiabilities);
}

/**
 * Calculates the current, quick, and cash ratios together.
 *
 * Every amount must share one currency. Each ratio is a dimensionless
 * number, not a percentage. When current liabilities are zero, every
 * ratio is `Infinity`.
 *
 * Typical healthy ranges, which vary by industry:
 *
 * | Ratio   | Healthy range |
 * | ------- | ------------- |
 * | Current | > 1.5         |
 * | Quick   | > 1.0         |
 * | Cash    | > 0.2         |
 *
 * @param inputs - Current assets, current liabilities, inventory, and cash
 * @returns The three liquidity ratios
 * @throws {CurrencyMismatchError} If any amounts use different currencies
 */
export function liquidityRatios(inputs: LiquidityInputs): LiquidityResult {
  return {
    currentRatio: currentRatio(inputs.currentAssets, inputs.currentLiabilities),
    quickRatio: quickRatio(
      inputs.currentAssets,
      inputs.inventory,
      inputs.currentLiabilities,
    ),
    cashRatio: cashRatio(inputs.cash, inputs.currentLiabilities),
  };
}
