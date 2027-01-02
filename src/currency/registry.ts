import { Currency } from "./Currency";
import { InvalidArgumentError } from "../errors/InvalidArgumentError";

const registry: Map<string, Currency> = new Map();

/** Other spellings of a code, such as "wETH" for WETH. */
const aliases: Map<string, string> = new Map();

/** Decimals of the built-in ISO 4217 currencies. These cannot be redefined. */
const isoDecimals: Map<string, number> = new Map();

/**
 * @throws {InvalidArgumentError} If the decimals are not a whole number of zero
 * or more. An amount in such a currency could not be calculated or written.
 */
export function assertDecimals({ code, decimals }: Currency): void {
  if (!Number.isSafeInteger(decimals) || decimals < 0) {
    throw new InvalidArgumentError(
      `Decimals of ${code} must be a whole number of zero or more, not ${String(decimals)}`,
    );
  }
}

/**
 * Registers a currency in the global registry, and freezes it. Changing the
 * decimals later would change the value of every amount in that currency.
 *
 * @param currency The currency to register.
 * @throws {InvalidArgumentError} If the code is a built-in ISO 4217 currency and
 * the decimals differ from the standard, or if the decimals are not a whole
 * number of zero or more.
 */
export function registerCurrency(currency: Currency): void {
  assertDecimals(currency);
  const standard = isoDecimals.get(currency.code);
  if (standard !== undefined && currency.decimals !== standard) {
    throw new InvalidArgumentError(
      `${currency.code} is an ISO 4217 currency with ${standard} decimals and cannot be redefined with ${currency.decimals}`,
    );
  }
  registry.set(currency.code, Object.freeze(currency));
}

/**
 * Fixes the decimals of every currency registered so far.
 * @internal Called once, after the ISO 4217 list has been registered.
 */
export function lockIsoCurrencies(): void {
  for (const { code, decimals } of registry.values()) {
    isoDecimals.set(code, decimals);
  }
}

/**
 * Lets a currency be found by the spelling it was defined with.
 *
 * Codes are not matched regardless of capitals, because that can change an
 * amount: GBp is a common code for pence. For the same reason, a built-in
 * ISO 4217 currency gets no other spelling.
 * @internal
 */
export function addAlias(spelling: string, code: string): void {
  if (spelling !== code && !isoDecimals.has(code)) aliases.set(spelling, code);
}

/**
 * The code a currency is registered with. Returns unknown codes as they are.
 * @internal
 */
export function canonicalCode(code: string): string {
  return registry.has(code) ? code : (aliases.get(code) ?? code);
}

/**
 * Retrieves a currency by its code.
 * @param code The currency code (e.g., "USD").
 * @returns The Currency object.
 * @throws Error if the currency is not found.
 */
export function getCurrency(code: string): Currency {
  const currency = registry.get(canonicalCode(code));
  if (!currency) {
    throw new InvalidArgumentError(`Currency '${code}' not found in registry.`);
  }
  return currency;
}

/**
 * Checks if a currency is registered.
 */
export function isCurrencyRegistered(code: string): boolean {
  return registry.has(canonicalCode(code));
}

/**
 * Returns all registered currencies as a map.
 * @internal Use for testing only.
 */
export function getAllCurrencies(): Record<string, Currency> {
  return Object.fromEntries(registry);
}
