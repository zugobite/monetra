import { InvalidArgumentError } from "../errors/InvalidArgumentError";
import { Money } from "../money/Money";
import { RoundingMode } from "../rounding/strategies";
import {
  addRational,
  divideRational,
  multiplyRational,
  toRational,
} from "../money/decimal";
import { scaleByPower } from "./power";

export interface CompoundOptions {
  rate: number; // Annual rate (e.g., 0.07 for 7%)
  years: number;
  compoundingPerYear?: number; // Default: 12 (monthly)
  rounding?: RoundingMode;
}

/**
 * Growth factor `(1 + r/n)^(n*t)` as a float. It checks the options and gives
 * the size of the result, which is calculated without floats.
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

/** Multiplies by the growth factor, or divides by it, and rounds once. */
function compoundAmount(
  money: Money,
  options: CompoundOptions,
  direction: 1 | -1,
): Money {
  const growth = growthFactor(options);
  const {
    rate,
    years,
    compoundingPerYear = 12,
    rounding = RoundingMode.HALF_EVEN,
  } = options;

  const perYear = toRational(compoundingPerYear);
  const base = addRational(
    toRational(1),
    divideRational(toRational(rate), perYear),
  );
  const periods = multiplyRational(perYear, toRational(years * direction));
  return Money.fromMinor(
    scaleByPower(money.minor, base, periods, growth, rounding),
    money.currency,
  );
}

/**
 * Calculates future value with compound interest.
 * FV = PV * (1 + r/n)^(n*t)
 *
 * The result is exact and rounded once. For part of a compounding period the
 * factor is irrational, and is calculated with more digits than the amount has.
 *
 * @throws {InvalidArgumentError} If an option is not finite, the compounding
 * frequency is not positive, or the rate is -100% or less per period.
 */
export function futureValue(
  presentValue: Money,
  options: CompoundOptions,
): Money {
  return compoundAmount(presentValue, options, 1);
}

/**
 * Calculates present value (discounting).
 * PV = FV / (1 + r/n)^(n*t)
 *
 * Exact in the same way as {@link futureValue}.
 *
 * @throws {InvalidArgumentError} If an option is not finite, the compounding
 * frequency is not positive, or the rate is -100% or less per period.
 */
export function presentValue(
  futureVal: Money,
  options: CompoundOptions,
): Money {
  return compoundAmount(futureVal, options, -1);
}

// Alias for familiarity
export const compound = futureValue;
export const discount = presentValue;
