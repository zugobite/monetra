import { describe, it, expect } from "vitest";
import { CURRENCIES, EGP, EUR, USD } from "../../src/currency/iso4217";
import { Money } from "../../src/money/Money";
import { parseLocaleString, parseLocaleToMinor } from "../../src/format/parser";

describe("locale formatting and parsing agree", () => {
  const currencies = Object.values(CURRENCIES);
  const amounts = [0n, 5n, -5n, 123456789n, -123456789n];

  it.each(currencies.map((c) => [c.code, c] as const))("%s", (_code, currency) => {
    const locale = currency.locale ?? "en-US";
    for (const minor of amounts) {
      const money = Money.fromMinor(minor, currency);
      for (const options of [{}, { symbol: false }, { accounting: true }]) {
        const text = money.format(options);
        expect(parseLocaleToMinor(text, currency, { locale }), text).toBe(minor);
      }
    }
  });

  it("does not switch digits at the decimal point", () => {
    const text = Money.fromMinor(123456n, EGP).format({ locale: "ar-EG", symbol: false });
    expect(text).toBe("١٬٢٣٤٫٥٦");
  });

  it("keeps the sign of a Unicode or trailing minus", () => {
    expect(parseLocaleString("\u22121 234,50", { locale: "sv-SE" })).toBe("-1234.50");
    expect(parseLocaleString("1,234.50-", { locale: "en-US" })).toBe("-1234.50");
    expect(parseLocaleString("$-5.00", { locale: "en-US" })).toBe("-5.00");
  });

  it("ignores the dot of an abbreviated symbol", () => {
    expect(parseLocaleString("Rs.100.50", { locale: "en-US" })).toBe("100.50");
    expect(parseLocaleString("100,50 kr.", { locale: "da-DK" })).toBe("100.50");
  });

  it("refuses text that is not one amount", () => {
    expect(() => parseLocaleToMinor("1e5", USD, { locale: "en-US" })).toThrow(/Scientific/);
    expect(() => parseLocaleToMinor("12-34", EUR, { locale: "de-DE" })).toThrow(/Invalid/);
    expect(() => parseLocaleToMinor("1x2", USD, { locale: "en-US" })).toThrow(/Invalid/);
  });

  it("supports the accounting option on Money.format", () => {
    expect(Money.fromMinor(-12345n, USD).format({ accounting: true })).toBe("($123.45)");
  });
});
