import { InvalidArgumentError } from "../errors/InvalidArgumentError";
import { RoundingMode, divideWithRounding } from "../rounding";

/**
 * An exact fraction. The denominator is always positive.
 */
export interface Rational {
  numerator: bigint;
  denominator: bigint;
}

/**
 * Significant digits kept from a float that was computed rather than typed.
 *
 * A double carries 15 reliable decimal digits. The ones after that are binary
 * residue: `1.1 ** 2` is `1.2100000000000002`. Left in place, that residue
 * moves an exact half cent off the tie and rounds it the wrong way.
 */
const COMPUTED_FLOAT_DIGITS = 15;

const DECIMAL_PATTERN = /^([+-]?)(\d*)(?:\.(\d*))?(?:[eE]([+-]?\d+))?$/;

function parseDecimal(text: string): Rational {
  const match = DECIMAL_PATTERN.exec(text);
  const integer = match?.[2] ?? "";
  const fraction = match?.[3] ?? "";
  if (!match || integer.length + fraction.length === 0) {
    throw new InvalidArgumentError(`"${text}" is not a decimal number`);
  }

  const digits = BigInt(integer + fraction);
  const signed = match[1] === "-" ? -digits : digits;
  const scale = fraction.length - Number(match[4] ?? 0);
  return scale >= 0
    ? { numerator: signed, denominator: 10n ** BigInt(scale) }
    : { numerator: signed * 10n ** BigInt(-scale), denominator: 1n };
}

/**
 * The exact value of a number as it is written: `0.07` is 7/100, not the
 * nearest double. Exponent notation such as `1e-7` is accepted.
 *
 * @throws {InvalidArgumentError} If the value is not finite.
 */
export function toRational(value: number): Rational {
  if (typeof value !== "number" || !Number.isFinite(value)) {
    throw new InvalidArgumentError(`${String(value)} is not a finite number`);
  }
  return parseDecimal(String(value));
}

/**
 * The value of a float that came out of a calculation, with binary residue
 * removed. See {@link COMPUTED_FLOAT_DIGITS}.
 *
 * @throws {InvalidArgumentError} If the value is not finite.
 */
export function computedToRational(value: number): Rational {
  if (typeof value !== "number" || !Number.isFinite(value)) {
    throw new InvalidArgumentError(`${String(value)} is not a finite number`);
  }
  return parseDecimal(value.toPrecision(COMPUTED_FLOAT_DIGITS));
}

/**
 * The value of an amount given as a number, for a currency with this many
 * decimals.
 *
 * Binary residue is removed as in {@link computedToRational}, unless 15 digits
 * are too few to reach the minor unit. A large amount then keeps every digit
 * that JavaScript prints: `12345678901234.56` has 16.
 *
 * @throws {InvalidArgumentError} If the value is not finite.
 */
export function amountToRational(value: number, decimals: number): Rational {
  const exact = toRational(value);
  const size = Math.abs(value);
  const integerDigits = size < 1 ? 0 : Math.floor(Math.log10(size)) + 1;
  return integerDigits + decimals > COMPUTED_FLOAT_DIGITS
    ? exact
    : computedToRational(value);
}

/** `a / b` as an exact fraction. */
export function divideRational(a: Rational, b: Rational): Rational {
  if (b.numerator === 0n) {
    throw new InvalidArgumentError("Division by zero");
  }
  const numerator = a.numerator * b.denominator;
  const denominator = a.denominator * b.numerator;
  return denominator < 0n
    ? { numerator: -numerator, denominator: -denominator }
    : { numerator, denominator };
}

/** `a * b` as an exact fraction. */
export function multiplyRational(a: Rational, b: Rational): Rational {
  return {
    numerator: a.numerator * b.numerator,
    denominator: a.denominator * b.denominator,
  };
}

/** `a + b` as an exact fraction. */
export function addRational(a: Rational, b: Rational): Rational {
  return {
    numerator: a.numerator * b.denominator + b.numerator * a.denominator,
    denominator: a.denominator * b.denominator,
  };
}

/**
 * Multiplies minor units by an exact fraction and rounds once.
 */
export function scaleMinor(
  minor: bigint,
  factor: Rational,
  rounding: RoundingMode,
): bigint {
  return divideWithRounding(
    minor * factor.numerator,
    factor.denominator,
    rounding,
  );
}
