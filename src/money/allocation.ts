import { InvalidArgumentError } from "../errors/InvalidArgumentError";

/**
 * Allocates a monetary amount according to a list of ratios.
 *
 * Uses the "Largest Remainder Method" to ensure that the sum of the allocated
 * parts equals the original amount. Remainders are distributed to the parts
 * that had the largest fractional remainders during the division.
 *
 * A negative amount is the mirror image of the positive one, so a refund
 * splits exactly like the charge it reverses.
 *
 * @param amount - The total amount to allocate (in minor units).
 * @param ratios - An array of ratios (e.g., [1, 1] for 50/50 split).
 * @returns An array of allocated amounts (in minor units).
 * @throws {InvalidArgumentError} If ratios are empty or total ratio is zero.
 * @throws {InvalidArgumentError} If a ratio is not a finite number.
 */
export function allocate(amount: bigint, ratios: number[]): bigint[] {
  if (ratios.length === 0) {
    throw new InvalidArgumentError("Cannot allocate to empty ratios");
  }

  if (!ratios.every(Number.isFinite)) {
    throw new InvalidArgumentError("Allocation ratios must be finite numbers");
  }

  const weights = ratios.every(Number.isSafeInteger)
    ? ratios.map(BigInt)
    : decimalWeights(ratios);

  if (amount < 0n) {
    return distribute(-amount, weights).map((share) => -share);
  }
  return distribute(amount, weights);
}

/**
 * Scales decimal ratios to integers with a common denominator.
 */
function decimalWeights(ratios: number[]): bigint[] {
  const parsed = ratios.map((ratio) => {
    const s = ratio.toString();
    if (s.includes("e"))
      throw new InvalidArgumentError("Scientific notation not supported");
    const dot = s.indexOf(".");
    const decimals = dot === -1 ? 0 : s.length - dot - 1;
    const digits = dot === -1 ? s : s.slice(0, dot) + s.slice(dot + 1);
    return { value: BigInt(digits), decimals };
  });

  const maxDecimals = Math.max(...parsed.map((p) => p.decimals));
  return parsed.map((p) => p.value * 10n ** BigInt(maxDecimals - p.decimals));
}

/**
 * Splits a non-negative amount. Every share is rounded down first, so what is
 * left over is never negative and is always smaller than the number of shares
 * that were rounded.
 */
export function distribute(amount: bigint, weights: bigint[]): bigint[] {
  let total = 0n;
  for (const weight of weights) total += weight;

  if (total === 0n) {
    throw new InvalidArgumentError("Total ratio must be greater than zero");
  }
  if (total < 0n) {
    // [-1, -1] describes the same split as [1, 1].
    return distribute(
      amount,
      weights.map((weight) => -weight),
    );
  }

  const shares = new Array<bigint>(weights.length);
  const remainders = new Array<bigint>(weights.length);
  let leftOver = amount;
  for (let i = 0; i < weights.length; i++) {
    const product = amount * weights[i];
    let share = product / total;
    let remainder = product % total;
    if (remainder < 0n) {
      share -= 1n;
      remainder += total;
    }
    shares[i] = share;
    remainders[i] = remainder;
    leftOver -= share;
  }

  if (leftOver > 0n) {
    giveLargestRemainders(shares, remainders, leftOver);
  }
  return shares;
}

function giveLargestRemainders(
  shares: bigint[],
  remainders: bigint[],
  leftOver: bigint,
): void {
  const order = shares.map((_, index) => index);
  order.sort((a, b) => {
    if (remainders[b] > remainders[a]) return 1;
    if (remainders[b] < remainders[a]) return -1;
    return 0;
  });

  const count = Number(leftOver);
  for (let i = 0; i < count; i++) {
    shares[order[i]] += 1n;
  }
}
