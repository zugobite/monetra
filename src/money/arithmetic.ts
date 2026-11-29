import { RoundingMode, divideWithRounding } from "../rounding";
import { RoundingRequiredError } from "../errors";

/**
 * Adds two BigInt values.
 */
export function add(a: bigint, b: bigint): bigint {
  return a + b;
}

/**
 * Subtracts two BigInt values.
 */
export function subtract(a: bigint, b: bigint): bigint {
  return a - b;
}

/**
 * Multiplies a BigInt amount by a multiplier.
 *
 * Handles fractional multipliers by converting them to a rational number (numerator/denominator).
 * If the result is not an integer, a rounding mode must be provided.
 *
 * @param amount - The amount to multiply.
 * @param multiplier - The multiplier (number or string).
 * @param rounding - Optional rounding mode.
 * @returns The result as a BigInt.
 * @throws {RoundingRequiredError} If rounding is needed but not provided.
 */
export function multiply(
  amount: bigint,
  multiplier: string | number,
  rounding?: RoundingMode,
): bigint {
  const { numerator, denominator } = parseMultiplier(multiplier);

  // result = amount * (numerator / denominator)
  // result = (amount * numerator) / denominator

  const product = amount * numerator;

  if (product % denominator === 0n) {
    return product / denominator;
  }

  if (!rounding) {
    throw new RoundingRequiredError(
      "multiply",
      Number(product) / Number(denominator),
    );
  }

  return divideWithRounding(product, denominator, rounding);
}

/**
 * Divides a BigInt amount by a divisor.
 *
 * @param amount - The amount to divide.
 * @param divisor - The divisor (number or string).
 * @param rounding - Optional rounding mode.
 * @returns The result as a BigInt.
 * @throws {RoundingRequiredError} If rounding is needed but not provided.
 */
export function divide(
  amount: bigint,
  divisor: string | number,
  rounding?: RoundingMode,
): bigint {
  const { numerator, denominator } = parseMultiplier(divisor);

  // result = amount / (numerator / denominator)
  // result = (amount * denominator) / numerator

  const product = amount * denominator;

  if (product % numerator === 0n) {
    return product / numerator;
  }

  if (!rounding) {
    throw new RoundingRequiredError(
      "divide",
      Number(product) / Number(numerator),
    );
  }

  return divideWithRounding(product, numerator, rounding);
}

/**
 * Decimal places kept when a floating exchange rate is stored as a rational.
 * Matches `convertWithFees`: wide enough for FX pipettes, coarse enough to
 * drop binary float dust.
 */
export const RATE_DECIMALS = 12;

/**
 * Turns a positive finite rate into a rational at {@link RATE_DECIMALS}.
 * The denominator is always `10 ** RATE_DECIMALS`.
 */
export function rateToRational(rate: number): {
  numerator: bigint;
  denominator: bigint;
} {
  const fixed = rate.toFixed(RATE_DECIMALS);
  const dot = fixed.indexOf(".");
  let digits = fixed.slice(0, dot) + fixed.slice(dot + 1);
  digits = digits.replace(/^0+/, "");
  if (digits === "" || digits === "-") {
    digits = "0";
  }
  return {
    numerator: BigInt(digits),
    denominator: 10n ** BigInt(RATE_DECIMALS),
  };
}

function parseMultiplier(multiplier: string | number): {
  numerator: bigint;
  denominator: bigint;
} {
  // Safe integers are already exact minor-unit factors. `2` and `3` never
  // need a decimal string. Values outside the safe range fall through so
  // scientific notation still throws.
  if (typeof multiplier === "number" && Number.isSafeInteger(multiplier)) {
    return { numerator: BigInt(multiplier), denominator: 1n };
  }

  const s = typeof multiplier === "string" ? multiplier : multiplier.toString();

  let exp = s.indexOf("e");
  if (exp === -1) exp = s.indexOf("E");
  if (exp !== -1) {
    throw new Error("Scientific notation not supported");
  }

  const dot = s.indexOf(".");
  if (dot !== -1 && s.indexOf(".", dot + 1) !== -1) {
    throw new Error("Invalid number format");
  }

  const integerPart = dot === -1 ? s : s.slice(0, dot);
  const fractionalPart = dot === -1 ? "" : s.slice(dot + 1);
  const denominator = 10n ** BigInt(fractionalPart.length);
  const numerator = BigInt(integerPart + fractionalPart);

  return { numerator, denominator };
}
