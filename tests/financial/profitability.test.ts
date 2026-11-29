import { describe, it, expect } from "vitest";
import {
  grossMargin,
  operatingMargin,
  netMargin,
  returnOnEquity,
  returnOnAssets,
  profitabilityRatios,
} from "../../src/financial";
import { Money } from "../../src/money/Money";
import { USD, EUR, JPY } from "../../src/currency/iso4217";
import { CurrencyMismatchError, InvalidArgumentError } from "../../src/errors";

const usd = (amount: string) => Money.fromMajor(amount, USD);
const eur = (amount: string) => Money.fromMajor(amount, EUR);
const jpy = (amount: string) => Money.fromMajor(amount, JPY);

describe("Financial - Profitability Ratios", () => {
  // Mid-size retailer, fiscal year, USD.
  // Revenue 12,500,000 | COGS 7,750,000 | gross profit 4,750,000 (38%)
  // Operating income 1,875,000 (15%) | Net income 1,000,000 (8%)
  // Assets 8,000,000 (ROA 12.5%) | Equity 4,000,000 (ROE 25%)
  const retailer = {
    revenue: usd("12500000"),
    cogs: usd("7750000"),
    operatingIncome: usd("1875000"),
    netIncome: usd("1000000"),
    totalAssets: usd("8000000"),
    shareholdersEquity: usd("4000000"),
  };

  describe("grossMargin", () => {
    it("returns the gross profit retained from each dollar of revenue", () => {
      // (12,500,000 - 7,750,000) / 12,500,000 = 0.38
      expect(grossMargin(retailer.revenue, retailer.cogs)).toBe(0.38);
    });

    it("returns a decimal, so 15% is 0.15", () => {
      expect(grossMargin(usd("1000"), usd("850"))).toBe(0.15);
    });

    it("returns zero when cost of goods sold equals revenue", () => {
      expect(grossMargin(usd("500000"), usd("500000"))).toBe(0);
    });

    it("returns 1 when there is no cost of goods sold", () => {
      expect(grossMargin(usd("250000"), usd("0"))).toBe(1);
    });

    it("returns a negative margin when goods are sold below cost", () => {
      // (500,000 - 650,000) / 500,000 = -0.30
      expect(grossMargin(usd("500000"), usd("650000"))).toBe(-0.3);
    });

    it("keeps the same ratio for a zero-decimal currency", () => {
      // (1,000 - 850) / 1,000 = 0.15 yen, same decimal as USD cents
      expect(grossMargin(jpy("1000"), jpy("850"))).toBe(0.15);
    });

    it("throws when revenue is zero", () => {
      expect(() => grossMargin(usd("0"), usd("100"))).toThrow(
        InvalidArgumentError,
      );
      expect(() => grossMargin(usd("0"), usd("100"))).toThrow(
        /Revenue cannot be zero/,
      );
    });

    it("throws when currencies differ", () => {
      expect(() => grossMargin(usd("1000"), eur("850"))).toThrow(
        CurrencyMismatchError,
      );
    });
  });

  describe("operatingMargin", () => {
    it("returns operating income as a share of revenue", () => {
      expect(operatingMargin(retailer.revenue, retailer.operatingIncome)).toBe(
        0.15,
      );
    });

    it("returns a negative margin when operations lose money", () => {
      // -120,000 / 2,400,000 = -0.05
      expect(operatingMargin(usd("2400000"), usd("-120000"))).toBe(-0.05);
    });

    it("returns zero when operating income is zero", () => {
      expect(operatingMargin(usd("2400000"), usd("0"))).toBe(0);
    });

    it("throws when revenue is zero", () => {
      expect(() => operatingMargin(usd("0"), usd("-100"))).toThrow(
        /Revenue cannot be zero/,
      );
    });

    it("throws when currencies differ", () => {
      expect(() => operatingMargin(eur("1000"), usd("150"))).toThrow(
        CurrencyMismatchError,
      );
    });
  });

  describe("netMargin", () => {
    it("returns net income as a share of revenue", () => {
      // 1,000,000 / 12,500,000 = 0.08
      expect(netMargin(retailer.revenue, retailer.netIncome)).toBe(0.08);
    });

    it("returns a decimal, so 15% is 0.15", () => {
      expect(netMargin(usd("2000"), usd("300"))).toBe(0.15);
    });

    it("returns a negative margin for a net loss", () => {
      // -180,000 / 2,400,000 = -0.075
      expect(netMargin(usd("2400000"), usd("-180000"))).toBe(-0.075);
    });

    it("returns zero when the period breaks even", () => {
      expect(netMargin(usd("2400000"), usd("0"))).toBe(0);
    });

    it("is exact for amounts that are only a few cents", () => {
      // $0.01 / $0.03
      expect(netMargin(usd("0.03"), usd("0.01"))).toBeCloseTo(1 / 3, 10);
    });

    it("throws when revenue is zero", () => {
      expect(() => netMargin(usd("0"), usd("-50"))).toThrow(
        InvalidArgumentError,
      );
    });

    it("throws when currencies differ", () => {
      expect(() => netMargin(usd("1000"), eur("80"))).toThrow(
        CurrencyMismatchError,
      );
    });
  });

  describe("returnOnEquity", () => {
    it("returns profit per dollar of shareholders' equity", () => {
      expect(
        returnOnEquity(retailer.netIncome, retailer.shareholdersEquity),
      ).toBe(0.25);
    });

    it("returns a decimal, so 15% is 0.15", () => {
      expect(returnOnEquity(usd("150"), usd("1000"))).toBe(0.15);
    });

    it("returns a negative ROE when the company loses money", () => {
      // -180,000 / 1,200,000 = -0.15
      expect(returnOnEquity(usd("-180000"), usd("1200000"))).toBe(-0.15);
    });

    it("inverts the sign when equity itself is negative", () => {
      // Profit of 100,000 on equity of -200,000 = -0.5.
      // The period was profitable; the negative ratio comes from the deficit.
      expect(returnOnEquity(usd("100000"), usd("-200000"))).toBe(-0.5);
    });

    it("returns zero when net income is zero", () => {
      expect(returnOnEquity(usd("0"), usd("1200000"))).toBe(0);
    });

    it("throws when equity is zero", () => {
      expect(() => returnOnEquity(usd("100000"), usd("0"))).toThrow(
        InvalidArgumentError,
      );
      expect(() => returnOnEquity(usd("100000"), usd("0"))).toThrow(
        /Shareholders' equity cannot be zero/,
      );
    });

    it("throws when currencies differ", () => {
      expect(() => returnOnEquity(usd("100000"), eur("400000"))).toThrow(
        CurrencyMismatchError,
      );
    });
  });

  describe("returnOnAssets", () => {
    it("returns profit per dollar of assets", () => {
      // 1,000,000 / 8,000,000 = 0.125
      expect(returnOnAssets(retailer.netIncome, retailer.totalAssets)).toBe(
        0.125,
      );
    });

    it("returns a decimal, so 15% is 0.15", () => {
      expect(returnOnAssets(usd("150"), usd("1000"))).toBe(0.15);
    });

    it("returns a negative ROA for a net loss", () => {
      // -180,000 / 3,000,000 = -0.06
      expect(returnOnAssets(usd("-180000"), usd("3000000"))).toBe(-0.06);
    });

    it("returns zero when net income is zero", () => {
      expect(returnOnAssets(usd("0"), usd("3000000"))).toBe(0);
    });

    it("throws when total assets are zero", () => {
      expect(() => returnOnAssets(usd("100000"), usd("0"))).toThrow(
        /Total assets cannot be zero/,
      );
    });

    it("throws when currencies differ", () => {
      expect(() => returnOnAssets(eur("100000"), usd("800000"))).toThrow(
        CurrencyMismatchError,
      );
    });
  });

  describe("profitabilityRatios", () => {
    it("returns every ratio for a profitable retailer", () => {
      const ratios = profitabilityRatios(
        {
          revenue: retailer.revenue,
          cogs: retailer.cogs,
          operatingIncome: retailer.operatingIncome,
          netIncome: retailer.netIncome,
        },
        {
          totalAssets: retailer.totalAssets,
          shareholdersEquity: retailer.shareholdersEquity,
        },
      );

      expect(ratios).toEqual({
        grossMargin: 0.38,
        operatingMargin: 0.15,
        netMargin: 0.08,
        roe: 0.25,
        roa: 0.125,
      });
    });

    it("returns negative income ratios for a loss-making year", () => {
      // Revenue 2,400,000 still covers COGS, but operations and the
      // bottom line are losses.
      const ratios = profitabilityRatios(
        {
          revenue: usd("2400000"),
          cogs: usd("1800000"),
          operatingIncome: usd("-120000"),
          netIncome: usd("-180000"),
        },
        {
          totalAssets: usd("3000000"),
          shareholdersEquity: usd("1200000"),
        },
      );

      expect(ratios.grossMargin).toBe(0.25);
      expect(ratios.operatingMargin).toBe(-0.05);
      expect(ratios.netMargin).toBe(-0.075);
      expect(ratios.roe).toBe(-0.15);
      expect(ratios.roa).toBe(-0.06);
    });

    it("accepts a full euro statement with the same formulas", () => {
      // Manufacturer: revenue 8,400,000; COGS 5,040,000 (gross margin 40%);
      // operating income 1,260,000 (15%); net income 672,000 (8%);
      // assets 5,600,000 (ROA 12%); equity 2,800,000 (ROE 24%).
      const ratios = profitabilityRatios(
        {
          revenue: eur("8400000"),
          cogs: eur("5040000"),
          operatingIncome: eur("1260000"),
          netIncome: eur("672000"),
        },
        {
          totalAssets: eur("5600000"),
          shareholdersEquity: eur("2800000"),
        },
      );

      expect(ratios).toEqual({
        grossMargin: 0.4,
        operatingMargin: 0.15,
        netMargin: 0.08,
        roe: 0.24,
        roa: 0.12,
      });
    });

    it("throws when the income statement mixes currencies", () => {
      expect(() =>
        profitabilityRatios(
          {
            revenue: retailer.revenue,
            cogs: eur("7750000"),
            operatingIncome: retailer.operatingIncome,
            netIncome: retailer.netIncome,
          },
          {
            totalAssets: retailer.totalAssets,
            shareholdersEquity: retailer.shareholdersEquity,
          },
        ),
      ).toThrow(CurrencyMismatchError);
    });

    it("throws when the balance sheet currency does not match income", () => {
      expect(() =>
        profitabilityRatios(
          {
            revenue: retailer.revenue,
            cogs: retailer.cogs,
            operatingIncome: retailer.operatingIncome,
            netIncome: retailer.netIncome,
          },
          {
            totalAssets: eur("8000000"),
            shareholdersEquity: eur("4000000"),
          },
        ),
      ).toThrow(CurrencyMismatchError);
    });

    it("throws when revenue is zero", () => {
      expect(() =>
        profitabilityRatios(
          {
            revenue: usd("0"),
            cogs: usd("0"),
            operatingIncome: usd("0"),
            netIncome: usd("0"),
          },
          {
            totalAssets: usd("1000"),
            shareholdersEquity: usd("1000"),
          },
        ),
      ).toThrow(/Revenue cannot be zero/);
    });

    it("throws when equity is zero and does not invent a ratio", () => {
      expect(() =>
        profitabilityRatios(
          {
            revenue: retailer.revenue,
            cogs: retailer.cogs,
            operatingIncome: retailer.operatingIncome,
            netIncome: retailer.netIncome,
          },
          {
            totalAssets: retailer.totalAssets,
            shareholdersEquity: usd("0"),
          },
        ),
      ).toThrow(/Shareholders' equity cannot be zero/);
    });

    it("throws when total assets are zero", () => {
      expect(() =>
        profitabilityRatios(
          {
            revenue: retailer.revenue,
            cogs: retailer.cogs,
            operatingIncome: retailer.operatingIncome,
            netIncome: retailer.netIncome,
          },
          {
            totalAssets: usd("0"),
            shareholdersEquity: retailer.shareholdersEquity,
          },
        ),
      ).toThrow(/Total assets cannot be zero/);
    });
  });

  it("collapses minor units that differ only past 2^53 when the ratio uses Number(minor)", () => {
    const one = Money.fromMinor(1n, USD);
    const exact = Money.fromMinor(2n ** 53n, USD);
    const neighbor = Money.fromMinor(2n ** 53n + 1n, USD);
    expect(exact.minor).not.toBe(neighbor.minor);
    expect(operatingMargin(one, exact)).toBe(operatingMargin(one, neighbor));
    expect(netMargin(one, exact)).toBe(netMargin(one, neighbor));
    expect(returnOnEquity(exact, one)).toBe(returnOnEquity(neighbor, one));
    expect(returnOnAssets(exact, one)).toBe(returnOnAssets(neighbor, one));
    // Subtraction happens in bigint before Number(), so a one-minor gap can survive.
    expect(grossMargin(exact, one)).not.toBe(grossMargin(neighbor, one));
  });
});
