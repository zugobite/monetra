/**
 * Allocates a monetary amount according to a list of ratios.
 *
 * Uses the "Largest Remainder Method" to ensure that the sum of the allocated
 * parts equals the original amount. Remainders are distributed to the parts
 * that had the largest fractional remainders during the division.
 *
 * @param amount - The total amount to allocate (in minor units).
 * @param ratios - An array of ratios (e.g., [1, 1] for 50/50 split).
 * @returns An array of allocated amounts (in minor units).
 * @throws {Error} If ratios are empty or total ratio is zero.
 */
export function allocate(amount: bigint, ratios: number[]): bigint[] {
  if (ratios.length === 0) {
    throw new Error("Cannot allocate to empty ratios");
  }

  if (ratios.every(Number.isSafeInteger)) {
    return allocateIntegers(amount, ratios);
  }

  return allocateDecimals(amount, ratios);
}

/**
 * Integer ratios are already exact. Skip the decimal-string parse and, when
 * the amount divides evenly, the remainder sort.
 */
function allocateIntegers(amount: bigint, ratios: number[]): bigint[] {
  const normalized = new Array<bigint>(ratios.length);
  let total = 0n;
  for (let i = 0; i < ratios.length; i++) {
    const ratio = BigInt(ratios[i]);
    normalized[i] = ratio;
    total += ratio;
  }

  if (total === 0n) {
    throw new Error("Total ratio must be greater than zero");
  }

  const shares = new Array<bigint>(ratios.length);
  let allocatedTotal = 0n;
  for (let i = 0; i < normalized.length; i++) {
    shares[i] = (amount * normalized[i]) / total;
    allocatedTotal += shares[i];
  }

  const leftOver = amount - allocatedTotal;
  if (leftOver === 0n) {
    return shares;
  }

  // Same distribution as the decimal path: only a positive leftover is
  // handed out, one minor unit at a time, largest remainder first.
  // Equal remainders keep their original order (stable sort).
  if (leftOver > 0n) {
    const remainders = new Array<bigint>(ratios.length);
    for (let i = 0; i < normalized.length; i++) {
      remainders[i] = (amount * normalized[i]) % total;
    }
    giveLargestRemainders(shares, remainders, leftOver);
  }

  return shares;
}

function allocateDecimals(amount: bigint, ratios: number[]): bigint[] {
  const scaledRatios = ratios.map((r) => {
    const s = r.toString();
    let exp = s.indexOf("e");
    if (exp === -1) exp = s.indexOf("E");
    if (exp !== -1) throw new Error("Scientific notation not supported");
    const dot = s.indexOf(".");
    const decimals = dot === -1 ? 0 : s.length - dot - 1;
    const digits = dot === -1 ? s : s.slice(0, dot) + s.slice(dot + 1);
    return { value: BigInt(digits), decimals };
  });

  let maxDecimals = 0;
  for (const ratio of scaledRatios) {
    if (ratio.decimals > maxDecimals) maxDecimals = ratio.decimals;
  }

  const normalizedRatios = scaledRatios.map((r) => {
    const factor = 10n ** BigInt(maxDecimals - r.decimals);
    return r.value * factor;
  });

  let total = 0n;
  for (const ratio of normalizedRatios) total += ratio;

  if (total === 0n) {
    throw new Error("Total ratio must be greater than zero");
  }

  const shares = new Array<bigint>(normalizedRatios.length);
  const remainders = new Array<bigint>(normalizedRatios.length);
  let allocatedTotal = 0n;

  for (let i = 0; i < normalizedRatios.length; i++) {
    const ratio = normalizedRatios[i];
    const product = amount * ratio;
    shares[i] = product / total;
    remainders[i] = product % total;
    allocatedTotal += shares[i];
  }

  const leftOver = amount - allocatedTotal;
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
