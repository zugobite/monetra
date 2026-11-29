import { describe, it, expect } from "vitest";
import { Converter } from "../../src/money/Converter";
import { Money } from "../../src/money/Money";
import { USD, EUR } from "../../src/currency/iso4217";

describe("Converter", () => {
  it("should convert money", () => {
    const rates = { USD: 1, EUR: 0.85 };
    const converter = new Converter("USD", rates);
    const usd = Money.fromMajor("100", USD);
    const eur = converter.convert(usd, "EUR");
    expect(eur.currency.code).toBe("EUR");
    expect(eur.minor).toBe(8500n);
  });

  it("should not convert when currencies are the same", () => {
    const rates = { USD: 1, EUR: 0.85 };
    const converter = new Converter("USD", rates);
    const usd = Money.fromMajor("100", USD);
    const same = converter.convert(usd, "USD");
    expect(same).toBe(usd); // Should return the same instance
  });

  it("should throw error when exchange rate is missing", () => {
    const rates = { USD: 1 }; // EUR rate missing
    const converter = new Converter("USD", rates);
    const usd = Money.fromMajor("100", USD);
    expect(() => converter.convert(usd, "EUR")).toThrow(
      "Exchange rate missing for conversion from USD to EUR"
    );
  });

  it("should automatically set base rate to 1 when not provided", () => {
    const rates = { EUR: 0.85 }; // USD (base) rate not provided
    const converter = new Converter("USD", rates);
    const usd = Money.fromMajor("100", USD);
    const same = converter.convert(usd, "USD");
    expect(same.equals(usd)).toBe(true);
  });

  it("rounds a half minor unit with HALF_EVEN", () => {
    // 1 minor * 2.5 = 2.5. HALF_EVEN keeps 2. HALF_UP would keep 3.
    const converter = new Converter("USD", { EUR: 2.5 });
    const result = converter.convert(Money.fromMinor(1n, USD), EUR);
    expect(result.currency.code).toBe("EUR");
    expect(result.minor).toBe(2n);
  });

  it.each([0, -1, Number.NaN, Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY])(
    "does not return money for rate %s",
    (rate) => {
      const converter = new Converter("USD", { EUR: rate });
      let outcome: string;
      try {
        const money = converter.convert(Money.fromMinor(100n, USD), "EUR");
        outcome = `returned ${money.currency.code} ${money.toDecimalString()} minor ${money.minor.toString()}`;
      } catch (error) {
        const thrown = error as Error;
        outcome = `threw ${thrown.name}: ${thrown.message}`;
      }
      expect(outcome).toMatch(/^threw /);
    },
  );

  it("does not let a __proto__ rate key reach Object.prototype", () => {
    const before = Object.getOwnPropertyNames(Object.prototype);
    const rates = JSON.parse('{"EUR":0.85,"__proto__":{"polluted":true}}') as Record<
      string,
      number
    >;
    const converter = new Converter("__proto__", rates);
    expect(() => converter.convert(Money.fromMinor(100n, USD), EUR)).toThrow();
    expect(({} as { polluted?: boolean }).polluted).toBeUndefined();
    expect(Object.getOwnPropertyNames(Object.prototype)).toEqual(before);
  });
});
