import { InvalidArgumentError } from "../../errors/InvalidArgumentError";
import { Money } from "../../money/Money";
import { assertSameCurrency } from "../../money/guards";

/**
 * Income-statement amounts required for profitability ratios.
 *
 * Pass costs as positive amounts. A loss is a negative `operatingIncome`
 * or `netIncome`. These are the fields the ratios use, not a full statement.
 */
export interface IncomeStatement {
  /** Net sales for the period. */
  revenue: Money;
  /** Cost of goods sold for the period, as a positive cost. */
  cogs: Money;
  /** Operating income. Negative when core operations lost money. */
  operatingIncome: Money;
  /** Net income after interest and tax. Negative for a net loss. */
  netIncome: Money;
}

/**
 * Balance-sheet amounts required for ROE and ROA.
 *
 * Equity and assets are the balances you supply (period-end, or an average
 * you computed yourself). These are not a full balance sheet.
 */
export interface BalanceSheet {
  totalAssets: Money;
  shareholdersEquity: Money;
}

/**
 * Profitability ratios as decimals. `0.15` means 15%.
 */
export interface ProfitabilityResult {
  /** (Revenue - COGS) / Revenue */
  grossMargin: number;
  /** Operating Income / Revenue */
  operatingMargin: number;
  /** Net Income / Revenue */
  netMargin: number;
  /** Net Income / Shareholders' Equity */
  roe: number;
  /** Net Income / Total Assets */
  roa: number;
}

function decimalRatio(numerator: Money, denominator: Money): number {
  return Number(numerator.minor) / Number(denominator.minor);
}

function assertNonZeroDenominator(amount: Money, label: string): void {
  if (amount.isZero()) {
    throw new InvalidArgumentError(`${label} cannot be zero`);
  }
}

/**
 * Gross margin: `(Revenue - COGS) / Revenue`.
 *
 * The share of revenue left after direct cost of goods sold. `0.38` means
 * 38 cents of gross profit per dollar of revenue. COGS is a positive cost;
 * when it exceeds revenue the margin is negative.
 *
 * @returns Decimal ratio (`0.15` for 15%).
 * @throws {CurrencyMismatchError} If `revenue` and `cogs` differ in currency.
 * @throws {InvalidArgumentError} If `revenue` is zero.
 */
export function grossMargin(revenue: Money, cogs: Money): number {
  assertSameCurrency(revenue, cogs);
  assertNonZeroDenominator(revenue, "Revenue");
  return decimalRatio(revenue.subtract(cogs), revenue);
}

/**
 * Operating margin: `Operating Income / Revenue`.
 *
 * Profit from core operations, before interest and tax, per dollar of
 * revenue. Negative operating income produces a negative margin.
 *
 * @returns Decimal ratio (`0.15` for 15%).
 * @throws {CurrencyMismatchError} If the amounts differ in currency.
 * @throws {InvalidArgumentError} If `revenue` is zero.
 */
export function operatingMargin(
  revenue: Money,
  operatingIncome: Money,
): number {
  assertSameCurrency(revenue, operatingIncome);
  assertNonZeroDenominator(revenue, "Revenue");
  return decimalRatio(operatingIncome, revenue);
}

/**
 * Net margin: `Net Income / Revenue`.
 *
 * Bottom-line profit after interest and tax, per dollar of revenue.
 * A net loss produces a negative margin.
 *
 * @returns Decimal ratio (`0.15` for 15%).
 * @throws {CurrencyMismatchError} If the amounts differ in currency.
 * @throws {InvalidArgumentError} If `revenue` is zero.
 */
export function netMargin(revenue: Money, netIncome: Money): number {
  assertSameCurrency(revenue, netIncome);
  assertNonZeroDenominator(revenue, "Revenue");
  return decimalRatio(netIncome, revenue);
}

/**
 * Return on equity: `Net Income / Shareholders' Equity`.
 *
 * Profit per dollar of book equity. A higher value can reflect stronger
 * margins or higher leverage. Negative equity is defined and inverts the
 * sign: profit over negative equity is a negative ROE.
 *
 * @returns Decimal ratio (`0.15` for 15%).
 * @throws {CurrencyMismatchError} If the amounts differ in currency.
 * @throws {InvalidArgumentError} If `equity` is zero.
 */
export function returnOnEquity(netIncome: Money, equity: Money): number {
  assertSameCurrency(netIncome, equity);
  assertNonZeroDenominator(equity, "Shareholders' equity");
  return decimalRatio(netIncome, equity);
}

/**
 * Return on assets: `Net Income / Total Assets`.
 *
 * Profit per dollar of assets, independent of how those assets were
 * financed. A net loss produces a negative ROA.
 *
 * @returns Decimal ratio (`0.15` for 15%).
 * @throws {CurrencyMismatchError} If the amounts differ in currency.
 * @throws {InvalidArgumentError} If `totalAssets` is zero.
 */
export function returnOnAssets(netIncome: Money, totalAssets: Money): number {
  assertSameCurrency(netIncome, totalAssets);
  assertNonZeroDenominator(totalAssets, "Total assets");
  return decimalRatio(netIncome, totalAssets);
}

/**
 * Calculates gross margin, operating margin, net margin, ROE, and ROA.
 *
 * Every amount must share one currency. Results are decimals (`0.15` for
 * 15%). Negative income yields a negative ratio. Zero revenue, equity, or
 * total assets throws.
 *
 * @throws {CurrencyMismatchError} If any amount uses a different currency.
 * @throws {InvalidArgumentError} If revenue, equity, or total assets is zero.
 */
export function profitabilityRatios(
  income: IncomeStatement,
  balance: BalanceSheet,
): ProfitabilityResult {
  assertSameCurrency(income.revenue, income.cogs);
  assertSameCurrency(income.revenue, income.operatingIncome);
  assertSameCurrency(income.revenue, income.netIncome);
  assertSameCurrency(income.revenue, balance.shareholdersEquity);
  assertSameCurrency(income.revenue, balance.totalAssets);

  return {
    grossMargin: grossMargin(income.revenue, income.cogs),
    operatingMargin: operatingMargin(income.revenue, income.operatingIncome),
    netMargin: netMargin(income.revenue, income.netIncome),
    roe: returnOnEquity(income.netIncome, balance.shareholdersEquity),
    roa: returnOnAssets(income.netIncome, balance.totalAssets),
  };
}
