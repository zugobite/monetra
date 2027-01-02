import { RoundingMode, divideWithRounding } from "../rounding";
import { RoundingRequiredError } from "../errors";
import { InvalidArgumentError } from "../errors/InvalidArgumentError";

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
  // An empty divisor counts as zero.
  if (typeof divisor === "string" && divisor.trim() === "") {
    throw new InvalidArgumentError("Division by zero");
  }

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

  const s =
    typeof multiplier === "string" ? multiplier.trim() : multiplier.toString();

  // `\d+\.?\d*` would take quadratic time on a long run of digits
  if (/^[+-]?(\d+(\.\d*)?|\.\d+)[eE]/.test(s)) {
    throw new InvalidArgumentError("Scientific notation not supported");
  }
  if (!/^[+-]?(\d+(\.\d*)?|\.\d+)$/.test(s)) {
    throw new InvalidArgumentError("Invalid number format");
  }

  const dot = s.indexOf(".");
  const integerPart = dot === -1 ? s : s.slice(0, dot);
  const fractionalPart = dot === -1 ? "" : s.slice(dot + 1);
  const denominator = 10n ** BigInt(fractionalPart.length);
  const numerator = BigInt(integerPart + fractionalPart);

  return { numerator, denominator };
}
