import { Money } from "./Money";
import { CurrencyMismatchError, InvalidPrecisionError } from "../errors";
import { InvalidArgumentError } from "../errors/InvalidArgumentError";

/**
 * Two amounts can only be combined when their minor units mean the same thing.
 *
 * The code alone does not guarantee that. USDC has 6 decimals on Ethereum and
 * 18 on BNB Chain, so adding their minor units would be off by a factor of 10^12.
 *
 * @throws {CurrencyMismatchError} If the currency codes differ.
 * @throws {InvalidPrecisionError} If the codes match but the decimals differ.
 */
export function assertSameCurrency(a: Money, b: Money): void {
  if (a.currency.code !== b.currency.code) {
    throw new CurrencyMismatchError(a.currency.code, b.currency.code);
  }
  if (a.currency.decimals !== b.currency.decimals) {
    throw new InvalidPrecisionError(
      `Cannot combine ${a.currency.code} amounts with ${a.currency.decimals} and ${b.currency.decimals} decimals`,
    );
  }
}

export function assertNonNegative(money: Money): void {
  if (money.isNegative()) {
    // Spec doesn't explicitly name a NegativeError, but InsufficientFundsError might fit or just a generic error.
    // Spec lists "InsufficientFundsError" in 4.7.
    // But "assertNonNegative" is a guard.
    // Let's throw an Error or a specific one if defined.
    // "Any violation is considered a bug" -> maybe just Error?
    // But for "InsufficientFunds", that's usually when subtracting.
    // Let's use a generic Error for now or create a specific one if needed.
    throw new InvalidArgumentError("Money value must be non-negative");
  }
}
