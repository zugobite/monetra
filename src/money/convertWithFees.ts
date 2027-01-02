import { Currency } from "../currency/Currency";
import { assertDecimals, getCurrency } from "../currency/registry";
import { InvalidArgumentError } from "../errors";
import { RoundingMode } from "../rounding";
import { Money } from "./Money";
import {
  addRational,
  computedToRational,
  divideRational,
  multiplyRational,
  Rational,
  scaleMinor,
  toRational,
} from "./decimal";

/**
 * Which side of the bid-ask quote to apply.
 *
 * - `"sell"` — selling the source currency. The quoted rate is the mid rate
 *   minus half the spread.
 * - `"buy"` — buying the source currency. The quoted rate is the mid rate
 *   plus half the spread.
 */
export type ConversionSide = "sell" | "buy";

/**
 * Options for {@link convertWithFees}.
 */
export interface ConversionOptions {
  /**
   * Amount to convert, in the source currency. Must be greater than zero.
   */
  amount: Money;

  /**
   * Target currency (code or object). Result amounts are denominated in this
   * currency.
   */
  to: Currency | string;

  /**
   * Mid-market rate in target major units per 1 source major unit.
   * `0.92` means 1 unit of the source currency is worth 0.92 of the target.
   */
  rate: number;

  /**
   * Percentage fee as a decimal fraction of the converted principal.
   * `0.03` means 3 percent, not 3. Applied after a source-currency flat fee
   * and before a target-currency flat fee. Defaults to 0.
   */
  feePercent?: number;

  /**
   * Fixed fee. The currency selects when it is deducted:
   *
   * - Source currency (`amount.currency`): deducted from the amount before
   *   conversion. Only the remainder is exchanged.
   * - Target currency (`to`): deducted after conversion and after the
   *   percentage fee.
   *
   * Any other currency is rejected.
   */
  flatFee?: Money;

  /**
   * Full bid-ask width in the same units as `rate` (ask minus bid).
   * Applied as a half-spread on the mid rate, not as the full width.
   * See {@link ConversionSide}. Defaults to 0.
   */
  spread?: number;

  /**
   * Which half of the spread to apply. Defaults to `"sell"`.
   */
  side?: ConversionSide;
}

/**
 * Result of {@link convertWithFees}.
 *
 * `grossAmount`, `fees`, and `netAmount` are in the target currency and
 * satisfy `grossAmount - fees = netAmount`.
 */
export interface ConversionResult {
  /**
   * Source amount converted at the mid rate, before the spread and before fees.
   */
  grossAmount: Money;

  /**
   * Total cost in the target currency: half-spread, percentage fee, and flat
   * fee. A source-currency flat fee is included at the quoted rate.
   *
   * On the buy side the half-spread is above the mid rate, so this spread
   * component is negative and `fees` can be negative when it outweighs the
   * other charges.
   */
  fees: Money;

  /**
   * Amount received after the half-spread, the percentage fee, and the flat fee.
   */
  netAmount: Money;

  /**
   * Target major units received per 1 source major unit, after minor-unit
   * rounding. With no flat fee this equals
   * `quotedRate × (1 - feePercent)` when that product lands on a minor unit.
   * `quotedRate` is `rate - spread / 2` when selling and `rate + spread / 2`
   * when buying.
   */
  effectiveRate: number;
}

/**
 * Converts money at a mid-market rate and returns the amount received after
 * a percentage fee, a flat fee, and a bid-ask half-spread.
 *
 * The flat fee's currency decides when it is taken. A fee in the source
 * currency is deducted before conversion. A fee in the target currency is
 * deducted after conversion and after the percentage fee.
 *
 * `spread` is the full bid-ask width. It is applied as a half-spread on the
 * mid rate: sell uses `rate - spread / 2`, buy uses `rate + spread / 2`.
 *
 * Conversion uses the same minor-unit formula as `Converter.convert`
 * (`sourceMinor × rate × 10^(targetDecimals - sourceDecimals)`) and the same
 * `HALF_EVEN` rounding. The rate is applied as an exact decimal so binary
 * float residue is not multiplied into minor units.
 *
 * @param options - Amount, target currency, mid rate, and optional costs.
 * @returns Gross amount, fees, net amount, and the realized effective rate.
 * @throws {InvalidArgumentError} If the amount, rate, fee, spread, side, or
 * flat-fee currency is not usable.
 */
export function convertWithFees(options: ConversionOptions): ConversionResult {
  const amount = options.amount;
  if (!(amount instanceof Money)) {
    throw new InvalidArgumentError("Amount must be a Money value");
  }
  if (!amount.isPositive()) {
    throw new InvalidArgumentError("Amount must be greater than zero");
  }

  const target = resolveCurrency(options.to);
  const feePercent = options.feePercent ?? 0;
  const spread = options.spread ?? 0;
  const side = resolveSide(options.side);

  assertRate(options.rate);
  assertFeePercent(feePercent);
  assertSpread(spread);

  const quoted = quotedRate(options.rate, spread, side);
  const flat = resolveFlatFee(options.flatFee, amount, target);
  const principal = flat.source ? amount.subtract(flat.source) : amount;

  const grossAmount = convertAtRate(
    amount,
    target,
    computedToRational(options.rate),
  );
  const converted = convertAtRate(principal, target, quoted);
  const percentFee =
    feePercent === 0
      ? Money.zero(target)
      : Money.fromMinor(
          scaleMinor(
            converted.minor,
            computedToRational(feePercent),
            RoundingMode.HALF_EVEN,
          ),
          target,
        );

  let netAmount = converted.subtract(percentFee);
  if (flat.target) {
    if (flat.target.greaterThan(netAmount)) {
      throw new InvalidArgumentError(
        "Target flat fee exceeds the converted amount remaining after the percentage fee",
      );
    }
    netAmount = netAmount.subtract(flat.target);
  }

  return {
    grossAmount,
    fees: grossAmount.subtract(netAmount),
    netAmount,
    effectiveRate: realizedRate(netAmount, amount),
  };
}

function resolveCurrency(currency: Currency | string): Currency {
  if (typeof currency === "string") {
    return getCurrency(currency);
  }
  if (!currency || typeof currency.code !== "string") {
    throw new InvalidArgumentError("Target currency is required");
  }
  assertDecimals(currency);
  return currency;
}

function resolveSide(side: ConversionSide | undefined): ConversionSide {
  if (side === undefined || side === "sell") {
    return "sell";
  }
  if (side === "buy") {
    return "buy";
  }
  throw new InvalidArgumentError('Side must be "sell" or "buy"');
}

function assertRate(rate: number): void {
  if (typeof rate !== "number" || !Number.isFinite(rate) || rate <= 0) {
    throw new InvalidArgumentError(
      "Rate must be a finite number greater than zero",
    );
  }
}

function assertFeePercent(feePercent: number): void {
  if (
    typeof feePercent !== "number" ||
    !Number.isFinite(feePercent) ||
    feePercent < 0 ||
    feePercent > 1
  ) {
    throw new InvalidArgumentError(
      "Fee percent must be a decimal from 0 to 1 inclusive (0.03 means 3%)",
    );
  }
}

function assertSpread(spread: number): void {
  if (typeof spread !== "number" || !Number.isFinite(spread) || spread < 0) {
    throw new InvalidArgumentError(
      "Spread must be a finite number greater than or equal to zero",
    );
  }
}

/**
 * Half-spread on the mid rate.
 * Sell: `rate - spread / 2`. Buy: `rate + spread / 2`.
 */
function quotedRate(
  rate: number,
  spread: number,
  side: ConversionSide,
): Rational {
  const mid = computedToRational(rate);
  const half = divideRational(
    computedToRational(spread),
    toRational(side === "buy" ? 2 : -2),
  );
  const quoted = addRational(mid, half);
  if (quoted.numerator <= 0n) {
    throw new InvalidArgumentError(
      "Spread is wider than the mid rate; half the spread would not leave a positive sell-side quoted rate",
    );
  }
  return quoted;
}

function resolveFlatFee(
  flatFee: Money | undefined,
  amount: Money,
  target: Currency,
): { source?: Money; target?: Money } {
  if (flatFee === undefined) {
    return {};
  }
  if (!(flatFee instanceof Money)) {
    throw new InvalidArgumentError("Flat fee must be a Money value");
  }
  if (flatFee.isZero()) {
    return {};
  }
  if (flatFee.isNegative()) {
    throw new InvalidArgumentError("Flat fee must not be negative");
  }

  if (flatFee.currency.code === amount.currency.code) {
    if (flatFee.greaterThan(amount)) {
      throw new InvalidArgumentError(
        "Source flat fee exceeds the amount being converted",
      );
    }
    return { source: flatFee };
  }

  if (flatFee.currency.code === target.code) {
    return { target: flatFee };
  }

  throw new InvalidArgumentError(
    `Flat fee currency ${flatFee.currency.code} must be the source currency (${amount.currency.code}) or the target currency (${target.code}). ` +
      "A source-currency flat fee is deducted before conversion; a target-currency flat fee is deducted after conversion.",
  );
}

/**
 * `targetMinor = sourceMinor × rate × 10^(targetDecimals - sourceDecimals)`,
 * rounded HALF_EVEN. Same formula as `Converter.convert`.
 */
function convertAtRate(amount: Money, target: Currency, rate: Rational): Money {
  const scale: Rational = {
    numerator: 10n ** BigInt(target.decimals),
    denominator: 10n ** BigInt(amount.currency.decimals),
  };
  const minor = scaleMinor(
    amount.minor,
    multiplyRational(rate, scale),
    RoundingMode.HALF_EVEN,
  );
  return Money.fromMinor(minor, target);
}

function realizedRate(net: Money, source: Money): number {
  const sourceMajor = Number(source.minor) / 10 ** source.currency.decimals;
  const netMajor = Number(net.minor) / 10 ** net.currency.decimals;
  return netMajor / sourceMajor;
}
