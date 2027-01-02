import { Rational, scaleMinor, toRational } from "../money/decimal";
import { divideWithRounding, RoundingMode } from "../rounding";

/** Above this many bits, an exact power takes long and nobody sees the digits. */
const MAX_EXACT_BITS = 1_000_000;

/** Bits beyond the ones an amount needs, for a result that is not exact. */
const GUARD_BITS = 128;

function bitLength(value: bigint): number {
  return value.toString(16).length * 4;
}

function gcd(a: bigint, b: bigint): bigint {
  while (b !== 0n) [a, b] = [b, a % b];
  return a;
}

/** Rounds to the nearest whole number. The denominator is positive. */
function nearest(numerator: bigint, denominator: bigint): bigint {
  const doubled = 2n * numerator + denominator;
  const quotient = doubled / (2n * denominator);
  // BigInt division goes towards zero. This has to go down.
  return doubled < 0n && doubled % (2n * denominator) !== 0n
    ? quotient - 1n
    : quotient;
}

/** ln(numerator / denominator) × 2^bits, for a fraction between 1/2 and 2. */
function lnNearOne({ numerator, denominator }: Rational, bits: bigint): bigint {
  // ln(x) = 2 (z + z³/3 + z⁵/5 + …) with z = (x - 1) / (x + 1)
  const z = ((numerator - denominator) << bits) / (numerator + denominator);
  const square = (z * z) >> bits;
  let sum = 0n;
  let power = z;
  // A negative number shifted right stays at -1
  for (let n = 1n; power !== 0n && power !== -1n; n += 2n) {
    sum += power / n;
    power = (power * square) >> bits;
  }
  return 2n * sum;
}

/**
 * `base ^ exponent` for a positive base and a whole exponent. Undefined when
 * the exponent is not whole, or when the result would have over a million bits.
 */
function exactPower(base: Rational, exponent: Rational): Rational | undefined {
  if (exponent.numerator % exponent.denominator !== 0n) return undefined;
  const shared = gcd(base.numerator, base.denominator);
  const numerator = base.numerator / shared;
  const denominator = base.denominator / shared;

  const whole = exponent.numerator / exponent.denominator;
  const size = whole < 0n ? -whole : whole;
  const bits = Math.max(bitLength(numerator), bitLength(denominator));
  if (Number(size) * bits > MAX_EXACT_BITS) return undefined;
  return whole < 0n
    ? { numerator: denominator ** size, denominator: numerator ** size }
    : { numerator: numerator ** size, denominator: denominator ** size };
}

/**
 * `base ^ exponent` for a positive base, with a relative error far below
 * 2^-precision.
 */
function approximatePower(
  { numerator, denominator }: Rational,
  exponent: Rational,
  precision: number,
): Rational {
  // base^exponent = 2^(exponent × log2(base)), in whole numbers of 2^-bits
  const exponentBits = bitLength(exponent.numerator);
  const bits = BigInt(precision + exponentBits + GUARD_BITS);
  const shift = bitLength(numerator) - bitLength(denominator);
  const scaled =
    shift >= 0
      ? { numerator, denominator: denominator << BigInt(shift) }
      : { numerator: numerator << BigInt(-shift), denominator };
  const ln2 = lnNearOne(toRational(2), bits);
  // bitLength counts in fours, so the rest can be up to 16 away from 1
  let twos = BigInt(shift);
  while (scaled.numerator > scaled.denominator * 2n) {
    scaled.denominator *= 2n;
    twos++;
  }
  while (scaled.numerator * 2n < scaled.denominator) {
    scaled.numerator *= 2n;
    twos--;
  }
  const ln = lnNearOne(scaled, bits) + twos * ln2;
  const product = nearest(ln * exponent.numerator, exponent.denominator);

  const powerOfTwo = nearest(product, ln2);
  const rest = product - powerOfTwo * ln2;
  const one = 1n << bits;
  let sum = one;
  let term = one;
  for (let n = 1n; term !== 0n; n++) {
    // Division goes towards zero, so a negative term ends too
    term = (term * rest) / one / n;
    sum += term;
  }
  return powerOfTwo >= 0n
    ? { numerator: sum << powerOfTwo, denominator: one }
    : { numerator: sum, denominator: one << -powerOfTwo };
}

/** `base ^ exponent` for a positive base, exact where that is practical. */
export function power(
  base: Rational,
  exponent: Rational,
  precision: number,
): Rational {
  return (
    exactPower(base, exponent) ?? approximatePower(base, exponent, precision)
  );
}

/**
 * `minor × base ^ exponent`, rounded once.
 *
 * @param growth - Roughly what the power comes to. Large results need more bits.
 */
export function scaleByPower(
  minor: bigint,
  base: Rational,
  exponent: Rational,
  growth: number,
  rounding: RoundingMode,
): bigint {
  const exact = exactPower(base, exponent);
  if (exact) return scaleMinor(minor, exact, rounding);

  const precision =
    bitLength(minor < 0n ? -minor : minor) +
    Math.ceil(Math.abs(Math.log2(growth)));
  const factor = approximatePower(base, exponent, precision);

  // 1.21 ^ 0.5 is exactly 1.1, but comes out as 1.1 and a little. That may not
  // push a whole or half minor unit over the edge.
  const product = 2n * minor * factor.numerator;
  const halves = nearest(product, factor.denominator);
  const distance = product - halves * factor.denominator;
  const size = distance < 0n ? -distance : distance;
  return size << 64n < factor.denominator
    ? divideWithRounding(halves, 2n, rounding)
    : scaleMinor(minor, factor, rounding);
}
