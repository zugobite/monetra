import { getCurrency } from "../currency/registry";
import { Money } from "../money/Money";
import { InvalidArgumentError } from "../errors/InvalidArgumentError";
import { LEDGER_HASH_VERSION } from "./verification";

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
 * Copies the metadata of a new entry the way JSON would store it, and freezes
 * the copy. An entry must not change when the caller later edits the object it
 * was created from, or its hash stops matching. It also has to survive a
 * snapshot, because an entry cannot be removed.
 *
 * Dates and Money stay what they are. Other objects become what their `toJSON`
 * returns, or a plain object with their fields.
 *
 * @throws {InvalidArgumentError} If a value cannot be stored: a BigInt, a Map, a
 * Set, an object without readable fields, or an object that contains itself.
 */
export function storableCopy<T>(value: T): T {
  return copyField(value, "", new Set()) as T;
}

function copyField(
  value: unknown,
  field: string,
  parents: Set<object>,
): unknown {
  const refuse = (problem: string): never => {
    throw new InvalidArgumentError(
      `Ledger metadata field "${field}" cannot be stored: ${problem}`,
    );
  };
  if (typeof value === "bigint") refuse("use a string instead of a BigInt");
  if (value === null || typeof value !== "object") return value;
  if (value instanceof Date) return readonlyDate(value);
  if (value instanceof Money) return value;
  if (value instanceof Map || value instanceof Set) {
    refuse("use an object or array instead of a Map or Set");
  }
  if (parents.has(value)) refuse("the object contains itself");

  const copyInside = (item: unknown, key?: string) =>
    copyField(item, [field, key].filter(Boolean).join("."), parents);
  parents.add(value);
  let copy: unknown;
  const { toJSON } = value as { toJSON?: unknown };
  if (typeof toJSON === "function") {
    copy = copyInside(toJSON.call(value));
  } else if (Array.isArray(value)) {
    copy = Object.freeze(
      value.map((item, index) => copyInside(item, String(index))),
    );
  } else {
    const entries = Object.entries(value);
    const prototype = Object.getPrototypeOf(value);
    if (
      entries.length === 0 &&
      prototype !== null &&
      prototype !== Object.prototype
    ) {
      refuse(
        `a ${prototype.constructor?.name ?? "class"} has no fields to copy`,
      );
    }
    copy = Object.freeze(
      Object.fromEntries(
        entries.map(([key, item]) => [key, copyInside(item, key)]),
      ),
    );
  }
  // The same object may be used twice, as long as it is not inside itself
  parents.delete(value);
  return copy;
}

/**
 * Copies and freezes the metadata of a stored entry. Less strict than
 * {@link storableCopy}, so that snapshots of earlier versions still load.
 *
 * @throws {InvalidArgumentError} If a value is a Map or Set. Neither survives
 * JSON, so the hash could not cover what is inside.
 */
function frozenCopy<T>(value: T): T {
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

/**
 * A date as 2.3.0 stored it. That version accepted text such as "2024-01-01"
 * and numbers, and hashed them as they were. The result is a real `Date`, but
 * its JSON is still the stored value, so the hash keeps matching.
 */
function reviveUncheckedDate(value: unknown): Date {
  // The moment comes from what the hash covers, also for a Date
  const stored: unknown = value instanceof Date ? value.toJSON() : value;
  if (typeof stored !== "string" && typeof stored !== "number") {
    throw new InvalidArgumentError("Snapshot contains an invalid date");
  }
  const date = new Date(stored);
  if (Number.isNaN(date.getTime())) {
    throw new InvalidArgumentError("Snapshot contains an invalid date");
  }
  if (stored === date.toISOString()) return readonlyDate(date);
  Object.setPrototypeOf(date, readonlyDatePrototype);
  return Object.freeze(
    Object.defineProperty(date, "toJSON", { value: () => stored }),
  );
}

/** Rebuilds the metadata of an entry. `dateKey` names the field with its date. */
export function reviveMetadata<T extends object>(
  metadata: T,
  dateKey: keyof T,
  hashVersion: number | undefined,
): Readonly<T> {
  const copy = frozenCopy({ ...metadata });
  const date = metadata[dateKey];
  if (date === undefined) return copy;
  const revive =
    hashVersion === LEDGER_HASH_VERSION ? reviveDate : reviveUncheckedDate;
  // Replacing a value keeps the key order, which older hashes depend on
  return Object.freeze({ ...copy, [dateKey]: revive(date) });
}
