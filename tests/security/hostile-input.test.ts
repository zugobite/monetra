import * as fc from "fast-check";
import { afterEach, describe, expect, it } from "vitest";
import {
  Converter,
  DoubleEntryLedger,
  getCurrency,
  InvalidArgumentError,
  Ledger,
  Money,
  money,
  MoneyBag,
  parseLocaleString,
  parseLocaleToMinor,
  USD,
} from "../../src";

const usd = (amount: string) => money(amount, "USD");

/** Text made of the characters that parsers trip over. */
const nastyText = fc.oneof(
  fc.string(),
  fc.string({ unit: "binary" }),
  fc.string({
    unit: fc.constantFrom(
      ..."0123456789.,-+eExX_ '()$€%\n\t\0",
      "\u2212",
      "\u00a0",
      "\u202e",
      "\u0665",
      "\uff11",
    ),
    maxLength: 20,
  }),
);

describe("amount strings", () => {
  it("are read exactly, or refused", async () => {
    await fc.assert(
      fc.property(nastyText, (text) => {
        let minor: bigint;
        try {
          minor = usd(text).minor;
        } catch {
          return;
        }
        // Accepted text is a plain decimal, and the value is what it says
        const match = /^(-?)(\d*)(?:\.(\d{0,2}))?$/.exec(text);
        expect(match).not.toBeNull();
        const digits = BigInt(
          `${match![2]}${(match![3] ?? "").padEnd(2, "0")}`,
        );
        expect(minor).toBe(match![1] ? -digits : digits);
      }),
      { numRuns: 5000 },
    );
  });

  it.each([".-5", ".-0", "-.-5", "5.-1", "1-2", "5-", "--5", "-", "-.", "."])(
    "refuse %j",
    (text) => {
      expect(() => usd(text)).toThrow();
      expect(() => money(text, "JPY")).toThrow();
    },
  );

  it("round-trip at any size", async () => {
    await fc.assert(
      fc.property(fc.bigInt({ min: -(10n ** 60n), max: 10n ** 60n }), (n) => {
        const amount = Money.fromMinor(n, "USD");
        expect(usd(amount.toDecimalString()).minor).toBe(n);
        const revived = JSON.parse(JSON.stringify(amount), Money.reviver);
        expect(revived.minor).toBe(n);
      }),
    );
  });
});

describe("amounts typed by people", () => {
  it.each([
    ["$5 or $9", "en-US"],
    ["5/9", "en-US"],
    ["1e5", "en-US"],
    ["12-34", "en-US"],
    ["1.5.5", "en-US"],
    ["12,34", "en-US"], // 12.34 to a European, not 1234
    ["1,2345", "en-US"],
    ["1234,567", "en-US"],
    ["1,2345,678", "en-US"],
    ["1,2,345", "en-US"],
    ["1.23", "de-DE"], // 1.23 to an American, not 123
    ["1 2", "fr-FR"],
    ["5\u0665", "en-US"], // an Arabic 5
  ])("refuses %j in %s instead of guessing", (text, locale) => {
    expect(() => parseLocaleString(text, { locale })).toThrow();
  });

  it.each([
    ["$1,234.56", "en-US", "1234.56"],
    ["1234.56 USD", "en-US", "1234.56"],
    ["12,34,567.89", "en-IN", "1234567.89"],
    ["1.234.567,89 €", "de-DE", "1234567.89"],
    ["1 234,50", "fr-FR", "1234.50"],
    ["1'234.50", "de-CH", "1234.50"],
    ["CHF 1’234.50", "de-CH", "1234.50"],
    ["-$0.50", "en-US", "-0.50"],
    ["$.50", "en-US", ".50"],
    ["(1,000.00)", "en-US", "-1000.00"],
  ])("still reads %j in %s", (text, locale, expected) => {
    expect(parseLocaleString(text, { locale })).toBe(expected);
  });

  it("never yields digits that were not typed together", async () => {
    await fc.assert(
      fc.property(nastyText, (text) => {
        let result: string;
        try {
          result = parseLocaleToMinor(text, USD, {
            locale: "en-US",
          }).toString();
        } catch {
          return;
        }
        const number = /\d(?:[\d.,\s'\u2019]*\d)?/gu;
        expect(text.match(/\p{Nd}/gu)).toEqual(text.match(/\d/g));
        expect(text.match(number)).toHaveLength(1);
        expect(result).toMatch(/^-?\d+$/);
      }),
      { numRuns: 5000 },
    );
  });
});

describe("minor units from untyped data", () => {
  it.each([
    "",
    " 7 ",
    "0x10",
    "1.5",
    "1e3",
    "abc",
    true,
    [5],
    {},
    null,
    undefined,
    1.5,
    NaN,
    Infinity,
    2 ** 53, // no longer exact
    -(2 ** 53),
  ])("refuses %j", (value) => {
    expect(() => Money.fromMinor(value as any, "USD")).toThrow(
      InvalidArgumentError,
    );
  });

  it("takes a BigInt of any size, a safe number and an integer string", () => {
    expect(Money.fromMinor(2n ** 80n, "USD").minor).toBe(2n ** 80n);
    expect(Money.fromMinor(Number.MAX_SAFE_INTEGER, "USD").minor).toBe(
      BigInt(Number.MAX_SAFE_INTEGER),
    );
    expect(Money.fromMinor("-42" as any, "USD").minor).toBe(-42n);
  });

  it.each(["", "0x10", " 5 ", "1.5", "1e3"])(
    "refuses a serialized amount of %j",
    (amount) => {
      const text = JSON.stringify({ amount, currency: "USD", precision: 2 });
      expect(() => JSON.parse(text, Money.reviver)).toThrow(
        InvalidArgumentError,
      );
    },
  );
});

describe("keys that JavaScript treats specially", () => {
  const evil = JSON.parse(
    `{"type":"x","__proto__":{"polluted":1},"constructor":{"prototype":{"polluted":1}}}`,
  );

  afterEach(() => {
    expect(({} as any).polluted).toBeUndefined();
    expect((Object.prototype as any).polluted).toBeUndefined();
  });

  it("stay plain data in ledger metadata", () => {
    const ledger = new Ledger("USD");
    ledger.record(usd("1.00"), evil);
    const stored = JSON.parse(JSON.stringify(ledger.snapshot()));
    const restored = Ledger.fromSnapshot(stored);
    expect(restored.verify()).toBe(true);
    const { metadata } = restored.getHistory()[0];
    expect(Object.getPrototypeOf(metadata)).toBe(Object.prototype);
    expect(Object.hasOwn(metadata, "__proto__")).toBe(true);
    expect((metadata as any).polluted).toBeUndefined();

    // and the hash covers them
    stored.entries[0].metadata = JSON.parse(
      JSON.stringify(stored.entries[0].metadata).replace(
        '"__proto__":{"polluted":1}',
        '"__proto__":{"polluted":2}',
      ),
    );
    expect(() => Ledger.fromSnapshot(stored)).toThrow(/integrity/);
  });

  it.each(["__proto__", "constructor", "toString", "hasOwnProperty"])(
    "are not found as a currency, rate or account: %s",
    (key) => {
      expect(() => getCurrency(key)).toThrow(/not found/);
      const custom = { code: key, symbol: "?", decimals: 2 };
      expect(() =>
        new Converter("USD", { EUR: 1 }).convert(usd("1.00"), custom),
      ).toThrow();
      const books = new DoubleEntryLedger("USD");
      expect(books.getAccount(key)).toBeUndefined();
      books.createAccount({
        id: key,
        name: "n",
        type: "asset",
        currency: "USD",
      });
      expect(books.verify()).toBe(true);

      const bag = new MoneyBag();
      bag.add(Money.fromMinor(5, custom));
      expect(Object.getPrototypeOf(bag.toJSON())).not.toHaveProperty(
        "polluted",
      );
    },
  );
});

describe("long hostile strings", () => {
  // Quadratic matching needs seconds at this size, linear about a millisecond
  const size = 100_000;
  const parse = (text: string) => () =>
    parseLocaleString(text, { locale: "en-US" });

  it.each<[string, () => unknown]>([
    ["multiplier digits", () => usd("1").multiply("1".repeat(size) + "x")],
    ["divisor digits", () => usd("1").divide("1".repeat(size) + "x")],
    ["amount digits", () => usd("1".repeat(size) + "x")],
    [
      "minor units",
      () => Money.fromMinor(("1".repeat(size) + "x") as any, "USD"),
    ],
    ["letters", parse("1" + "a".repeat(size) + "!")],
    ["minus signs", parse("1" + "$-".repeat(size) + "$1")],
    ["trailing minus signs", parse("1" + " -".repeat(size) + "!")],
    ["groups", parse("1" + ",1".repeat(size))],
    ["spaces", parse("1" + " ".repeat(size) + "x")],
    ["letters and dots", parse("a.".repeat(size))],
  ])("do not stall on %s", (_name, run) => {
    const start = performance.now();
    try {
      run();
    } catch {
      // refusing is fine, as long as it is quick
    }
    expect(performance.now() - start).toBeLessThan(1000);
  });
});
