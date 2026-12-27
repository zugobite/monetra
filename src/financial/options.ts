import { Money } from "../money/Money";
import { assertSameCurrency } from "../money/guards";
import { InvalidArgumentError } from "../errors/InvalidArgumentError";

/**
 * Long option contract type.
 *
 * - `call` — right to buy the underlying at the strike
 * - `put` — right to sell the underlying at the strike
 */
export type OptionType = "call" | "put";

function assertOptionType(type: OptionType): void {
  if (type !== "call" && type !== "put") {
    throw new InvalidArgumentError(
      `Option type must be "call" or "put", received "${String(type)}"`,
    );
  }
}

/**
 * Intrinsic value of a long option at expiration.
 *
 * Call payoff = max(spot − strike, 0)
 * Put payoff = max(strike − spot, 0)
 *
 * The result is never negative. Out-of-the-money and at-the-money options
 * pay zero.
 *
 * @param type - `call` or `put`.
 * @param spotPrice - Underlying price at expiration (S).
 * @param strikePrice - Strike price (K).
 * @returns Payoff in the input currency.
 * @throws {CurrencyMismatchError} If spot and strike currencies differ.
 * @throws {InvalidArgumentError} If `type` is not `call` or `put`.
 */
export function optionPayoff(
  type: OptionType,
  spotPrice: Money,
  strikePrice: Money,
): Money {
  assertOptionType(type);
  assertSameCurrency(spotPrice, strikePrice);

  const difference =
    type === "call"
      ? spotPrice.subtract(strikePrice)
      : strikePrice.subtract(spotPrice);

  return Money.max(difference, Money.zero(spotPrice.currency));
}

/**
 * Profit of a long option at expiration, after the premium paid.
 *
 * Profit = payoff − premium
 *
 * Profit is negative when the option finishes out of the money, or when the
 * payoff does not cover the premium. For a long position the loss is limited
 * to the premium paid.
 *
 * @param type - `call` or `put`.
 * @param spotPrice - Underlying price at expiration (S).
 * @param strikePrice - Strike price (K).
 * @param premium - Premium paid for the option.
 * @returns Profit in the input currency. May be negative.
 * @throws {CurrencyMismatchError} If any Money inputs use different currencies.
 * @throws {InvalidArgumentError} If `type` is not `call` or `put`.
 */
export function optionProfit(
  type: OptionType,
  spotPrice: Money,
  strikePrice: Money,
  premium: Money,
): Money {
  assertOptionType(type);
  assertSameCurrency(spotPrice, strikePrice);
  assertSameCurrency(spotPrice, premium);

  return optionPayoff(type, spotPrice, strikePrice).subtract(premium);
}

/**
 * Break-even underlying price at expiration for a long option.
 *
 * Call break-even = strike + premium
 * Put break-even = strike − premium
 *
 * A long put whose premium is greater than the strike never reaches a
 * non-negative break-even price; the result is strike minus premium and is
 * negative.
 *
 * @param type - `call` or `put`.
 * @param strikePrice - Strike price (K).
 * @param premium - Premium paid for the option.
 * @returns Break-even spot price.
 * @throws {CurrencyMismatchError} If strike and premium currencies differ.
 * @throws {InvalidArgumentError} If `type` is not `call` or `put`.
 */
export function optionBreakeven(
  type: OptionType,
  strikePrice: Money,
  premium: Money,
): Money {
  assertOptionType(type);
  assertSameCurrency(strikePrice, premium);

  if (type === "call") {
    return strikePrice.add(premium);
  }
  return strikePrice.subtract(premium);
}
