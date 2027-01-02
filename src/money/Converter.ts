import { Money } from "./Money";
import { Currency } from "../currency/Currency";
import {
  assertDecimals,
  canonicalCode,
  getCurrency,
} from "../currency/registry";
import { InvalidArgumentError } from "../errors";
import { RoundingMode, divideWithRounding } from "../rounding";
import { computedToRational, Rational } from "./decimal";
import { assertSameCurrency } from "./guards";

/**
 * Handles currency conversion using exchange rates.
 *
 * Rates on this converter are all quoted against its base currency.
 * To derive an A/C quote from two pair rates, including inverted pairs,
 * use `crossRate`.
 */
export class Converter {
  private rates: Record<string, number>;
  private base: string;
  private rationals = new Map<string, Rational>();

  /**
   * Creates a new Converter.
   *
   * @param base - The base currency code (e.g., "USD").
   * @param rates - A map of currency codes to exchange rates relative to the base.
   *                Example: { "EUR": 0.85, "GBP": 0.75 } (where 1 Base = 0.85 EUR).
   */
  constructor(base: string, rates: Record<string, number>) {
    this.base = canonicalCode(base);
    this.rates = { ...rates };
    for (const [spelling, rate] of Object.entries(rates)) {
      const code = canonicalCode(spelling);
      if (this.rates[code] === undefined) this.rates[code] = rate;
    }

    // Ensure base rate is 1
    if (this.rates[this.base] === undefined) this.rates[this.base] = 1;
  }

  /**
   * Converts a Money object to a target currency.
   *
   * @param money - The Money object to convert.
   * @param toCurrency - The target currency (code or object).
   * @returns A new Money object in the target currency.
   * @throws {InvalidArgumentError} If exchange rates are missing.
   * @throws {InvalidPrecisionError} If the target has the same code as the amount but other decimals.
   * @throws {InvalidArgumentError} If a rate used in the conversion is not a finite number greater than zero.
   */
  convert(money: Money, toCurrency: Currency | string): Money {
    const targetCurrency =
      typeof toCurrency === "string" ? getCurrency(toCurrency) : toCurrency;

    if (money.currency.code === targetCurrency.code) {
      // USDC has 6 decimals on Ethereum and 18 on BNB Chain
      assertSameCurrency(money, Money.zero(targetCurrency));
      return money;
    }
    assertDecimals(targetCurrency);

    const fromRate = this.rational(money.currency.code);
    const toRate = this.rational(targetCurrency.code);

    if (fromRate === undefined || toRate === undefined) {
      throw new InvalidArgumentError(
        `Exchange rate missing for conversion from ${money.currency.code} to ${targetCurrency.code}`,
      );
    }

    // targetMinor = sourceMinor * (to / from) * 10^(targetDecimals - sourceDecimals)
    const decimalShift = targetCurrency.decimals - money.currency.decimals;
    let numerator = money.minor * toRate.numerator * fromRate.denominator;
    let denominator = toRate.denominator * fromRate.numerator;
    if (decimalShift > 0) {
      numerator *= 10n ** BigInt(decimalShift);
    } else if (decimalShift < 0) {
      denominator *= 10n ** BigInt(-decimalShift);
    }

    const minor =
      numerator % denominator === 0n
        ? numerator / denominator
        : divideWithRounding(numerator, denominator, RoundingMode.HALF_EVEN);
    return Money.fromMinor(minor, targetCurrency);
  }

  /**
   * A rate is parsed once per currency. Missing rates stay missing.
   * Zero, negative, and non-finite rates throw on use.
   */
  private rational(code: string): Rational | undefined {
    if (this.rates[code] === undefined) return undefined;
    const cached = this.rationals.get(code);
    if (cached) return cached;

    const rate = this.rates[code];
    if (!Number.isFinite(rate) || rate <= 0) {
      throw new InvalidArgumentError(
        "Exchange rate must be a finite number greater than zero",
      );
    }
    const rational = computedToRational(rate);
    this.rationals.set(code, rational);
    return rational;
  }
}
