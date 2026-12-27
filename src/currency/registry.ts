import { Currency } from "./Currency";
import { InvalidArgumentError } from "../errors/InvalidArgumentError";

const registry: Map<string, Currency> = new Map();

/** Decimals of the built-in ISO 4217 currencies. These cannot be redefined. */
const isoDecimals: Map<string, number> = new Map();

/**
 * Registers a currency in the global registry, and freezes it. Changing the
 * decimals later would change the value of every amount in that currency.
 *
 * @param currency The currency to register.
 * @throws {InvalidArgumentError} If the code is a built-in ISO 4217 currency and
 * the decimals differ from the standard.
 */
export function registerCurrency(currency: Currency): void {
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
 * Retrieves a currency by its code.
 * @param code The currency code (e.g., "USD").
 * @returns The Currency object.
 * @throws Error if the currency is not found.
 */
export function getCurrency(code: string): Currency {
  const currency = registry.get(code);
  if (!currency) {
    throw new Error(`Currency '${code}' not found in registry.`);
  }
  return currency;
}

/**
 * Checks if a currency is registered.
 */
export function isCurrencyRegistered(code: string): boolean {
  return registry.has(code);
}

/**
 * Returns all registered currencies as a map.
 * @internal Use for testing only.
 */
export function getAllCurrencies(): Record<string, Currency> {
  return Object.fromEntries(registry);
}
