import { describe, expect, it } from "vitest";
import {
  CURRENCIES,
  getCurrency,
  Money,
  money,
  parseLocaleString,
  parseLocaleToMinor,
} from "../../src";

const read = (text: string, locale = "en-US") =>
  parseLocaleString(text, { locale });

describe("text around an amount", () => {
  it.each([
    ["$100.00 (USD)", "en-US", "100.00"],
    ["25.00 US dollars (next day)", "en-US", "25.00"],
    ["100,00 € [EUR]", "de-DE", "100.00"],
    ["5 US-Dollar", "de-DE", "5"],
    ["1,00 St.-Helena-Pfund", "de-DE", "1.00"],
    ["1,00 кины Папуа – Новой Гвинеи", "ru-RU", "1.00"],
  ])("does not make %j in %s negative", (text, locale, expected) => {
    expect(read(text, locale)).toBe(expected);
  });

  it.each([
    "(100.00)",
    "($100.00)",
    "$(100.00)",
    "(100.00 €)",
    "(USD 100.00)",
    "-100.00",
    "100.00-",
    "USD-100.00",
    "$ - 100.00",
    "100.00 USD-",
  ])("still reads %j as negative", (text) => {
    expect(read(text)).toBe("-100.00");
  });

  it.each([
    "100 (incl. VAT)",
    "(100",
    "100)",
    "[USD 100",
    "--5",
    "+-5",
    "-5-",
    "\u20135", // an en dash, which used to disappear
    "\u2013 USD 5",
    "5.-", // five francs, not minus five
    "5,-",
    "100/-",
  ])("refuses %j, because the sign is not clear", (text) => {
    expect(() => read(text)).toThrow(/Invalid/);
  });

  it.each([
    ["1 dollar", "1"],
    ["1 US dollar", "1"],
    ["5 euro", "5"],
    ["5 euros", "5"],
  ])("reads the name in %j, singular or plural", (text, expected) => {
    expect(read(text)).toBe(expected);
  });

  it.each([
    ["5k", "en-US"],
    ["5 K", "en-US"],
    ["$1.5M", "en-US"],
    ["1.5 million", "en-US"],
    ["1.5bn USD", "en-US"],
    ["50%", "en-US"],
    ["50 % USD", "en-US"],
    ["5k€", "fr-FR"],
    ["5 mil", "es-ES"],
    ["5 Mio. €", "de-DE"],
    ["100 тыс. руб.", "ru-RU"],
    ["5万円", "ja-JP"],
    ["5 अरब", "hi-IN"], // a billion, and a word in the name of the dirham
    ["5 crore", "en-IN"],
    ["5.00 per kg", "en-US"],
    ["🐕5", "en-US"],
    [`5 ${"USD ".repeat(100)}`, "en-US"],
  ])("refuses %j in %s, because the text may change the amount", (text, locale) => {
    expect(() => read(text, locale)).toThrow(/is not a currency/);
  });

  it.each([
    ["5 USD", "en-US", "5"],
    ["5usd", "en-US", "5"],
    ["US$5", "en-US", "5"],
    ["$5 USD", "en-US", "5"],
    ["5 dollars", "en-US", "5"],
    ["5 Dollar", "de-DE", "5"],
    ["5 $US", "fr-FR", "5"],
    ["+5", "en-US", "5"],
    ["Rs.500", "en-IN", "500"],
    ["100 руб.", "ru-RU", "100"],
    ["100 TL", "tr-TR", "100"],
    ["100円", "ja-JP", "100"],
    ["K5.00", "en-US", "5.00"],
  ])("reads %j in %s", (text, locale, expected) => {
    expect(read(text, locale)).toBe(expected);
  });

  it("reads a symbol that looks like a number word once the currency is known", () => {
    const kyat = getCurrency("MMK");
    const text = money("5.00", "MMK").format({ locale: "de-DE" });
    expect(text).toMatch(/\dK$|\sK$/);
    expect(() => read(text, "de-DE")).toThrow(/is not a currency/);
    expect(parseLocaleToMinor(text, kyat, { locale: "de-DE" })).toBe(500n);
    expect(() => parseLocaleToMinor("5k", getCurrency("USD"), { locale: "en-US" })).toThrow();
  });
});

describe("a separator before the first digit", () => {
  it.each([
    [",50", "en-US"],
    ["€,50", "en-US"],
    ["USD,50", "en-US"],
    [".50", "de-DE"],
    ["€.50", "de-DE"],
    ["USD.50", "de-DE"],
    [".5.5", "en-US"],
    ["..5", "en-US"],
    ["5..", "en-US"],
    ["5,,", "en-US"],
  ])("refuses %j in %s", (text, locale) => {
    expect(() => read(text, locale)).toThrow(/Invalid/);
  });

  it.each([
    [".50", "en-US", ".50"],
    ["-$.50", "en-US", "-.50"],
    ["USD.50", "en-US", ".50"], // this was read as 50
    [",50", "de-DE", ".50"],
    ["Rs.50", "en-US", "50"],
    ["1,234.", "en-US", "1234"],
  ])("reads %j in %s", (text, locale, expected) => {
    expect(read(text, locale)).toBe(expected);
  });

  it.each(["", "abc", "$", "-"])("refuses %j, which has no digits", (text) => {
    expect(() => read(text)).toThrow(/no digits/);
  });
});

describe("amounts that format() wrote", () => {
  it.each(["en-US", "de-DE", "fr-CA", "ar-EG", "he-IL", "ja-JP", "ru-RU", "hi-IN", "ta-IN", "uz"])(
    "are read back in %s, whatever the currency and style",
    (locale) => {
      for (const currency of Object.values(CURRENCIES)) {
        for (const minor of [0n, 100n, 200n, 500n, -123456789n]) {
          for (const options of [{}, { accounting: true }, { display: "code" }, { display: "name" }] as const) {
            const text = Money.fromMinor(minor, currency).format({ locale, ...options });
            expect(parseLocaleToMinor(text, currency, { locale }), text).toBe(minor);
          }
        }
      }
    },
  );

  it.each(["en-US", "de-DE", "sv-SE", "pl-PL", "ru-RU"])(
    "are read in %s with the currency name for any number of decimals",
    (locale) => {
      for (const currency of Object.values(CURRENCIES)) {
        for (const minimumFractionDigits of [0, 2]) {
          const formatter = new Intl.NumberFormat(locale, {
            style: "currency",
            currency: currency.code,
            currencyDisplay: "name",
            minimumFractionDigits,
            maximumFractionDigits: 2,
          });
          for (const amount of [1, 2, 5]) {
            const text = formatter.format(amount);
            expect(Number(read(text, locale)), text).toBe(amount);
          }
        }
      }
    },
  );

  it("do not fill the memory when every request has another locale", () => {
    for (let i = 0; i < 60; i++) {
      expect(() => read("5 x", `en-x-${i}`)).toThrow();
    }
    expect(read("5 dollars", "en-x-0")).toBe("5");
  }, 20_000);
});
