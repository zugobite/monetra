import { describe, expect, it } from "vitest";
import { getCurrency, Money, money, parseLocaleString, parseLocaleToMinor } from "../../src";

const plainSpaces = (text: string) => text.replace(/\s/g, " ").replace(/\u2019/g, "'");

const LOCALES = (
  "ar ar-EG bg bn ca cs da de de-AT de-CH de-LI el en en-GB en-IN en-ZA en-CA en-AU es es-MX es-AR " +
  "et eu fa fi fr fr-CA fr-CH fr-BE he hi hr hu hy id is it it-CH ja ka kk km ko lt lv mk ml mn mr " +
  "ms my nb ne nl nl-BE pa pl pt pt-PT ro ru sk sl sq sr sv sw ta te th tr uk ur uz vi zh zh-TW"
).split(" ");

/** The digits and separators of an amount in dollars, as `Intl` writes them. */
function intlNumber(value: string, locale: string): string {
  return new Intl.NumberFormat(locale, {
    style: "currency",
    currency: "USD",
    useGrouping: true,
  })
    .formatToParts(Number(value))
    .filter(({ type }) => ["integer", "group", "decimal", "fraction"].includes(type))
    .map((part) => part.value)
    .join("");
}

describe("separators of amounts", () => {
  it("follow the way money is written in fr-CH and de-AT", () => {
    const write = (amount: string, currency: string, locale: string) =>
      plainSpaces(money(amount, currency).format({ locale }));
    expect(write("1234.50", "CHF", "fr-CH")).toBe("1'234.50 CHF");
    expect(write("-1234.50", "CHF", "fr-CH")).toBe("-1'234.50 CHF");
    expect(write("1234567.50", "EUR", "de-AT")).toBe("€ 1.234.567,50");
  });

  it.each(LOCALES)("match Intl in %s", (locale) => {
    for (const value of ["0.05", "1234.50", "1234567.89"]) {
      expect(money(value, "USD").format({ locale, symbol: false })).toBe(intlNumber(value, locale));
    }
  });

  it("are the same for every currency and for tokens", () => {
    for (const code of ["CHF", "EUR", "USD", "USDC"]) {
      const text = money("1234.50", code).format({ locale: "fr-CH", symbol: false });
      expect(plainSpaces(text)).toMatch(/^1'234\.50/);
    }
    expect(money("1234", "JPY").format({ locale: "fr-CH", symbol: false })).not.toContain(".");
  });

  it("do not swap their meaning between currencies in en-DE", () => {
    // Intl writes €1,234.50 but 1.234,50 US$ here, and not in every version
    for (const code of ["EUR", "USD"]) {
      const text = money("1234.50", code).format({ locale: "en-DE", symbol: false });
      expect(text).toBe("1.234,50");
      expect(parseLocaleString(text, { locale: "en-DE" })).toBe("1234.50");
    }
  });

  it("do not use the escudo sign as a decimal separator", () => {
    const text = money("1234.50", "CVE").format({ locale: "pt-CV", symbol: false });
    expect(text).toMatch(/,50$/);
  });
});

describe("reading amounts in those locales", () => {
  it.each([
    ["1'234.50", "fr-CH", "1234.50"],
    ["1'234.50 CHF", "fr-CH", "1234.50"],
    ["12,50", "fr-CH", "12.50"], // still accepted, as people type it
    ["1'234,50 CHF", "fr-CH", "1234.50"], // written by earlier versions
    [",50", "fr-CH", ".50"],
    [".50", "fr-CH", ".50"],
    ["€ 1.234.567,50", "de-AT", "1234567.50"],
    ["€ 1\u00a0234\u00a0567,50", "de-AT", "1234567.50"], // earlier versions
    ["1.234", "de-AT", "1234"],
  ])("%j in %s is %s", (text, locale, expected) => {
    expect(parseLocaleString(text, { locale })).toBe(expected);
  });

  it.each([
    ["1,234.50", "fr-CH"],
    ["1.234,50", "fr-CH"],
    ["1,2,3", "fr-CH"],
    ["12.50", "de-AT"],
  ])("%j in %s is refused", (text, locale) => {
    expect(() => parseLocaleString(text, { locale })).toThrow(/Invalid/);
  });

  it.each([...LOCALES, "en-DE", "en-FR", "en-CH", "en-SE", "pt-CV", "or", "ta-LK"])(
    "reads back what format() writes in %s",
    (locale) => {
      for (const code of ["EUR", "USD", "CHF", "JPY", "KWD"]) {
        for (const minor of [0n, 5n, 100000n, 123456789n, -123456789n]) {
          const text = Money.fromMinor(minor, code).format({ locale });
          expect(parseLocaleToMinor(text, getCurrency(code), { locale }), text).toBe(minor);
        }
      }
    },
  );
});
