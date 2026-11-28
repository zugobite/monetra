import { describe, it, expect } from "vitest";
import {
  optionBreakeven,
  optionPayoff,
  optionProfit,
} from "../../src/financial";
import { Money } from "../../src/money/Money";
import { EUR, JPY, USD } from "../../src/currency/iso4217";
import { CurrencyMismatchError } from "../../src/errors/CurrencyMismatchError";
import { InvalidArgumentError } from "../../src/errors/InvalidArgumentError";

const usd = (amount: string) => Money.fromMajor(amount, USD);
const eur = (amount: string) => Money.fromMajor(amount, EUR);
const jpy = (amount: string) => Money.fromMajor(amount, JPY);

describe("Financial - Options", () => {
  const strike = usd("100.00");
  const premium = usd("5.00");

  describe("optionPayoff", () => {
    describe("call", () => {
      it("pays the intrinsic value when in the money", () => {
        const payoff = optionPayoff("call", usd("110.00"), strike);
        expect(payoff.equals(usd("10.00"))).toBe(true);
        expect(payoff.isNegative()).toBe(false);
        expect(payoff.currency.code).toBe("USD");
      });

      it("pays zero when at the money", () => {
        const payoff = optionPayoff("call", usd("100.00"), strike);
        expect(payoff.isZero()).toBe(true);
        expect(payoff.isNegative()).toBe(false);
      });

      it("pays zero when out of the money", () => {
        const payoff = optionPayoff("call", usd("90.00"), strike);
        expect(payoff.isZero()).toBe(true);
        expect(payoff.isNegative()).toBe(false);
      });

      it("pays one cent when the spot is one cent above the strike", () => {
        expect(
          optionPayoff("call", usd("100.01"), strike).equals(usd("0.01")),
        ).toBe(true);
      });
    });

    describe("put", () => {
      it("pays the intrinsic value when in the money", () => {
        const payoff = optionPayoff("put", usd("90.00"), strike);
        expect(payoff.equals(usd("10.00"))).toBe(true);
        expect(payoff.isNegative()).toBe(false);
        expect(payoff.currency.code).toBe("USD");
      });

      it("pays zero when at the money", () => {
        const payoff = optionPayoff("put", usd("100.00"), strike);
        expect(payoff.isZero()).toBe(true);
        expect(payoff.isNegative()).toBe(false);
      });

      it("pays zero when out of the money", () => {
        const payoff = optionPayoff("put", usd("110.00"), strike);
        expect(payoff.isZero()).toBe(true);
        expect(payoff.isNegative()).toBe(false);
      });

      it("pays one cent when the spot is one cent below the strike", () => {
        expect(
          optionPayoff("put", usd("99.99"), strike).equals(usd("0.01")),
        ).toBe(true);
      });
    });

    it("keeps a zero-decimal currency on the payoff", () => {
      const payoff = optionPayoff("call", jpy("150"), jpy("100"));
      expect(payoff.equals(jpy("50"))).toBe(true);
      expect(payoff.currency.code).toBe("JPY");
    });

    it("throws when spot and strike currencies differ for a call", () => {
      expectOptionCurrencyMismatch(() =>
        optionPayoff("call", usd("100.00"), eur("100.00")),
      );
    });

    it("throws when spot and strike currencies differ for a put", () => {
      expectOptionCurrencyMismatch(() =>
        optionPayoff("put", usd("100.00"), eur("100.00")),
      );
    });

    it("throws when the option type is not call or put", () => {
      expect(() =>
        optionPayoff("straddle" as "call", usd("100.00"), strike),
      ).toThrow(InvalidArgumentError);
    });
  });

  describe("optionProfit", () => {
    describe("call", () => {
      it("is payoff minus premium when in the money", () => {
        expect(
          optionProfit("call", usd("110.00"), strike, premium).equals(
            usd("5.00"),
          ),
        ).toBe(true);
      });

      it("is negative between the strike and the break-even", () => {
        const profit = optionProfit("call", usd("103.00"), strike, premium);
        expect(profit.equals(usd("-2.00"))).toBe(true);
        expect(profit.isNegative()).toBe(true);
        expect(profit.greaterThan(premium.negate())).toBe(true);
      });

      it("loses the premium when at the money", () => {
        const profit = optionProfit("call", usd("100.00"), strike, premium);
        expect(profit.equals(premium.negate())).toBe(true);
        expect(profit.isNegative()).toBe(true);
      });

      it("loses only the premium when out of the money", () => {
        const profit = optionProfit("call", usd("90.00"), strike, premium);
        expect(profit.equals(premium.negate())).toBe(true);
        expect(profit.lessThan(premium.negate())).toBe(false);
      });
    });

    describe("put", () => {
      it("is payoff minus premium when in the money", () => {
        expect(
          optionProfit("put", usd("90.00"), strike, premium).equals(
            usd("5.00"),
          ),
        ).toBe(true);
      });

      it("is negative between the break-even and the strike", () => {
        const profit = optionProfit("put", usd("97.00"), strike, premium);
        expect(profit.equals(usd("-2.00"))).toBe(true);
        expect(profit.isNegative()).toBe(true);
        expect(profit.greaterThan(premium.negate())).toBe(true);
      });

      it("loses the premium when at the money", () => {
        expect(
          optionProfit("put", usd("100.00"), strike, premium).equals(
            premium.negate(),
          ),
        ).toBe(true);
      });

      it("loses only the premium when out of the money", () => {
        const profit = optionProfit("put", usd("110.00"), strike, premium);
        expect(profit.equals(premium.negate())).toBe(true);
        expect(profit.lessThan(premium.negate())).toBe(false);
      });
    });

    it("equals the payoff when the premium is zero", () => {
      const spot = usd("112.50");
      const free = usd("0.00");
      expect(
        optionProfit("call", spot, strike, free).equals(usd("12.50")),
      ).toBe(true);
      expect(optionProfit("put", spot, strike, free).isZero()).toBe(true);
    });

    it("keeps a zero-decimal currency on the profit", () => {
      const profit = optionProfit("put", jpy("80"), jpy("100"), jpy("7"));
      expect(profit.equals(jpy("13"))).toBe(true);
      expect(profit.currency.code).toBe("JPY");
    });

    it("throws when the strike currency differs", () => {
      expectOptionCurrencyMismatch(() =>
        optionProfit("put", usd("100.00"), eur("100.00"), premium),
      );
    });

    it("throws when the premium currency differs", () => {
      try {
        optionProfit("call", usd("110.00"), strike, eur("5.00"));
        expect.unreachable();
      } catch (error) {
        expect(error).toBeInstanceOf(CurrencyMismatchError);
        const mismatch = error as CurrencyMismatchError;
        expect(mismatch.expected).toBe("USD");
        expect(mismatch.received).toBe("EUR");
      }
    });

    it("throws when the option type is not call or put", () => {
      expect(() =>
        optionProfit("forward" as "put", usd("100.00"), strike, premium),
      ).toThrow(InvalidArgumentError);
    });
  });

  describe("optionBreakeven", () => {
    it("is strike plus premium for a call", () => {
      const breakeven = optionBreakeven("call", strike, premium);
      expect(breakeven.equals(usd("105.00"))).toBe(true);
      expect(breakeven.currency.code).toBe("USD");
    });

    it("is strike minus premium for a put", () => {
      const breakeven = optionBreakeven("put", strike, premium);
      expect(breakeven.equals(usd("95.00"))).toBe(true);
      expect(breakeven.currency.code).toBe("USD");
    });

    it("equals the strike when the premium is zero", () => {
      const free = usd("0.00");
      expect(optionBreakeven("call", strike, free).equals(strike)).toBe(true);
      expect(optionBreakeven("put", strike, free).equals(strike)).toBe(true);
    });

    it("is negative when a put premium exceeds the strike", () => {
      const breakeven = optionBreakeven("put", usd("3.00"), usd("5.00"));
      expect(breakeven.equals(usd("-2.00"))).toBe(true);
      expect(breakeven.isNegative()).toBe(true);
    });

    it("is the spot where call profit is zero", () => {
      const breakeven = optionBreakeven("call", strike, premium);
      expect(optionProfit("call", breakeven, strike, premium).isZero()).toBe(
        true,
      );
      expect(
        optionProfit(
          "call",
          breakeven.subtract(usd("0.01")),
          strike,
          premium,
        ).isNegative(),
      ).toBe(true);
      expect(
        optionProfit(
          "call",
          breakeven.add(usd("0.01")),
          strike,
          premium,
        ).isPositive(),
      ).toBe(true);
    });

    it("is the spot where put profit is zero", () => {
      const breakeven = optionBreakeven("put", strike, premium);
      expect(optionProfit("put", breakeven, strike, premium).isZero()).toBe(
        true,
      );
      expect(
        optionProfit(
          "put",
          breakeven.subtract(usd("0.01")),
          strike,
          premium,
        ).isPositive(),
      ).toBe(true);
      expect(
        optionProfit(
          "put",
          breakeven.add(usd("0.01")),
          strike,
          premium,
        ).isNegative(),
      ).toBe(true);
    });

    it("keeps a zero-decimal currency on the break-even", () => {
      expect(
        optionBreakeven("call", jpy("100"), jpy("7")).equals(jpy("107")),
      ).toBe(true);
      expect(
        optionBreakeven("put", jpy("100"), jpy("7")).equals(jpy("93")),
      ).toBe(true);
    });

    it("throws when strike and premium currencies differ for a call", () => {
      expectOptionCurrencyMismatch(() =>
        optionBreakeven("call", usd("100.00"), eur("5.00")),
      );
    });

    it("throws when strike and premium currencies differ for a put", () => {
      expectOptionCurrencyMismatch(() =>
        optionBreakeven("put", usd("100.00"), eur("5.00")),
      );
    });

    it("throws when the option type is not call or put", () => {
      expect(() => optionBreakeven("swap" as "call", strike, premium)).toThrow(
        InvalidArgumentError,
      );
    });
  });
});

function expectOptionCurrencyMismatch(run: () => void): void {
  try {
    run();
    expect.unreachable();
  } catch (error) {
    expect(error).toBeInstanceOf(CurrencyMismatchError);
    const mismatch = error as CurrencyMismatchError;
    expect(mismatch.expected).toBe("USD");
    expect(mismatch.received).toBe("EUR");
  }
}
