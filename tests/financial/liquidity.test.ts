import { describe, it, expect } from "vitest";
import {
  HEALTHY_LIQUIDITY_RANGES,
  cashRatio,
  currentRatio,
  liquidityRatios,
  quickRatio,
} from "../../src/financial/liquidity";
import { Money } from "../../src/money/Money";
import { USD, EUR } from "../../src/currency/iso4217";
import { CurrencyMismatchError } from "../../src/errors/CurrencyMismatchError";

describe("Financial - Liquidity Ratios", () => {
  describe("healthy balance sheet", () => {
    // Current assets cover liabilities 2.25x, quick assets 1.65x, cash 0.45x.
    const currentAssets = Money.fromMajor("450000.00", USD);
    const inventory = Money.fromMajor("120000.00", USD);
    const cash = Money.fromMajor("90000.00", USD);
    const currentLiabilities = Money.fromMajor("200000.00", USD);

    it("should calculate each ratio as a number, not a percentage", () => {
      // 450,000 / 200,000 = 2.25, not 225
      expect(currentRatio(currentAssets, currentLiabilities)).toBe(2.25);
      // (450,000 - 120,000) / 200,000 = 1.65, not 165
      expect(quickRatio(currentAssets, inventory, currentLiabilities)).toBe(
        1.65,
      );
      // 90,000 / 200,000 = 0.45, not 45
      expect(cashRatio(cash, currentLiabilities)).toBe(0.45);
    });

    it("should sit above the typical healthy ranges", () => {
      const ratios = liquidityRatios({
        currentAssets,
        currentLiabilities,
        inventory,
        cash,
      });

      expect(ratios.currentRatio).toBeGreaterThan(
        HEALTHY_LIQUIDITY_RANGES.currentRatio,
      );
      expect(ratios.quickRatio).toBeGreaterThan(
        HEALTHY_LIQUIDITY_RANGES.quickRatio,
      );
      expect(ratios.cashRatio).toBeGreaterThan(
        HEALTHY_LIQUIDITY_RANGES.cashRatio,
      );
      expect(ratios).toEqual({
        currentRatio: 2.25,
        quickRatio: 1.65,
        cashRatio: 0.45,
      });
    });
  });

  describe("stressed balance sheet", () => {
    // Thin current coverage, almost no quick assets, and very little cash.
    const currentAssets = Money.fromMajor("100000.00", USD);
    const inventory = Money.fromMajor("85000.00", USD);
    const cash = Money.fromMajor("8000.00", USD);
    const currentLiabilities = Money.fromMajor("200000.00", USD);

    it("should calculate ratios below the typical healthy ranges", () => {
      const ratios = liquidityRatios({
        currentAssets,
        currentLiabilities,
        inventory,
        cash,
      });

      // 100,000 / 200,000 = 0.5
      expect(ratios.currentRatio).toBe(0.5);
      // (100,000 - 85,000) / 200,000 = 0.075
      expect(ratios.quickRatio).toBe(0.075);
      // 8,000 / 200,000 = 0.04
      expect(ratios.cashRatio).toBe(0.04);

      expect(ratios.currentRatio).toBeLessThan(
        HEALTHY_LIQUIDITY_RANGES.currentRatio,
      );
      expect(ratios.quickRatio).toBeLessThan(
        HEALTHY_LIQUIDITY_RANGES.quickRatio,
      );
      expect(ratios.cashRatio).toBeLessThan(HEALTHY_LIQUIDITY_RANGES.cashRatio);
    });

    it("should return a negative quick ratio when inventory exceeds current assets", () => {
      const assets = Money.fromMajor("50000.00", USD);
      const overweightInventory = Money.fromMajor("80000.00", USD);
      const liabilities = Money.fromMajor("100000.00", USD);

      // (50,000 - 80,000) / 100,000 = -0.3
      expect(quickRatio(assets, overweightInventory, liabilities)).toBe(-0.3);
    });
  });

  describe("zero current liabilities", () => {
    const currentAssets = Money.fromMajor("450000.00", USD);
    const inventory = Money.fromMajor("120000.00", USD);
    const cash = Money.fromMajor("90000.00", USD);
    const zeroLiabilities = Money.zero(USD);

    it("should return Infinity when there are no short-term obligations", () => {
      expect(currentRatio(currentAssets, zeroLiabilities)).toBe(Infinity);
      expect(quickRatio(currentAssets, inventory, zeroLiabilities)).toBe(
        Infinity,
      );
      expect(cashRatio(cash, zeroLiabilities)).toBe(Infinity);

      expect(
        liquidityRatios({
          currentAssets,
          currentLiabilities: zeroLiabilities,
          inventory,
          cash,
        }),
      ).toEqual({
        currentRatio: Infinity,
        quickRatio: Infinity,
        cashRatio: Infinity,
      });
    });

    it("should return Infinity when the numerator is also zero", () => {
      const zero = Money.zero(USD);
      expect(currentRatio(zero, zero)).toBe(Infinity);
      expect(quickRatio(zero, zero, zero)).toBe(Infinity);
      expect(cashRatio(zero, zero)).toBe(Infinity);
    });

    it("should still reject a currency mismatch when liabilities are zero", () => {
      const zeroEur = Money.zero(EUR);
      expect(() => currentRatio(currentAssets, zeroEur)).toThrow(
        CurrencyMismatchError,
      );
      expect(() =>
        quickRatio(
          currentAssets,
          Money.fromMajor("1.00", EUR),
          zeroLiabilities,
        ),
      ).toThrow(CurrencyMismatchError);
      expect(() => cashRatio(Money.zero(EUR), zeroLiabilities)).toThrow(
        CurrencyMismatchError,
      );
    });
  });

  describe("currency validation", () => {
    const currentAssets = Money.fromMajor("100.00", USD);
    const inventory = Money.fromMajor("40.00", USD);
    const cash = Money.fromMajor("25.00", USD);
    const currentLiabilities = Money.fromMajor("50.00", USD);

    it("should throw when current assets and liabilities differ", () => {
      const liabilitiesEur = Money.fromMajor("50.00", EUR);
      expect(() => currentRatio(currentAssets, liabilitiesEur)).toThrow(
        CurrencyMismatchError,
      );
    });

    it("should throw when inventory uses a different currency", () => {
      const inventoryEur = Money.fromMajor("40.00", EUR);
      expect(() =>
        quickRatio(currentAssets, inventoryEur, currentLiabilities),
      ).toThrow(CurrencyMismatchError);
    });

    it("should throw when cash uses a different currency", () => {
      const cashEur = Money.fromMajor("25.00", EUR);
      expect(() => cashRatio(cashEur, currentLiabilities)).toThrow(
        CurrencyMismatchError,
      );
    });

    it("should throw from the bundled helper when any input differs", () => {
      expect(() =>
        liquidityRatios({
          currentAssets,
          currentLiabilities: Money.fromMajor("50.00", EUR),
          inventory,
          cash,
        }),
      ).toThrow(CurrencyMismatchError);

      expect(() =>
        liquidityRatios({
          currentAssets,
          currentLiabilities,
          inventory: Money.fromMajor("40.00", EUR),
          cash,
        }),
      ).toThrow(CurrencyMismatchError);

      expect(() =>
        liquidityRatios({
          currentAssets,
          currentLiabilities,
          inventory,
          cash: Money.fromMajor("25.00", EUR),
        }),
      ).toThrow(CurrencyMismatchError);
    });
  });

  it("should not treat negative liabilities as the zero-liability case", () => {
    const assets = Money.fromMajor("200.00", USD);
    const liabilities = Money.fromMajor("-100.00", USD);
    // -100 is not zero, so the ratio is defined: 200 / -100 = -2
    expect(currentRatio(assets, liabilities)).toBe(-2);
  });

  it("collapses minor units that differ only past 2^53 into the same ratio", () => {
    const one = Money.fromMinor(1n, USD);
    const exact = Money.fromMinor(2n ** 53n, USD);
    const neighbor = Money.fromMinor(2n ** 53n + 1n, USD);
    expect(exact.minor).not.toBe(neighbor.minor);
    expect(currentRatio(exact, one)).toBe(currentRatio(neighbor, one));
    expect(quickRatio(exact, Money.zero(USD), one)).toBe(
      quickRatio(neighbor, Money.zero(USD), one),
    );
    expect(cashRatio(exact, one)).toBe(cashRatio(neighbor, one));
  });
});
