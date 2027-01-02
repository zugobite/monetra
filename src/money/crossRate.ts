import { Currency } from "../currency/Currency";
import { canonicalCode } from "../currency/registry";
import { InvalidArgumentError } from "../errors/InvalidArgumentError";

/**
 * A quoted exchange rate in market convention.
 *
 * `rate` is how many units of `quote` equal one unit of `base`
 * (the pair `base/quote`). Either orientation of a pair is accepted
 * by {@link crossRate}; `USD/EUR` is the inverse of `EUR/USD`.
 */
export interface QuotedRate {
  /** Currency being priced. */
  base: Currency | string;
  /** Currency the price is expressed in. */
  quote: Currency | string;
  /** Units of `quote` per 1 unit of `base`. Must be a positive finite number. */
  rate: number;
}

/**
 * Disagreement between an implied cross and an observed direct quote.
 *
 * Returned only when the relative gap exceeds the tolerance. Absence of a
 * warning means the quotes agree within that tolerance.
 */
export interface ArbitrageWarning {
  /** Cross implied by the two legs, in quote-per-base units. */
  implied: number;
  /** Observed direct quote, normalized to the same quote-per-base units. */
  direct: number;
  /**
   * Relative gap `|implied - direct| / direct`.
   * A value of `0.0001` is one basis point of the direct quote.
   */
  deviation: number;
}

/** Relative gap that still counts as agreement: 1 basis point of the direct quote. */
const DEFAULT_ARBITRAGE_TOLERANCE = 0.0001;

interface NormalizedQuote {
  base: string;
  quote: string;
  rate: number;
}

/**
 * Cross rate of two currencies quoted against the same common currency,
 * in the same orientation.
 *
 * `A/C = (A/B) / (C/B)`. For `EUR/GBP = (EUR/USD) / (GBP/USD)`, call
 * `crossRate(eurUsd, gbpUsd)`.
 *
 * Legs quoted in opposite directions need the {@link QuotedRate} overload,
 * which accepts either orientation of each pair.
 *
 * @param rateAB - Units of the common currency per 1 unit of A.
 * @param rateCB - Units of the common currency per 1 unit of C.
 * @returns Units of C per 1 unit of A.
 * @throws {InvalidArgumentError} If either rate is not a positive finite number.
 *
 * @example
 * // EUR/USD = 1.0852, GBP/USD = 1.2714 → EUR/GBP
 * crossRate(1.0852, 1.2714); // ≈ 0.8535
 */
export function crossRate(rateAB: number, rateCB: number): number;
/**
 * Derives `base/quote` from two rates that share one common currency.
 *
 * Each leg may be quoted in either direction. These are the same rate:
 *
 * - `{ base: EUR, quote: USD, rate: 1.0852 }` is EUR/USD
 * - `{ base: USD, quote: EUR, rate: 1 / 1.0852 }` is the inverted pair USD/EUR
 *
 * The two identities covered are `A/C = (A/B) / (C/B)` and `A/C = (A/B) × (B/C)`.
 *
 * @param base - Currency priced by the result (A in A/C). Accepts a {@link Currency} or its code.
 * @param quote - Currency the result is expressed in (C in A/C).
 * @param left - First leg. Must share exactly one currency with `right`.
 * @param right - Second leg.
 * @returns Units of `quote` per 1 unit of `base`.
 * @throws {InvalidArgumentError} If a rate is not positive, the legs do not share one common currency, or that common currency does not connect `base` to `quote`.
 *
 * @example
 * import { EUR, GBP, USD } from "monetra";
 *
 * // EUR/GBP from EUR/USD and GBP/USD
 * crossRate(
 *   EUR,
 *   GBP,
 *   { base: EUR, quote: USD, rate: 1.0852 },
 *   { base: GBP, quote: USD, rate: 1.2714 },
 * );
 *
 * @example
 * // Same cross when GBP/USD is held as the inverted pair USD/GBP
 * crossRate(
 *   "EUR",
 *   "GBP",
 *   { base: "EUR", quote: "USD", rate: 1.0852 },
 *   { base: "USD", quote: "GBP", rate: 1 / 1.2714 },
 * );
 */
export function crossRate(
  base: Currency | string,
  quote: Currency | string,
  left: QuotedRate,
  right: QuotedRate,
): number;
export function crossRate(
  baseOrRateAB: Currency | string | number,
  quoteOrRateCB: Currency | string | number,
  left?: QuotedRate,
  right?: QuotedRate,
): number {
  if (typeof baseOrRateAB === "number" || typeof quoteOrRateCB === "number") {
    if (typeof baseOrRateAB !== "number" || typeof quoteOrRateCB !== "number") {
      throw new InvalidArgumentError(
        "Pass two positive rates, or a currency pair with two quoted rates",
      );
    }
    if (left !== undefined || right !== undefined) {
      throw new InvalidArgumentError(
        "Numeric crossRate accepts only the two rates versus the common currency",
      );
    }
    assertPositiveRate(baseOrRateAB, "Rate A/B");
    assertPositiveRate(quoteOrRateCB, "Rate C/B");
    return baseOrRateAB / quoteOrRateCB;
  }

  if (left === undefined || right === undefined) {
    throw new InvalidArgumentError(
      "Cross rate requires two quoted rates that share a common currency",
    );
  }

  const base = currencyCode(baseOrRateAB);
  const quote = currencyCode(quoteOrRateCB);
  if (base === quote) {
    throw new InvalidArgumentError(
      "Cross rate requires two different currencies",
    );
  }

  const leftQuote = normalizeQuote(left, "Left rate");
  const rightQuote = normalizeQuote(right, "Right rate");
  return impliedCross(base, quote, leftQuote, rightQuote);
}

/**
 * Compares a direct quote with the cross implied by two legs that share a
 * common currency. The direct quote may itself be inverted.
 *
 * Returns a warning when `|implied - direct| / direct` is greater than
 * `tolerance`. Returns `undefined` when the quotes agree. This does not
 * throw for a discrepancy; a missing warning means the gap is within tolerance.
 *
 * @param base - Base currency of the pair being checked.
 * @param quote - Quote currency of the pair being checked.
 * @param left - First leg versus the common currency, either orientation.
 * @param right - Second leg versus the common currency, either orientation.
 * @param direct - Observed quote for `base/quote`, either orientation.
 * @param tolerance - Maximum relative gap that still counts as agreement. Defaults to `0.0001` (1 basis point of the direct quote).
 * @returns The discrepancy, or `undefined` when the direct quote agrees with the cross.
 * @throws {InvalidArgumentError} If the legs do not determine the pair, the direct quote is a different pair, or `tolerance` is not a non-negative finite number.
 *
 * @example
 * const warning = arbitrageWarning(
 *   EUR,
 *   GBP,
 *   { base: EUR, quote: USD, rate: 1.0852 },
 *   { base: GBP, quote: USD, rate: 1.2714 },
 *   { base: EUR, quote: GBP, rate: 0.86 },
 * );
 * if (warning) {
 *   // implied cross and the direct EUR/GBP quote disagree
 *   warning.deviation;
 * }
 */
export function arbitrageWarning(
  base: Currency | string,
  quote: Currency | string,
  left: QuotedRate,
  right: QuotedRate,
  direct: QuotedRate,
  tolerance: number = DEFAULT_ARBITRAGE_TOLERANCE,
): ArbitrageWarning | undefined {
  if (
    typeof tolerance !== "number" ||
    !Number.isFinite(tolerance) ||
    tolerance < 0
  ) {
    throw new InvalidArgumentError(
      "Arbitrage tolerance must be a non-negative finite number",
    );
  }

  const implied = crossRate(base, quote, left, right);
  const pairBase = currencyCode(base);
  const pairQuote = currencyCode(quote);
  const observed = normalizeQuote(direct, "Direct rate");
  const directRate = unitsPer(observed, pairBase, pairQuote);
  if (directRate === undefined) {
    throw new InvalidArgumentError(
      `Direct rate ${observed.base}/${observed.quote} is not a quote for ${pairBase}/${pairQuote}`,
    );
  }

  const deviation = Math.abs(implied - directRate) / directRate;
  if (deviation > tolerance) {
    return { implied, direct: directRate, deviation };
  }
  return undefined;
}

function impliedCross(
  base: string,
  quote: string,
  left: NormalizedQuote,
  right: NormalizedQuote,
): number {
  const shared = [left.base, left.quote].filter(
    (code) => code === right.base || code === right.quote,
  );

  if (shared.length === 0) {
    throw new InvalidArgumentError(
      `Rates ${left.base}/${left.quote} and ${right.base}/${right.quote} do not share a common currency`,
    );
  }
  if (shared.length > 1) {
    throw new InvalidArgumentError(
      `Rates ${left.base}/${left.quote} and ${right.base}/${right.quote} quote the same currencies. A cross rate needs a third, common currency`,
    );
  }

  const pivot = shared[0];
  const leftOther = left.base === pivot ? left.quote : left.base;
  const rightOther = right.base === pivot ? right.quote : right.base;
  const connects =
    (leftOther === base && rightOther === quote) ||
    (rightOther === base && leftOther === quote);

  if (!connects) {
    throw new InvalidArgumentError(
      `Cannot derive ${base}/${quote} from ${left.base}/${left.quote} and ${right.base}/${right.quote}; those rates share ${pivot} and cross ${leftOther} against ${rightOther}`,
    );
  }

  const baseLeg = leftOther === base ? left : right;
  const quoteLeg = baseLeg === left ? right : left;
  // Both legs contain `pivot` and the requested currency, so each factor is defined.
  return unitsPer(baseLeg, base, pivot)! * unitsPer(quoteLeg, pivot, quote)!;
}

/**
 * Units of `to` per 1 unit of `from` using this quote, or `undefined` when
 * the quote is a different pair.
 */
function unitsPer(
  quoted: NormalizedQuote,
  from: string,
  to: string,
): number | undefined {
  if (quoted.base === from && quoted.quote === to) {
    return quoted.rate;
  }
  if (quoted.quote === from && quoted.base === to) {
    return 1 / quoted.rate;
  }
  return undefined;
}

function normalizeQuote(quoted: QuotedRate, label: string): NormalizedQuote {
  if (quoted === null || typeof quoted !== "object") {
    throw new InvalidArgumentError(`${label} must be a quoted rate`);
  }
  const base = currencyCode(quoted.base);
  const quote = currencyCode(quoted.quote);
  assertPositiveRate(quoted.rate, label);
  if (base === quote) {
    throw new InvalidArgumentError(`${label} quotes ${base} against itself`);
  }
  return { base, quote, rate: quoted.rate };
}

function currencyCode(currency: Currency | string): string {
  if (typeof currency === "string") {
    if (currency.length === 0) {
      throw new InvalidArgumentError("Currency code must not be empty");
    }
    return canonicalCode(currency);
  }
  if (
    currency === null ||
    typeof currency !== "object" ||
    typeof currency.code !== "string" ||
    currency.code.length === 0
  ) {
    throw new InvalidArgumentError("Currency is missing a code");
  }
  return currency.code;
}

function assertPositiveRate(rate: number, label: string): void {
  if (typeof rate !== "number" || !Number.isFinite(rate) || rate <= 0) {
    throw new InvalidArgumentError(`${label} must be a positive finite number`);
  }
}
