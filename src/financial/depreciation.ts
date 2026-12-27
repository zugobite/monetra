import { Money } from "../money/Money";
import {
  addRational,
  divideRational,
  scaleMinor,
  toRational,
} from "../money/decimal";
import { RoundingMode } from "../rounding/strategies";
import { InvalidArgumentError } from "../errors/InvalidArgumentError";
import { CurrencyMismatchError } from "../errors/CurrencyMismatchError";

function assertSameCurrency(cost: Money, salvageValue: Money): void {
  if (cost.currency.code !== salvageValue.currency.code) {
    throw new CurrencyMismatchError(
      cost.currency.code,
      salvageValue.currency.code,
    );
  }
}

export interface DepreciationOptions {
  cost: Money;
  salvageValue: Money;
  usefulLife: number; // in years
  rounding?: RoundingMode;
}

export interface DepreciationResult {
  annualDepreciation: Money;
  bookValueAtYear(year: number): Money;
  schedule(): { year: number; depreciation: Money; bookValue: Money }[];
}

/**
 * Calculates straight-line depreciation for an asset.
 *
 * Formula:
 * Annual Depreciation = (Cost - Salvage Value) / Useful Life
 * Book Value at Year N = Cost - (Annual Depreciation × N)
 *
 * The annual amount is rounded, so the final year takes whatever is left. The
 * book value at the end of the useful life is always exactly the salvage value.
 *
 * @param options - Configuration for depreciation calculation
 * @returns Object containing annual depreciation, book value calculator, and schedule generator
 * @throws {CurrencyMismatchError} If cost and salvage value currencies differ
 * @throws {InvalidArgumentError} If useful life is not positive or salvage value > cost
 */
export function straightLineDepreciation(
  options: DepreciationOptions,
): DepreciationResult {
  const {
    cost,
    salvageValue,
    usefulLife,
    rounding = RoundingMode.HALF_EVEN,
  } = options;

  assertSameCurrency(cost, salvageValue);

  if (!Number.isFinite(usefulLife) || usefulLife <= 0) {
    throw new InvalidArgumentError("Useful life must be positive");
  }

  if (salvageValue.greaterThan(cost)) {
    throw new InvalidArgumentError("Salvage value cannot be greater than cost");
  }

  const depreciableAmount = cost.subtract(salvageValue);
  const annualDepreciation = depreciableAmount.divide(usefulLife, { rounding });

  const result: DepreciationResult = {
    annualDepreciation,

    bookValueAtYear(year: number): Money {
      if (!Number.isFinite(year) || year < 0) {
        throw new InvalidArgumentError("Year must be non-negative");
      }
      if (year === 0) return cost;
      // The final year takes the amount lost to rounding
      if (year >= usefulLife) return salvageValue;

      const totalDepreciation = annualDepreciation.multiply(year, {
        rounding,
      });
      const bookValue = cost.subtract(totalDepreciation);

      // An annual amount that was rounded up can get there early
      if (bookValue.lessThan(salvageValue)) {
        return salvageValue;
      }
      return bookValue;
    },

    schedule(): { year: number; depreciation: Money; bookValue: Money }[] {
      const schedule = [];
      let previousBookValue = cost;
      const maxYears = Math.ceil(usefulLife);

      for (let year = 1; year <= maxYears; year++) {
        const currentBookValue = result.bookValueAtYear(year);
        const depreciation = previousBookValue.subtract(currentBookValue);

        schedule.push({
          year,
          depreciation,
          bookValue: currentBookValue,
        });

        previousBookValue = currentBookValue;
      }

      return schedule;
    },
  };

  return result;
}

/** Depreciation of one year or period, and the book value after it. */
export interface DepreciationPeriod {
  /** Counts from 1. */
  period: number;
  depreciation: Money;
  bookValue: Money;
}

function assertAsset(cost: Money, salvageValue: Money): void {
  assertSameCurrency(cost, salvageValue);
  if (salvageValue.isNegative() || salvageValue.greaterThan(cost)) {
    throw new InvalidArgumentError(
      "Salvage value must be between zero and the cost",
    );
  }
}

function assertWholeYears(usefulLife: number): void {
  if (!Number.isSafeInteger(usefulLife) || usefulLife < 1) {
    throw new InvalidArgumentError(
      "Useful life must be a whole number of years",
    );
  }
}

export interface DecliningBalanceOptions extends DepreciationOptions {
  /** Multiple of the straight-line rate. Defaults to 2, double-declining. */
  factor?: number;
  /**
   * Change to straight-line once that gives the larger amount, so the asset
   * reaches its salvage value at the end of its life. Defaults to true.
   */
  switchToStraightLine?: boolean;
}

/**
 * Declining-balance depreciation: a fixed share of the remaining book value
 * each year. The book value never drops below the salvage value.
 *
 * @throws {CurrencyMismatchError} If cost and salvage value currencies differ
 * @throws {InvalidArgumentError} If the life is not a whole number of years,
 * the factor is not positive, or the salvage value is not between zero and cost
 */
export function decliningBalanceDepreciation(
  options: DecliningBalanceOptions,
): DepreciationPeriod[] {
  const {
    cost,
    salvageValue,
    usefulLife,
    factor = 2,
    switchToStraightLine = true,
    rounding = RoundingMode.HALF_EVEN,
  } = options;
  assertAsset(cost, salvageValue);
  assertWholeYears(usefulLife);
  if (!Number.isFinite(factor) || factor <= 0) {
    throw new InvalidArgumentError("Factor must be positive");
  }

  const rate = divideRational(toRational(factor), toRational(usefulLife));
  const schedule: DepreciationPeriod[] = [];
  let bookValue = cost;
  for (let period = 1; period <= usefulLife; period++) {
    const remaining = bookValue.subtract(salvageValue);
    let amount = scaleMinor(bookValue.minor, rate, rounding);
    if (switchToStraightLine) {
      const straight = scaleMinor(
        remaining.minor,
        { numerator: 1n, denominator: BigInt(usefulLife - period + 1) },
        rounding,
      );
      if (straight > amount) amount = straight;
    }
    if (amount > remaining.minor) amount = remaining.minor;

    const depreciation = Money.fromMinor(amount, cost.currency);
    bookValue = bookValue.subtract(depreciation);
    schedule.push({ period, depreciation, bookValue });
  }
  return schedule;
}

/**
 * Sum-of-the-years'-digits depreciation. An asset with a life of 5 years loses
 * 5/15 of the depreciable amount in the first year, then 4/15, and so on.
 *
 * @throws {CurrencyMismatchError} If cost and salvage value currencies differ
 * @throws {InvalidArgumentError} If the life is not a whole number of years, or
 * the salvage value is not between zero and the cost
 */
export function sumOfYearsDigitsDepreciation(
  options: DepreciationOptions,
): DepreciationPeriod[] {
  assertWholeYears(options.usefulLife);
  const life = options.usefulLife;
  return unitsOfProductionDepreciation({
    cost: options.cost,
    salvageValue: options.salvageValue,
    totalUnits: (life * (life + 1)) / 2,
    unitsPerPeriod: Array.from({ length: life }, (_, i) => life - i),
    rounding: options.rounding,
  });
}

export interface UnitsOfProductionOptions {
  cost: Money;
  salvageValue: Money;
  /** Units the asset is expected to produce over its whole life. */
  totalUnits: number;
  /** Units produced in each period. */
  unitsPerPeriod: number[];
  rounding?: RoundingMode;
}

/**
 * Units-of-production depreciation, based on use instead of time. Once the
 * expected units are used up, the book value stays at the salvage value.
 *
 * @throws {CurrencyMismatchError} If cost and salvage value currencies differ
 * @throws {InvalidArgumentError} If the total is not positive, a period is
 * negative, or the salvage value is not between zero and the cost
 */
export function unitsOfProductionDepreciation(
  options: UnitsOfProductionOptions,
): DepreciationPeriod[] {
  const {
    cost,
    salvageValue,
    totalUnits,
    unitsPerPeriod,
    rounding = RoundingMode.HALF_EVEN,
  } = options;
  assertAsset(cost, salvageValue);
  if (!Number.isFinite(totalUnits) || totalUnits <= 0) {
    throw new InvalidArgumentError("Total units must be positive");
  }

  const total = toRational(totalUnits);
  const depreciable = cost.subtract(salvageValue).minor;
  let used = toRational(0);
  let bookValue = cost;
  return unitsPerPeriod.map((units, i) => {
    if (!Number.isFinite(units) || units < 0) {
      throw new InvalidArgumentError("Units must not be negative");
    }
    used = addRational(used, toRational(units));
    // Rounding the total so far keeps the periods adding up
    const share = divideRational(used, total);
    const soFar =
      share.numerator >= share.denominator
        ? depreciable
        : scaleMinor(depreciable, share, rounding);
    const next = cost.subtract(Money.fromMinor(soFar, cost.currency));
    const depreciation = bookValue.subtract(next);
    bookValue = next;
    return { period: i + 1, depreciation, bookValue };
  });
}
