import { CurrencyMismatchError } from "../errors/CurrencyMismatchError";
import { InvalidArgumentError } from "../errors/InvalidArgumentError";
import { distribute } from "../money/allocation";
import { scaleMinor } from "../money/decimal";
import { Money } from "../money/Money";
import { RoundingMode } from "../rounding/strategies";

const DAY_MS = 86_400_000;

/** A promise to a customer that is priced on its own. */
export interface PerformanceObligation {
  id: string;
  /** What the good or service costs when it is sold separately. */
  standalonePrice: Money;
}

export interface AllocatedObligation extends PerformanceObligation {
  /** Share of the transaction price. */
  allocatedPrice: Money;
}

/**
 * Divides a contract price over its performance obligations, in proportion to
 * their standalone selling prices. This is step 4 of the revenue model in
 * ASC 606 and IFRS 15. The parts always add up to the contract price.
 *
 * @throws {CurrencyMismatchError} If a standalone price has another currency
 * @throws {InvalidArgumentError} If the price is negative, an ID repeats, or
 * the standalone prices are not positive in total
 */
export function allocateTransactionPrice(
  transactionPrice: Money,
  obligations: PerformanceObligation[],
): AllocatedObligation[] {
  if (transactionPrice.isNegative()) {
    throw new InvalidArgumentError("Transaction price must not be negative");
  }
  const { currency } = transactionPrice;
  let total = 0n;
  for (const { standalonePrice } of obligations) {
    if (standalonePrice.currency.code !== currency.code) {
      throw new CurrencyMismatchError(
        currency.code,
        standalonePrice.currency.code,
      );
    }
    if (standalonePrice.isNegative()) {
      throw new InvalidArgumentError("Standalone price must not be negative");
    }
    total += standalonePrice.minor;
  }
  if (total === 0n) {
    throw new InvalidArgumentError(
      "At least one obligation needs a standalone price",
    );
  }
  if (new Set(obligations.map(({ id }) => id)).size !== obligations.length) {
    throw new InvalidArgumentError("Obligation IDs must be unique");
  }

  const shares = distribute(
    transactionPrice.minor,
    obligations.map(({ standalonePrice }) => standalonePrice.minor),
  );
  return obligations.map(({ id, standalonePrice }, i) => ({
    id,
    standalonePrice,
    allocatedPrice: Money.fromMinor(shares[i], currency),
  }));
}

export interface RecognitionOptions {
  /** Total to recognize. Must not be negative. */
  amount: Money;
  /** First day of the service. Read as a UTC date. */
  serviceStart: Date;
  /** Last day of the service, which counts. Read as a UTC date. */
  serviceEnd: Date;
  rounding?: RoundingMode;
}

/** One calendar month of a recognition schedule. */
export interface RecognitionPeriod {
  /** First day of the service in this month, at midnight UTC. */
  start: Date;
  /** Last day of the service in this month, at midnight UTC. */
  end: Date;
  /** Recognized in this month. */
  amount: Money;
  /** Recognized so far, this month included. */
  recognized: Money;
  /** Still deferred after this month. */
  deferred: Money;
}

/**
 * Spreads an amount evenly over the days of a service, reported per calendar
 * month. Use it to recognize revenue over time (step 5 of ASC 606 and IFRS 15),
 * or to expense a prepayment.
 *
 * The total recognized is what gets rounded, so the months always add up to
 * the amount.
 *
 * @throws {InvalidArgumentError} If the amount is negative, a date is invalid,
 * or the service ends before it starts
 */
export function recognitionSchedule(
  options: RecognitionOptions,
): RecognitionPeriod[] {
  const {
    amount,
    serviceStart,
    serviceEnd,
    rounding = RoundingMode.HALF_EVEN,
  } = options;
  if (amount.isNegative()) {
    throw new InvalidArgumentError("Amount must not be negative");
  }
  for (const date of [serviceStart, serviceEnd]) {
    if (!(date instanceof Date) || Number.isNaN(date.getTime())) {
      throw new InvalidArgumentError("Service dates must be valid dates");
    }
  }
  const first = Math.floor(serviceStart.getTime() / DAY_MS);
  const last = Math.floor(serviceEnd.getTime() / DAY_MS);
  if (last < first) {
    throw new InvalidArgumentError("Service must not end before it starts");
  }

  const days = BigInt(last - first + 1);
  const schedule: RecognitionPeriod[] = [];
  let recognized = Money.zero(amount.currency);
  for (let day = first; day <= last;) {
    const start = new Date(day * DAY_MS);
    const nextMonth =
      Date.UTC(start.getUTCFullYear(), start.getUTCMonth() + 1, 1) / DAY_MS;
    const end = Math.min(nextMonth - 1, last);
    const total = Money.fromMinor(
      scaleMinor(
        amount.minor,
        { numerator: BigInt(end - first + 1), denominator: days },
        rounding,
      ),
      amount.currency,
    );
    schedule.push({
      start,
      end: new Date(end * DAY_MS),
      amount: total.subtract(recognized),
      recognized: total,
      deferred: amount.subtract(total),
    });
    recognized = total;
    day = end + 1;
  }
  return schedule;
}
