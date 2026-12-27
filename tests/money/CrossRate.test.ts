import { describe, it, expect } from "vitest";
import { EUR, GBP, JPY, USD } from "../../src/currency/iso4217";
import { InvalidArgumentError } from "../../src/errors/InvalidArgumentError";
import {
  arbitrageWarning,
  crossRate,
  type QuotedRate,
} from "../../src/money/crossRate";

/**
 * ECB-style illustrations (not a live fixing):
 * EUR/USD 1.0852 means 1 euro buys 1.0852 dollars.
 * GBP/USD 1.2714 means 1 pound buys 1.2714 dollars.
 * EUR/GBP = 1.0852 / 1.2714 ≈ 0.85354727.
 */
const EUR_USD = 1.0852;
const GBP_USD = 1.2714;
const EUR_GBP = EUR_USD / GBP_USD;

const eurUsd: QuotedRate = { base: EUR, quote: USD, rate: EUR_USD };
const gbpUsd: QuotedRate = { base: GBP, quote: USD, rate: GBP_USD };

describe("crossRate", () => {
  describe("rates versus a common currency", () => {
    it("derives EUR/GBP from EUR/USD and GBP/USD", () => {
      expect(crossRate(EUR_USD, GBP_USD)).toBeCloseTo(EUR_GBP, 12);
      expect(crossRate(EUR, GBP, eurUsd, gbpUsd)).toBeCloseTo(EUR_GBP, 12);
    });

    it("matches the textbook division for an exact ratio", () => {
      // 5 dollars per euro, 4 dollars per pound → 1.25 pounds per euro.
      expect(crossRate(5, 4)).toBe(1.25);
      expect(
        crossRate(
          EUR,
          GBP,
          { base: EUR, quote: USD, rate: 5 },
          { base: GBP, quote: USD, rate: 4 },
        ),
      ).toBe(1.25);
    });

    it("derives EUR/JPY as (EUR/USD) × (USD/JPY)", () => {
      const usdJpy = 149.5;
      expect(
        crossRate(
          EUR,
          JPY,
          { base: EUR, quote: USD, rate: EUR_USD },
          { base: USD, quote: JPY, rate: usdJpy },
        ),
      ).toBeCloseTo(162.2374, 10);
    });

    it("accepts the two legs in either order", () => {
      expect(crossRate(EUR, GBP, gbpUsd, eurUsd)).toBeCloseTo(EUR_GBP, 12);
    });

    it("accepts currency codes and Currency objects together", () => {
      const fromCodes = crossRate(
        "EUR",
        "GBP",
        { base: "EUR", quote: "USD", rate: EUR_USD },
        { base: "GBP", quote: "USD", rate: GBP_USD },
      );
      const mixed = crossRate(
        EUR,
        "GBP",
        { base: "EUR", quote: USD, rate: EUR_USD },
        { base: GBP, quote: "USD", rate: GBP_USD },
      );
      expect(fromCodes).toBeCloseTo(EUR_GBP, 12);
      expect(mixed).toBe(fromCodes);
    });
  });

  describe("inverted pairs", () => {
    it("accepts both legs quoted as USD per foreign currency, inverted", () => {
      // Converter orientation: 1 USD = 0.92 EUR and 1 USD = 0.79 GBP.
      // EUR/GBP = (1 / 0.92) / (1 / 0.79) = 0.79 / 0.92.
      const rate = crossRate(
        EUR,
        GBP,
        { base: USD, quote: EUR, rate: 0.92 },
        { base: USD, quote: GBP, rate: 0.79 },
      );
      expect(rate).toBeCloseTo(0.79 / 0.92, 12);
    });

    it("accepts a single inverted leg", () => {
      // GBP/USD inverted to USD/GBP, multiplied by EUR/USD.
      const usdPerGbp = 1 / GBP_USD;
      const rate = crossRate(EUR, GBP, eurUsd, {
        base: USD,
        quote: GBP,
        rate: usdPerGbp,
      });
      expect(rate).toBeCloseTo(EUR_GBP, 12);
    });

    it("accepts the other leg inverted", () => {
      const rate = crossRate(
        "EUR",
        "GBP",
        { base: "USD", quote: "EUR", rate: 1 / EUR_USD },
        gbpUsd,
      );
      expect(rate).toBeCloseTo(EUR_GBP, 12);
    });

    it("uses an exact inverted quote without rounding drift", () => {
      // EUR/USD = 1.25, USD/GBP = 0.5 → EUR/GBP = 0.625.
      expect(
        crossRate(
          EUR,
          GBP,
          { base: EUR, quote: USD, rate: 1.25 },
          { base: USD, quote: GBP, rate: 0.5 },
        ),
      ).toBe(0.625);
    });
  });

  describe("invalid input", () => {
    it("rejects a non-positive or non-finite numeric rate", () => {
      expect(() => crossRate(0, 1)).toThrow(InvalidArgumentError);
      expect(() => crossRate(-1, 1)).toThrow(
        /Rate A\/B must be a positive finite number/,
      );
      expect(() => crossRate(1, Number.NaN)).toThrow(/Rate C\/B/);
      expect(() => crossRate(Number.POSITIVE_INFINITY, 1)).toThrow(
        InvalidArgumentError,
      );
    });

    it("rejects a mix of a rate and a currency", () => {
      expect(() => crossRate(1.2, GBP as unknown as number)).toThrow(
        /Pass two positive rates/,
      );
    });

    it("rejects extra arguments on the numeric form", () => {
      expect(() => crossRate(1.2, 1.3, eurUsd, gbpUsd)).toThrow(
        /only the two rates/,
      );
    });

    it("requires two quoted rates", () => {
      expect(() => crossRate(EUR, GBP)).toThrow(/two quoted rates/);
    });

    it("rejects a leg that is not a quote", () => {
      expect(() =>
        crossRate(EUR, GBP, 1.2 as unknown as QuotedRate, gbpUsd),
      ).toThrow(/Left rate must be a quoted rate/);
      expect(() =>
        crossRate(EUR, GBP, null as unknown as QuotedRate, gbpUsd),
      ).toThrow(/Left rate must be a quoted rate/);
    });

    it("rejects a quoted rate that is not a positive number", () => {
      expect(() =>
        crossRate(
          EUR,
          GBP,
          { base: EUR, quote: USD, rate: "1.2" as unknown as number },
          gbpUsd,
        ),
      ).toThrow(/Left rate must be a positive finite number/);
    });

    it("rejects a leg currency that is not a code", () => {
      expect(() =>
        crossRate(
          EUR,
          GBP,
          { base: 1 as unknown as string, quote: USD, rate: 1 },
          gbpUsd,
        ),
      ).toThrow(/Currency is missing a code/);
      expect(() =>
        crossRate(
          EUR,
          GBP,
          {
            base: { code: 1 } as unknown as QuotedRate["base"],
            quote: USD,
            rate: 1,
          },
          gbpUsd,
        ),
      ).toThrow(/Currency is missing a code/);
    });

    it("rejects a non-positive quoted rate", () => {
      expect(() =>
        crossRate(EUR, GBP, { base: EUR, quote: USD, rate: 0 }, gbpUsd),
      ).toThrow(/Left rate must be a positive finite number/);
      expect(() =>
        crossRate(EUR, GBP, eurUsd, { base: GBP, quote: USD, rate: -2 }),
      ).toThrow(/Right rate must be a positive finite number/);
      expect(() =>
        crossRate(EUR, GBP, { base: EUR, quote: USD, rate: Number.NaN }, gbpUsd),
      ).toThrow(InvalidArgumentError);
      expect(() =>
        crossRate(
          EUR,
          GBP,
          { base: EUR, quote: USD, rate: Number.POSITIVE_INFINITY },
          gbpUsd,
        ),
      ).toThrow(InvalidArgumentError);
    });

    it("rejects a quote of a currency against itself", () => {
      expect(() =>
        crossRate(EUR, GBP, { base: USD, quote: USD, rate: 1 }, gbpUsd),
      ).toThrow(/Left rate quotes USD against itself/);
    });

    it("rejects the same currency on both sides of the cross", () => {
      expect(() => crossRate(EUR, EUR, eurUsd, gbpUsd)).toThrow(
        /two different currencies/,
      );
      expect(() => crossRate("EUR", "EUR", eurUsd, gbpUsd)).toThrow(
        InvalidArgumentError,
      );
    });

    it("rejects an empty currency code", () => {
      expect(() => crossRate("", "GBP", eurUsd, gbpUsd)).toThrow(
        /Currency code must not be empty/,
      );
    });

    it("rejects a currency object without a code", () => {
      const broken = { code: "", decimals: 2, symbol: "?" };
      expect(() => crossRate(broken, GBP, eurUsd, gbpUsd)).toThrow(
        /Currency is missing a code/,
      );
    });

    it("rejects legs that do not share a currency", () => {
      expect(() =>
        crossRate(EUR, GBP, eurUsd, { base: GBP, quote: JPY, rate: 190 }),
      ).toThrow(/do not share a common currency/);
    });

    it("rejects two quotes of the same pair", () => {
      expect(() =>
        crossRate(EUR, GBP, eurUsd, {
          base: USD,
          quote: EUR,
          rate: 1 / EUR_USD,
        }),
      ).toThrow(/third, common currency/);
    });

    it("rejects a pair the two legs do not connect", () => {
      expect(() => crossRate(EUR, JPY, eurUsd, gbpUsd)).toThrow(
        /Cannot derive EUR\/JPY from EUR\/USD and GBP\/USD/,
      );
    });
  });
});

describe("arbitrageWarning", () => {
  const direct: QuotedRate = { base: EUR, quote: GBP, rate: EUR_GBP };

  it("stays silent when the direct quote matches the cross", () => {
    expect(arbitrageWarning(EUR, GBP, eurUsd, gbpUsd, direct)).toBeUndefined();
  });

  it("stays silent for an inverted direct quote of the same rate", () => {
    // Exact figures: EUR/USD = 1.25, GBP/USD = 2 → EUR/GBP = 0.625.
    // The inverse pair GBP/EUR = 1.6.
    const warning = arbitrageWarning(
      EUR,
      GBP,
      { base: EUR, quote: USD, rate: 1.25 },
      { base: GBP, quote: USD, rate: 2 },
      { base: GBP, quote: EUR, rate: 1.6 },
    );
    expect(warning).toBeUndefined();
  });

  it("warns when a direct EUR/GBP quote disagrees with the dollar cross", () => {
    const warning = arbitrageWarning(EUR, GBP, eurUsd, gbpUsd, {
      base: EUR,
      quote: GBP,
      rate: 0.86,
    });

    expect(warning).toBeDefined();
    expect(warning?.implied).toBeCloseTo(EUR_GBP, 12);
    expect(warning?.direct).toBe(0.86);
    expect(warning?.deviation).toBeCloseTo(Math.abs(EUR_GBP - 0.86) / 0.86, 12);
    expect(warning!.deviation).toBeGreaterThan(0.0001);
  });

  it("warns when an inverted direct quote disagrees", () => {
    // Implied EUR/GBP is 0.625. GBP/EUR of 2 means EUR/GBP of 0.5.
    const warning = arbitrageWarning(
      EUR,
      GBP,
      { base: EUR, quote: USD, rate: 1.25 },
      { base: GBP, quote: USD, rate: 2 },
      { base: GBP, quote: EUR, rate: 2 },
    );

    expect(warning?.direct).toBe(0.5);
    expect(warning?.implied).toBe(0.625);
    expect(warning?.deviation).toBe(0.25);
  });

  it("treats a gap equal to the tolerance as agreement", () => {
    // |1.25 - 1| / 1 = 0.25, both exact in binary floating point.
    const warning = arbitrageWarning(
      EUR,
      GBP,
      { base: EUR, quote: USD, rate: 1.25 },
      { base: GBP, quote: USD, rate: 1 },
      { base: EUR, quote: GBP, rate: 1 },
      0.25,
    );
    expect(warning).toBeUndefined();
  });

  it("warns when the gap exceeds the tolerance", () => {
    const warning = arbitrageWarning(
      EUR,
      GBP,
      { base: EUR, quote: USD, rate: 1.25 },
      { base: GBP, quote: USD, rate: 1 },
      { base: EUR, quote: GBP, rate: 1 },
      0.125,
    );
    expect(warning?.deviation).toBe(0.25);
  });

  it("uses a 1 basis point default tolerance", () => {
    const agreed = arbitrageWarning(
      EUR,
      GBP,
      { base: EUR, quote: USD, rate: 1.00005 },
      { base: GBP, quote: USD, rate: 1 },
      { base: EUR, quote: GBP, rate: 1 },
    );
    const disagreed = arbitrageWarning(
      EUR,
      GBP,
      { base: EUR, quote: USD, rate: 1.001 },
      { base: GBP, quote: USD, rate: 1 },
      { base: EUR, quote: GBP, rate: 1 },
    );
    expect(agreed).toBeUndefined();
    expect(disagreed?.deviation).toBeCloseTo(0.001, 12);
  });

  it("rejects a direct quote for a different pair", () => {
    expect(() =>
      arbitrageWarning(EUR, GBP, eurUsd, gbpUsd, {
        base: EUR,
        quote: JPY,
        rate: 160,
      }),
    ).toThrow(/not a quote for EUR\/GBP/);
  });

  it("rejects a bad tolerance", () => {
    expect(() =>
      arbitrageWarning(EUR, GBP, eurUsd, gbpUsd, direct, -0.01),
    ).toThrow(/tolerance must be a non-negative finite number/);
    expect(() =>
      arbitrageWarning(EUR, GBP, eurUsd, gbpUsd, direct, Number.NaN),
    ).toThrow(InvalidArgumentError);
  });
});
