import { beforeAll, describe, expect, it } from "vitest";
import {
  Converter,
  convertWithFees,
  crossRate,
  defineToken,
  getCurrency,
  isCurrencyRegistered,
  Money,
  money,
  MoneyBag,
  registerCurrency,
} from "../../src";
import {
  CurrencyMismatchError,
  InvalidArgumentError,
  InvalidPrecisionError,
} from "../../src/errors";

/** USDC as it exists on BNB Chain. The registered one has 6 decimals. */
const bnbUsdc = { code: "USDC", symbol: "USDC", decimals: 18 };

describe("a token defined with lowercase letters", () => {
  beforeAll(() => {
    defineToken({ code: "wTst", symbol: "wTst", decimals: 18 });
  });

  it("is found by both spellings, and keeps its code in capitals", () => {
    expect(money("1", "wTst").currency.code).toBe("WTST");
    expect(money("1", "wTst").equals(money("1", "WTST"))).toBe(true);
    expect(getCurrency("wTst")).toBe(getCurrency("WTST"));
    expect(isCurrencyRegistered("wTst")).toBe(true);
  });

  it("loads from stored data in either spelling", () => {
    const stored = JSON.stringify(money("1.5", "wTst"));
    expect(JSON.parse(stored).currency).toBe("WTST");
    for (const text of [stored, stored.replace("WTST", "wTst")]) {
      const loaded = JSON.parse(text, Money.reviver) as Money;
      expect(loaded.toDecimalString()).toBe("1.500000000000000000");
    }
  });

  it("works in rates, bags and cross rates", () => {
    const amount = money("2", "WTST");
    for (const rates of [{ wTst: 0.5 }, { WTST: 0.5 }]) {
      const converter = new Converter("USD", rates);
      expect(converter.convert(amount, "USD").toDecimalString()).toBe("4.00");
      expect(converter.convert(money("1.00", "USD"), "wTst").currency.code).toBe("WTST");
    }
    const based = new Converter("wTst", { USD: 2 });
    expect(based.convert(amount, "USD").toDecimalString()).toBe("4.00");

    const bag = new MoneyBag();
    bag.add(amount);
    expect(bag.get("wTst").equals(amount)).toBe(true);

    const rate = crossRate(
      "wTst",
      "EUR",
      { base: "WTST", quote: "USD", rate: 2 },
      { base: "USD", quote: "EUR", rate: 0.5 },
    );
    expect(rate).toBe(1);
  });

  it("uses the rate under the code itself when both spellings have one", () => {
    const converter = new Converter("USD", { wTst: 9, WTST: 0.5 });
    expect(converter.convert(money("2", "wTst"), "USD").toDecimalString()).toBe("4.00");
  });
});

describe("other spellings of a code", () => {
  it.each(["usd", "GBp", "Usd", "eth", "toString", "__proto__"])(
    "%s is not found",
    (code) => {
      // GBp means pence. Reading it as GBP would multiply the amount by 100.
      expect(() => money("100", code)).toThrow(/not found in registry/);
      expect(isCurrencyRegistered(code)).toBe(false);
    },
  );

  it("defining GBp does not turn pence into pounds", () => {
    defineToken({ code: "GBp", symbol: "£", decimals: 2 });
    expect(() => money("100", "GBp")).toThrow(/not found in registry/);
  });
});

describe("decimals", () => {
  it.each([NaN, 1.5, -1, Infinity, "2", undefined, null])(
    "%s is refused wherever a currency is given",
    (decimals) => {
      const wrong = { code: "BADDEC", symbol: "?", decimals: decimals as number };
      const converter = new Converter("USD", { BADDEC: 2 });
      for (const run of [
        () => registerCurrency({ ...wrong }),
        () => Money.fromMinor(5, wrong),
        () => Money.fromMajor("5", wrong),
        () => Money.fromFloat(5, Object.freeze({ ...wrong }), { suppressWarning: true }),
        () => Money.zero(wrong),
        () => converter.convert(money("1.00", "USD"), wrong),
        () => convertWithFees({ amount: money("1.00", "USD"), to: wrong, rate: 2 }),
        () => new MoneyBag().get(wrong),
      ]) {
        expect(run).toThrow(InvalidArgumentError);
        expect(run).toThrow(/Decimals of BADDEC must be a whole number/);
      }
      expect(isCurrencyRegistered("BADDEC")).toBe(false);
    },
  );

  it("zero is allowed", () => {
    expect(Money.fromMajor("5", { code: "ZERODEC", symbol: "Z", decimals: 0 }).minor).toBe(5n);
  });
});

describe("the same code with other decimals", () => {
  const converter = new Converter("USD", { USDC: 1 });

  it("is refused by convert and get", () => {
    expect(() => converter.convert(money("1", "USDC"), bnbUsdc)).toThrow(InvalidPrecisionError);
    const bag = new MoneyBag();
    bag.add(money("1", "USDC"));
    expect(() => bag.get(bnbUsdc)).toThrow(InvalidPrecisionError);
    expect(() => bag.total(bnbUsdc, converter)).toThrow(InvalidPrecisionError);
    expect(bag.get("USDC").toDecimalString()).toBe("1.000000");
  });

  it("does not stop a conversion to or from another currency", () => {
    const amount = Money.fromMajor("1.5", bnbUsdc);
    expect(converter.convert(amount, "USD").toDecimalString()).toBe("1.50");
    expect(converter.convert(money("1.50", "USD"), bnbUsdc).minor).toBe(15n * 10n ** 17n);
  });

  it("returns the same amount for the same currency, without a rate", () => {
    const amount = money("1", "JPY");
    expect(converter.convert(amount, "JPY")).toBe(amount);
    expect(new MoneyBag().get(bnbUsdc).isZero()).toBe(true);
    expect(() => amount.add(money("1.00", "USD"))).toThrow(CurrencyMismatchError);
  });
});

describe("split", () => {
  it.each(["3", undefined, null, 0, -1, 1.5, NaN, Infinity, 3n])("refuses %s parts", (parts) => {
    const run = () => money("9.00", "USD").split(parts as number);
    expect(run).toThrow(InvalidArgumentError);
    expect(run).toThrow(/number of parts must be a whole number of 1 or more/);
  });

  it("splits into 1 or more parts", () => {
    expect(money("9.00", "USD").split(1)).toHaveLength(1);
    expect(money("10.00", "USD").split(3).map((m) => m.minor)).toEqual([334n, 333n, 333n]);
  });
});
