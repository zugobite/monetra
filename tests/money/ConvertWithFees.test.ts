import { describe, it, expect } from "vitest";
import { convertWithFees } from "../../src/money/convertWithFees";
import { convertWithFees as convertWithFeesFromBarrel } from "../../src";
import { Converter } from "../../src/money/Converter";
import { Money } from "../../src/money/Money";
import { EUR, GBP, JPY, USD } from "../../src/currency/iso4217";
import { InvalidArgumentError } from "../../src/errors";

function expectBalanced(
  result: ReturnType<typeof convertWithFees>,
  currency: string,
): void {
  expect(result.grossAmount.currency.code).toBe(currency);
  expect(result.fees.currency.code).toBe(currency);
  expect(result.netAmount.currency.code).toBe(currency);
  expect(
    result.grossAmount.subtract(result.fees).equals(result.netAmount),
  ).toBe(true);
}

describe("convertWithFees", () => {
  describe("remittance", () => {
    it("charges a percentage fee on the converted amount", () => {
      // Send $1,000. The provider's rate is 0.92 EUR per USD, plus a 2.5% fee.
      // 1000 × 0.92 = 920.00; 2.5% of 920.00 = 23.00; received = 897.00.
      const result = convertWithFees({
        amount: Money.fromMajor("1000.00", USD),
        to: "EUR",
        rate: 0.92,
        feePercent: 0.025,
      });

      expectBalanced(result, "EUR");
      expect(result.grossAmount.equals(Money.fromMajor("920.00", EUR))).toBe(
        true,
      );
      expect(result.fees.equals(Money.fromMajor("23.00", EUR))).toBe(true);
      expect(result.netAmount.equals(Money.fromMajor("897.00", EUR))).toBe(
        true,
      );
      expect(result.effectiveRate).toBeCloseTo(0.897, 10);
      expect(result.effectiveRate).toBeCloseTo(0.92 * (1 - 0.025), 10);
    });

    it("deducts a source-currency flat fee before conversion", () => {
      // $10 wire fee is in USD, so it comes off the $1,000 before the exchange.
      // 990 × 0.90 = 891.00 EUR. The $10 is worth 9.00 EUR at the quoted rate.
      const result = convertWithFees({
        amount: Money.fromMajor("1000.00", USD),
        to: EUR,
        rate: 0.9,
        flatFee: Money.fromMajor("10.00", USD),
      });

      expectBalanced(result, "EUR");
      expect(result.grossAmount.equals(Money.fromMajor("900.00", EUR))).toBe(
        true,
      );
      expect(result.fees.equals(Money.fromMajor("9.00", EUR))).toBe(true);
      expect(result.netAmount.equals(Money.fromMajor("891.00", EUR))).toBe(
        true,
      );
      expect(result.effectiveRate).toBeCloseTo(0.891, 10);
    });

    it("deducts a target-currency flat fee after conversion", () => {
      // €5 receiving fee is in EUR, so it comes off after the exchange.
      const result = convertWithFees({
        amount: Money.fromMajor("1000.00", USD),
        to: "EUR",
        rate: 0.9,
        flatFee: Money.fromMajor("5.00", EUR),
      });

      expectBalanced(result, "EUR");
      expect(result.grossAmount.equals(Money.fromMajor("900.00", EUR))).toBe(
        true,
      );
      expect(result.fees.equals(Money.fromMajor("5.00", EUR))).toBe(true);
      expect(result.netAmount.equals(Money.fromMajor("895.00", EUR))).toBe(
        true,
      );
      expect(result.effectiveRate).toBeCloseTo(0.895, 10);
    });

    it("applies a percentage fee to the principal left after a source flat fee", () => {
      // $10 source fee first, then 2% of the converted remainder.
      // Remainder 990 × 0.90 = 891.00; 2% = 17.82; received = 873.18.
      // Fees = 9.00 EUR (the $10) + 17.82 EUR = 26.82 EUR.
      const result = convertWithFees({
        amount: Money.fromMajor("1000.00", "USD"),
        to: "EUR",
        rate: 0.9,
        feePercent: 0.02,
        flatFee: Money.fromMajor("10.00", "USD"),
      });

      expectBalanced(result, "EUR");
      expect(result.grossAmount.equals(Money.fromMajor("900.00", EUR))).toBe(
        true,
      );
      expect(result.fees.equals(Money.fromMajor("26.82", EUR))).toBe(true);
      expect(result.netAmount.equals(Money.fromMajor("873.18", EUR))).toBe(
        true,
      );
      expect(result.netAmount.format({ locale: "en-US" })).toBe("€873.18");
      expect(result.effectiveRate).toBeCloseTo(0.87318, 10);
    });

    it("adds a target flat fee after the percentage fee", () => {
      // 1000 × 0.90 = 900; 2% = 18; then €5. Received = 877.
      const result = convertWithFees({
        amount: Money.fromMajor("1000.00", USD),
        to: "EUR",
        rate: 0.9,
        feePercent: 0.02,
        flatFee: Money.fromMajor("5.00", EUR),
      });

      expectBalanced(result, "EUR");
      expect(result.fees.equals(Money.fromMajor("23.00", EUR))).toBe(true);
      expect(result.netAmount.equals(Money.fromMajor("877.00", EUR))).toBe(
        true,
      );
      expect(result.effectiveRate).toBeCloseTo(0.877, 10);
    });

    it("combines a provider half-spread with a source flat fee and a percent fee", () => {
      // Mid 0.50, full spread 0.02, sell: quoted = 0.50 - 0.01 = 0.49.
      // $100 source fee leaves 1,900. 1900 × 0.49 = 931.00; 2% = 18.62.
      // Received = 912.38 against a mid-market gross of 1,000.00.
      const result = convertWithFees({
        amount: Money.fromMajor("2000.00", USD),
        to: "EUR",
        rate: 0.5,
        spread: 0.02,
        feePercent: 0.02,
        flatFee: Money.fromMajor("100.00", USD),
      });

      expectBalanced(result, "EUR");
      expect(result.grossAmount.equals(Money.fromMajor("1000.00", EUR))).toBe(
        true,
      );
      expect(result.netAmount.equals(Money.fromMajor("912.38", EUR))).toBe(
        true,
      );
      expect(result.fees.equals(Money.fromMajor("87.62", EUR))).toBe(true);
      expect(result.effectiveRate).toBeCloseTo(0.45619, 10);
    });

    it("converts JPY to USD, taking a source flat fee before the rate", () => {
      // ¥500 fee comes off ¥10,000 first. 9,500 × 0.01 = $95.00.
      const result = convertWithFees({
        amount: Money.fromMajor("10000", JPY),
        to: USD,
        rate: 0.01,
        flatFee: Money.fromMajor("500", JPY),
      });

      expectBalanced(result, "USD");
      expect(result.grossAmount.equals(Money.fromMajor("100.00", USD))).toBe(
        true,
      );
      expect(result.fees.equals(Money.fromMajor("5.00", USD))).toBe(true);
      expect(result.netAmount.equals(Money.fromMajor("95.00", USD))).toBe(true);
      expect(result.effectiveRate).toBeCloseTo(0.0095, 10);
    });

    it("converts USD to JPY and charges a percentage fee in yen", () => {
      // $100 × 150 = ¥15,000; 2% = ¥300; received = ¥14,700.
      const result = convertWithFees({
        amount: Money.fromMajor("100.00", USD),
        to: "JPY",
        rate: 150,
        feePercent: 0.02,
      });

      expectBalanced(result, "JPY");
      expect(result.grossAmount.equals(Money.fromMajor("15000", JPY))).toBe(
        true,
      );
      expect(result.fees.equals(Money.fromMajor("300", JPY))).toBe(true);
      expect(result.netAmount.equals(Money.fromMajor("14700", JPY))).toBe(true);
      expect(result.effectiveRate).toBeCloseTo(147, 10);
    });
  });

  describe("foreign exchange", () => {
    it("prices a sell at the mid rate minus half the spread", () => {
      // Sell €10,000. Mid 1.25 USD per EUR, full spread 0.02 (200 pips).
      // Quoted = 1.25 - 0.01 = 1.24. Spread cost versus mid = $100.00.
      const result = convertWithFees({
        amount: Money.fromMajor("10000.00", EUR),
        to: "USD",
        rate: 1.25,
        spread: 0.02,
        side: "sell",
      });

      expectBalanced(result, "USD");
      expect(result.grossAmount.equals(Money.fromMajor("12500.00", USD))).toBe(
        true,
      );
      expect(result.fees.equals(Money.fromMajor("100.00", USD))).toBe(true);
      expect(result.netAmount.equals(Money.fromMajor("12400.00", USD))).toBe(
        true,
      );
      expect(result.effectiveRate).toBeCloseTo(1.24, 10);
      expect(result.effectiveRate).toBeCloseTo(1.25 - 0.02 / 2, 10);
    });

    it("prices a buy at the mid rate plus half the spread", () => {
      // Buy the source currency: quoted = 1.25 + 0.01 = 1.26.
      // The customer receives more USD than the mid conversion, so fees are negative.
      const result = convertWithFees({
        amount: Money.fromMajor("10000.00", EUR),
        to: USD,
        rate: 1.25,
        spread: 0.02,
        side: "buy",
      });

      expectBalanced(result, "USD");
      expect(result.grossAmount.equals(Money.fromMajor("12500.00", USD))).toBe(
        true,
      );
      expect(result.fees.equals(Money.fromMajor("-100.00", USD))).toBe(true);
      expect(result.netAmount.equals(Money.fromMajor("12600.00", USD))).toBe(
        true,
      );
      expect(result.effectiveRate).toBeCloseTo(1.26, 10);
      expect(result.effectiveRate).toBeCloseTo(1.25 + 0.02 / 2, 10);
    });

    it("defaults to the sell side when side is omitted", () => {
      const amount = Money.fromMajor("10000.00", EUR);
      const sell = convertWithFees({
        amount,
        to: "USD",
        rate: 1.25,
        spread: 0.02,
        side: "sell",
      });
      const implicit = convertWithFees({
        amount,
        to: "USD",
        rate: 1.25,
        spread: 0.02,
      });

      expect(implicit.netAmount.equals(sell.netAmount)).toBe(true);
      expect(implicit.effectiveRate).toBe(sell.effectiveRate);
    });

    it("adds a commission on top of the sell-side half-spread", () => {
      // Mid 1.25, spread 0.001, sell: quoted = 1.2495.
      // €50,000 × 1.2495 = $62,475.00; 0.2% commission = $124.95.
      // Received = $62,350.05. Mid gross = $62,500.00.
      const result = convertWithFees({
        amount: Money.fromMajor("50000.00", EUR),
        to: "USD",
        rate: 1.25,
        spread: 0.001,
        side: "sell",
        feePercent: 0.002,
      });

      expectBalanced(result, "USD");
      expect(result.grossAmount.equals(Money.fromMajor("62500.00", USD))).toBe(
        true,
      );
      expect(result.netAmount.equals(Money.fromMajor("62350.05", USD))).toBe(
        true,
      );
      expect(result.fees.equals(Money.fromMajor("149.95", USD))).toBe(true);
      expect(result.effectiveRate).toBeCloseTo(1.247001, 10);
      expect(result.effectiveRate).toBeCloseTo(1.2495 * (1 - 0.002), 10);
    });

    it("prices a 20-pip EURUSD sell as a half-spread of 10 pips", () => {
      // 20 pips = 0.0020. Half-spread = 0.0010. Quoted = 1.2490.
      const result = convertWithFees({
        amount: Money.fromMajor("10000.00", EUR),
        to: "USD",
        rate: 1.25,
        spread: 0.002,
      });

      expect(result.netAmount.equals(Money.fromMajor("12490.00", USD))).toBe(
        true,
      );
      expect(result.fees.equals(Money.fromMajor("10.00", USD))).toBe(true);
      expect(result.effectiveRate).toBeCloseTo(1.249, 10);
    });
  });

  describe("rounding and converter parity", () => {
    it("matches Converter.convert when no fee or spread is charged", () => {
      const amount = Money.fromMajor("100.00", USD);
      const viaConverter = new Converter("USD", { EUR: 0.92 }).convert(
        amount,
        "EUR",
      );
      const result = convertWithFeesFromBarrel({
        amount,
        to: "EUR",
        rate: 0.92,
      });

      expect(result.netAmount.equals(viaConverter)).toBe(true);
      expect(result.fees.isZero()).toBe(true);
      expect(result.grossAmount.equals(result.netAmount)).toBe(true);
      expect(result.effectiveRate).toBeCloseTo(0.92, 10);
    });

    it("rounds a half-minor percentage fee to even with HALF_EVEN", () => {
      // 100 minor × 0.015 = 1.5 minor. Quotient 1 is odd, so the half rounds to 2.
      const roundedUp = convertWithFees({
        amount: Money.fromMajor("1.00", USD),
        to: EUR,
        rate: 1,
        feePercent: 0.015,
      });
      expect(roundedUp.fees.equals(Money.fromMajor("0.02", EUR))).toBe(true);
      expect(roundedUp.netAmount.equals(Money.fromMajor("0.98", EUR))).toBe(
        true,
      );

      // 20 minor × 0.025 = 0.5 minor. Quotient 0 is even, so the half stays 0.
      const staysEven = convertWithFees({
        amount: Money.fromMajor("0.20", USD),
        to: EUR,
        rate: 1,
        feePercent: 0.025,
      });
      expect(staysEven.fees.isZero()).toBe(true);
      expect(staysEven.netAmount.equals(Money.fromMajor("0.20", EUR))).toBe(
        true,
      );
    });

    it("allows a source flat fee that consumes the whole amount", () => {
      const result = convertWithFees({
        amount: Money.fromMajor("10.00", USD),
        to: "EUR",
        rate: 0.9,
        flatFee: Money.fromMajor("10.00", USD),
      });

      expect(result.netAmount.isZero()).toBe(true);
      expect(result.fees.equals(result.grossAmount)).toBe(true);
      expect(result.effectiveRate).toBe(0);
    });
  });

  describe("validation", () => {
    const amount = Money.fromMajor("100.00", USD);

    it("rejects a non-positive amount", () => {
      expect(() =>
        convertWithFees({ amount: Money.zero(USD), to: "EUR", rate: 0.9 }),
      ).toThrow(InvalidArgumentError);
      expect(() =>
        convertWithFees({
          amount: Money.fromMajor("-5.00", USD),
          to: "EUR",
          rate: 0.9,
        }),
      ).toThrow(/greater than zero/);
    });

    it("rejects a rate that is not a positive finite number", () => {
      expect(() => convertWithFees({ amount, to: "EUR", rate: 0 })).toThrow(
        /greater than zero/,
      );
      expect(() => convertWithFees({ amount, to: "EUR", rate: -1 })).toThrow(
        InvalidArgumentError,
      );
      expect(() =>
        convertWithFees({ amount, to: "EUR", rate: Number.NaN }),
      ).toThrow(InvalidArgumentError);
      expect(() =>
        convertWithFees({ amount, to: "EUR", rate: Number.POSITIVE_INFINITY }),
      ).toThrow(InvalidArgumentError);
    });

    it("rejects a fee percent outside 0 to 1", () => {
      expect(() =>
        convertWithFees({ amount, to: "EUR", rate: 1, feePercent: -0.01 }),
      ).toThrow(/0\.03 means 3%/);
      expect(() =>
        convertWithFees({ amount, to: "EUR", rate: 1, feePercent: 1.01 }),
      ).toThrow(InvalidArgumentError);
    });

    it("rejects a negative spread and a sell spread that consumes the rate", () => {
      expect(() =>
        convertWithFees({ amount, to: "EUR", rate: 1, spread: -0.1 }),
      ).toThrow(/Spread/);
      expect(() =>
        convertWithFees({ amount, to: "EUR", rate: 1.25, spread: 2.5 }),
      ).toThrow(/half/i);
    });

    it("rejects an unknown side", () => {
      expect(() =>
        convertWithFees({
          amount,
          to: "EUR",
          rate: 1,
          spread: 0.01,
          side: "mid" as "sell",
        }),
      ).toThrow(/sell/);
    });

    it("rejects a flat fee in neither the source nor the target currency", () => {
      expect(() =>
        convertWithFees({
          amount,
          to: "EUR",
          rate: 0.9,
          flatFee: Money.fromMajor("1.00", GBP),
        }),
      ).toThrow(/source currency \(USD\) or the target currency \(EUR\)/);
    });

    it("rejects a source flat fee larger than the amount", () => {
      expect(() =>
        convertWithFees({
          amount,
          to: "EUR",
          rate: 0.9,
          flatFee: Money.fromMajor("100.01", USD),
        }),
      ).toThrow(/before conversion|exceeds the amount/);
    });

    it("rejects a target flat fee larger than the converted remainder", () => {
      expect(() =>
        convertWithFees({
          amount,
          to: "EUR",
          rate: 0.9,
          feePercent: 0.02,
          flatFee: Money.fromMajor("90.00", EUR),
        }),
      ).toThrow(/after the percentage fee/);
    });
  });
});
