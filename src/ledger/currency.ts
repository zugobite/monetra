import { Currency } from "../currency/Currency";
import {
  canonicalCode,
  getCurrency,
  isCurrencyRegistered,
} from "../currency/registry";
import { InvalidArgumentError } from "../errors/InvalidArgumentError";
import { InvalidPrecisionError } from "../errors/InvalidPrecisionError";

/**
 * The code of the currency a ledger or account is kept in.
 *
 * Ledgers store only the code, also in a snapshot, and look up the decimals in
 * the registry. A currency object has to agree with what is registered, or the
 * balances would come out wrong, or not at all.
 *
 * @throws {InvalidArgumentError} If the currency object is not registered.
 * @throws {InvalidPrecisionError} If it is registered with other decimals.
 */
export function registeredCode(currency: string | Currency): string {
  if (typeof currency === "string") return canonicalCode(currency);
  const { code, decimals } = currency;
  if (!isCurrencyRegistered(code)) {
    throw new InvalidArgumentError(
      `Currency "${code}" is not registered. Call registerCurrency() or defineToken() first`,
    );
  }
  const registered = getCurrency(code);
  if (registered.decimals !== decimals) {
    throw new InvalidPrecisionError(
      `${code} is registered with ${registered.decimals} decimals, not ${decimals}`,
    );
  }
  return canonicalCode(code);
}
