import { describe, expect, it } from "vitest";
import {
  getAllCurrencies,
  getCurrency,
  Money,
  money,
  registerCurrency,
} from "../../src";

// The official list, published on 2026-09-17 by SIX, which maintains ISO 4217:
// every active code that has a minor unit. https://www.six-group.com
const official: [decimals: number, codes: string][] = [
  [
    0,
    "BIF CLP DJF GNF ISK JPY KMF KRW PYG RWF UGX UYI VND VUV XAF XOF XPF",
  ],
  [
    2,
    "AED AFN ALL AMD AOA ARS AUD AWG AZN BAM BBD BDT BMD BND BOB BOV BRL " +
    "BSD BTN BWP BYN BZD CAD CDF CHE CHF CHW CNY COP COU CRC CUP CVE CZK " +
    "DKK DOP DZD EGP ERN ETB EUR FJD FKP GBP GEL GHS GIP GMD GTQ GYD HKD " +
    "HNL HTG HUF IDR ILS INR IRR JMD KES KGS KHR KPW KYD KZT LAK LBP LKR " +
    "LRD LSL MAD MDL MGA MKD MMK MNT MOP MRU MUR MVR MWK MXN MXV MYR MZN " +
    "NAD NGN NIO NOK NPR NZD PAB PEN PGK PHP PKR PLN QAR RON RSD RUB SAR " +
    "SBD SCR SDG SEK SGD SHP SLE SOS SRD SSP STN SVC SYP SZL THB TJS TMT " +
    "TOP TRY TTD TWD TZS UAH USD USN UYU UZS VED VES WST XAD XCD XCG YER " +
    "ZAR ZMW ZWG",
  ],
  [
    3,
    "BHD IQD JOD KWD LYD OMR TND",
  ],
  [
    4,
    "CLF UYW",
  ],
];

const expected = official.flatMap(([decimals, codes]) =>
  codes.split(" ").map((code) => [code, decimals] as const),
);

describe("the ISO 4217 list", () => {
  it("is complete, with the official number of decimals", () => {
    expect(expected).toHaveLength(165);
    const all = getAllCurrencies();
    const ours = expected.map(([code]) => [code, all[code]?.decimals]);
    expect(ours).toEqual(expected);
  });

  it("gives every currency a symbol, and freezes it", () => {
    for (const [code] of expected) {
      const currency = getCurrency(code);
      expect(currency.code).toBe(code);
      expect(currency.symbol).not.toBe("");
      expect(Object.isFrozen(currency)).toBe(true);
    }
  });

  it("handles currencies with zero, three and four decimals", () => {
    expect(money("1.2345", "CLF").minor).toBe(12345n);
    expect(money("1.234", "TND").minor).toBe(1234n);
    expect(money("500", "XOF").minor).toBe(500n);
    expect(() => money("1.5", "XOF")).toThrow();
    expect(money("1234.56", "ALL").format()).toContain("1,234.56");
  });

  it("splits and restores amounts in every currency", () => {
    for (const [code] of expected) {
      const amount = Money.fromMinor(-100, code);
      const sum = amount.split(3).reduce((a, b) => a.add(b));
      expect(sum.equals(amount)).toBe(true);
      const stored = JSON.parse(JSON.stringify(amount), Money.reviver);
      expect(stored.equals(amount)).toBe(true);
    }
  });

  it("does not let the decimals be redefined", () => {
    expect(() =>
      registerCurrency({ code: "CLF", symbol: "UF", decimals: 2 }),
    ).toThrow(/ISO 4217/);
  });
});
