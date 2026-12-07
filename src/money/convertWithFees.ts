import { Currency } from "../currency/Currency";
import { getCurrency } from "../currency/registry";
import { InvalidArgumentError } from "../errors";
import { RoundingMode } from "../rounding";
import { Money } from "./Money";

/**
 * Decimal places kept on the quoted rate before minor-unit rounding.
 * Wide enough for FX pipettes, and coarse enough to drop binary float dust.
 */
const RATE_DECIMALS = 12;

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
 * `HALF_EVEN` rounding. The rate is applied as a decimal string so binary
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
    decimalString(options.rate),
  );
  const converted = convertAtRate(principal, target, quoted);
  const percentFee =
    feePercent === 0
      ? Money.zero(target)
      : converted.multiply(decimalString(feePercent), {
          rounding: RoundingMode.HALF_EVEN,
        });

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
): string {
  const quoted =
    spread === 0
      ? decimalString(rate)
      : decimalString(side === "buy" ? rate + spread / 2 : rate - spread / 2);
  if (!isPositiveDecimal(quoted)) {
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
function convertAtRate(amount: Money, target: Currency, rate: string): Money {
  const scale = target.decimals - amount.currency.decimals;
  const multiplier = scaleDecimalString(rate, scale);
  const converted = amount.multiply(multiplier, {
    rounding: RoundingMode.HALF_EVEN,
  });
  if (amount.currency.code === target.code) {
    return converted;
  }
  return Money.fromMinor(converted.minor, target);
}

function realizedRate(net: Money, source: Money): number {
  const sourceMajor = Number(source.minor) / 10 ** source.currency.decimals;
  const netMajor = Number(net.minor) / 10 ** net.currency.decimals;
  return netMajor / sourceMajor;
}

function decimalString(value: number): string {
  const negative = value < 0;
  let fixed = Math.abs(value).toFixed(RATE_DECIMALS);
  fixed = fixed.replace(/(\.\d*?)0+$/, "$1").replace(/\.$/, "");
  if (fixed === "") {
    return "0";
  }
  return negative ? `-${fixed}` : fixed;
}

function isPositiveDecimal(decimal: string): boolean {
  return decimal !== "0" && !decimal.startsWith("-");
}

/**
 * Multiply a canonical decimal string by 10^power. `power` may be negative.
 */
function scaleDecimalString(decimal: string, power: number): string {
  const negative = decimal.startsWith("-");
  const unsigned = negative ? decimal.slice(1) : decimal;
  const [intRaw, fracRaw = ""] = unsigned.split(".");
  const digits = `${intRaw}${fracRaw}`;
  const point = intRaw.length + power;

  if (/^0+$/.test(digits)) {
    return "0";
  }

  let scaled: string;
  if (point <= 0) {
    scaled = `0.${"0".repeat(-point)}${digits}`;
  } else if (point >= digits.length) {
    scaled = `${digits}${"0".repeat(point - digits.length)}`;
  } else {
    scaled = `${digits.slice(0, point)}.${digits.slice(point)}`;
  }

  if (scaled.includes(".")) {
    scaled = scaled.replace(/0+$/, "").replace(/\.$/, "");
  }
  scaled = scaled.replace(/^0+(?=\d)/, "");
  if (scaled.startsWith(".")) {
    scaled = `0${scaled}`;
  }
  if (scaled === "") {
    scaled = "0";
  }
  return negative && scaled !== "0" ? `-${scaled}` : scaled;
}
