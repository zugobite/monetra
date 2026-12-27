import { InvalidArgumentError } from "../errors/InvalidArgumentError";
import { Money } from "../money/Money";
import { RoundingMode } from "../rounding/strategies";
import {
  computedToRational,
  divideRational,
  scaleMinor,
} from "../money/decimal";

export interface CompoundOptions {
  rate: number; // Annual rate (e.g., 0.07 for 7%)
  years: number;
  compoundingPerYear?: number; // Default: 12 (monthly)
  rounding?: RoundingMode;
}

/**
 * Growth factor `(1 + r/n)^(n*t)`.
 */
function growthFactor(options: CompoundOptions): number {
  const { rate, years, compoundingPerYear = 12 } = options;

  if (!Number.isFinite(compoundingPerYear) || compoundingPerYear <= 0) {
    throw new InvalidArgumentError(
      "Compounding per year must be a positive number",
    );
  }
  if (!Number.isFinite(rate) || !Number.isFinite(years)) {
    throw new InvalidArgumentError("Rate and years must be finite numbers");
  }

  const base = 1 + rate / compoundingPerYear;
  if (base <= 0) {
    throw new InvalidArgumentError(
      "Rate must be greater than -100% per compounding period",
    );
  }

  const factor = Math.pow(base, compoundingPerYear * years);
  if (!Number.isFinite(factor) || factor === 0) {
    throw new InvalidArgumentError(
      "Compound growth is outside the range that can be calculated",
    );
  }
  return factor;
}

/**
 * Calculates future value with compound interest.
 * FV = PV * (1 + r/n)^(n*t)
 *
 * @throws {InvalidArgumentError} If an option is not finite, the compounding
 * frequency is not positive, or the rate is -100% or less per period.
 */
export function futureValue(
  presentValue: Money,
  options: CompoundOptions,
): Money {
  const { rounding = RoundingMode.HALF_EVEN } = options;
  const factor = computedToRational(growthFactor(options));

  return Money.fromMinor(
    scaleMinor(presentValue.minor, factor, rounding),
    presentValue.currency,
  );
}

/**
 * Calculates present value (discounting).
 * PV = FV / (1 + r/n)^(n*t)
 *
 * @throws {InvalidArgumentError} If an option is not finite, the compounding
 * frequency is not positive, or the rate is -100% or less per period.
 */
export function presentValue(
  futureVal: Money,
  options: CompoundOptions,
): Money {
  const { rounding = RoundingMode.HALF_EVEN } = options;
  const factor = computedToRational(growthFactor(options));

  return Money.fromMinor(
    scaleMinor(
      futureVal.minor,
      divideRational({ numerator: 1n, denominator: 1n }, factor),
      rounding,
    ),
    futureVal.currency,
  );
}

// Alias for familiarity
export const compound = futureValue;
export const discount = presentValue;
