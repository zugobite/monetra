import { getCurrency } from "../currency/registry";
import { Money } from "../money/Money";
import { InvalidArgumentError } from "../errors/InvalidArgumentError";

const DATE_SETTERS = Object.getOwnPropertyNames(Date.prototype).filter((name) =>
  name.startsWith("set"),
);

/** Freezing a date does not stop `setTime` and the like, so these throw. */
const readonlyDatePrototype: Date = Object.create(
  Date.prototype,
  Object.fromEntries(
    DATE_SETTERS.map((name) => [
      name,
      {
        value: () => {
          throw new TypeError("Dates in a ledger entry cannot be changed");
        },
      },
    ]),
  ),
);

/** A copy of the date without working setters. It is still a `Date`. */
export function readonlyDate(date: Date): Date {
  return Object.freeze(
    Object.setPrototypeOf(new Date(date.getTime()), readonlyDatePrototype),
  );
}

/**
 * Copies plain objects, arrays and dates, and freezes the copies. An entry must
 * not change when the caller later edits the object it was created from, or its
 * hash stops matching.
 *
 * @throws {InvalidArgumentError} If a value is a Map or Set. Neither survives
 * JSON, so the hash could not cover what is inside.
 */
export function frozenCopy<T>(value: T): T {
  if (value instanceof Date) {
    return readonlyDate(value) as T;
  }
  if (value instanceof Map || value instanceof Set) {
    throw new InvalidArgumentError(
      "Ledger metadata cannot contain a Map or Set. Use an object or array",
    );
  }
  if (Array.isArray(value)) {
    return Object.freeze(value.map(frozenCopy)) as T;
  }
  if (value !== null && typeof value === "object") {
    const prototype = Object.getPrototypeOf(value);
    if (prototype === Object.prototype || prototype === null) {
      return Object.freeze(
        Object.fromEntries(
          Object.entries(value).map(([key, item]) => [key, frozenCopy(item)]),
        ),
      ) as T;
    }
  }
  return value;
}

/** Accepts a Money, or the object `JSON.parse` leaves in its place. */
export function reviveMoney(value: unknown): Money {
  let revived = Money.reviver("", value);
  if (
    !(revived instanceof Money) &&
    value !== null &&
    typeof value === "object"
  ) {
    // Tolerate a payload without a precision.
    const { amount, currency } = value as {
      amount?: string;
      currency?: string;
    };
    if (
      typeof amount === "string" &&
      typeof currency === "string" &&
      !("precision" in value)
    ) {
      revived = Money.reviver("", {
        amount,
        currency,
        precision: getCurrency(currency).decimals,
      });
    }
  }
  if (!(revived instanceof Money)) {
    throw new InvalidArgumentError("Snapshot contains an invalid amount");
  }
  return revived;
}

/** Accepts a Date, or the ISO string `JSON.parse` leaves in its place. */
export function reviveDate(value: unknown): Date {
  const date = new Date(value as Date | string);
  if (
    !(value instanceof Date || typeof value === "string") ||
    Number.isNaN(date.getTime())
  ) {
    throw new InvalidArgumentError("Snapshot contains an invalid date");
  }
  return readonlyDate(date);
}
