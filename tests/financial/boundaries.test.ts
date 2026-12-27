import { describe, expect, it } from "vitest";
import {
  Converter,
  CurrencyMismatchError,
  defineToken,
  futureValue,
  holdingPeriodReturn,
  InvalidArgumentError,
  irr,
  money,
  presentValue,
} from "../../src";

const usd = (amount: string) => money(amount, "USD");
const eur = (amount: string) => money(amount, "EUR");

describe("growth limits", () => {
  it.each([
    { rate: NaN, years: 1 },
    { rate: 0.05, years: Infinity },
    { rate: -12, years: 1 }, // -100% a month
    { rate: -13, years: 1 },
    { rate: 1, years: 1e6 }, // overflows to Infinity
    { rate: -1, years: 1e6 }, // underflows to 0
  ])("rejects $rate over $years years", (options) => {
    expect(() => futureValue(usd("1.00"), options)).toThrow(
      InvalidArgumentError,
    );
    expect(() => presentValue(usd("1.00"), options)).toThrow(
      InvalidArgumentError,
    );
  });
});

describe("holdingPeriodReturn currencies", () => {
  it("names the currency that does not match", () => {
    expect(() =>
      holdingPeriodReturn({
        beginningValue: usd("100"),
        endingValue: eur("110"),
      }),
    ).toThrow(CurrencyMismatchError);
    expect(() =>
      holdingPeriodReturn({
        beginningValue: usd("100"),
        endingValue: usd("110"),
        income: eur("1"),
      }),
    ).toThrow(CurrencyMismatchError);
  });
});

describe("irr with more than one solution", () => {
  // -1000, 2500, -1540 is zero at both 10% and 40%.
  const flows = [usd("-1000"), usd("2500"), usd("-1540")];

  it("returns the one near the guess", () => {
    expect(irr(flows, 0.05)).toBeCloseTo(0.1, 6);
    expect(irr(flows, 0.5)).toBeCloseTo(0.4, 6);
  });
});

describe("Converter between different precisions", () => {
  const coin = defineToken({ code: "CNV8", symbol: "CNV8", decimals: 8 });
  const converter = new Converter("USD", { JPY: 150, CNV8: 0.00002, EUR: 0.8 });

  it("scales up, down and across", () => {
    expect(converter.convert(usd("1.00"), "JPY").minor).toBe(150n);
    expect(converter.convert(money("150", "JPY"), "USD").minor).toBe(100n);
    expect(converter.convert(usd("1.00"), "CNV8").minor).toBe(2000n);
    expect(converter.convert(money("0.00002", coin), "USD").minor).toBe(100n);
    expect(converter.convert(money("150", "JPY"), "EUR").minor).toBe(80n);
  });

  it("names a currency that has no rate", () => {
    expect(() => converter.convert(usd("1.00"), "GBP")).toThrow(/GBP|rate/i);
  });
});
