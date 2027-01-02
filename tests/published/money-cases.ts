import { Cases, numbers } from "./compare";

const MODES = [
  "HALF_UP",
  "HALF_DOWN",
  "HALF_EVEN",
  "FLOOR",
  "CEIL",
  "TRUNCATE",
];
const LOCALES = [
  "en-US",
  "en-GB",
  "en-IN",
  "de-DE",
  "de-AT",
  "de-CH",
  "fr-FR",
  "fr-CH",
  "es-ES",
  "pt-BR",
  "nl-NL",
  "sv-SE",
  "pl-PL",
  "ru-RU",
  "tr-TR",
  "ja-JP",
  "hi-IN",
  "ar-EG",
];
const CODES = ["USD", "EUR", "GBP", "CHF", "JPY", "KWD", "INR"];

/** What people type into an amount field. */
const TYPED = [
  "5",
  "5.00",
  "5,00",
  "0.5",
  ".5",
  ",5",
  ",50",
  ".50",
  "1234.5",
  "1,234.50",
  "1.234,50",
  "1 234,50",
  "1'234.50",
  "1,234,567",
  "1.234.567",
  "12,34",
  "12,34,567.50",
  " 5 ",
  "+5",
  "-5",
  "\u22125",
  "5-",
  "(5)",
  "($5.00)",
  "-$5",
  "$-5",
  "$5",
  "$ 5",
  "5$",
  "5 \u20ac",
  "\u20ac5",
  "\u00a35.50",
  "US$5",
  "USD 5",
  "5 USD",
  "usd 5",
  "$5 USD",
  "$100.00 (USD)",
  "1 dollar",
  "5 dollars",
  "1 US dollar",
  "1 euro",
  "5 euros",
  "1 pound",
  "Rs. 500",
  "500 kr",
  "5 z\u0142",
  "5 US-Dollar",
  "USD.50",
  "5k",
  "5 K",
  "$1.5M",
  "1.5 million",
  "50%",
  "5.-",
  "100/-",
  "1e5",
  "0x10",
  "$5 or $9",
  "12-34",
  "1.2.3",
  "Total: 5.00",
  "100 (incl. VAT)",
  "abc",
  "$",
  "",
  " ",
  "NaN",
  "\u0665\u066b\u0665",
  "9".repeat(40),
];

/** The calls that Monetra and monetra-core share. */
export function moneyCases(lib: any): Cases {
  const { Money, money } = lib;
  const cases: Cases = {};
  const pick = numbers(1);

  cases["currencies"] = () =>
    Object.values(lib.getAllCurrencies())
      .map((c: any) => `${c.code} ${c.decimals} ${c.symbol}`)
      .sort();
  for (const code of CODES) {
    cases[`getMinorUnitExponent ${code}`] = () =>
      lib.getMinorUnitExponent(lib.getCurrency(code));
  }

  // Reading text
  for (const locale of ["en-US", "de-DE", "fr-FR", "fr-CH"]) {
    for (const typed of TYPED) {
      cases[`parseLocaleString(${JSON.stringify(typed)}) ${locale}`] = () =>
        lib.parseLocaleString(typed, { locale });
    }
  }
  for (const typed of TYPED) {
    cases[`parseLocaleToMinor(${JSON.stringify(typed)}, USD) en-US`] = () =>
      lib.parseLocaleToMinor(typed, lib.USD, { locale: "en-US" });
    cases[`parseToMinor(${JSON.stringify(typed)}, USD)`] = () =>
      lib.parseToMinor(typed, lib.USD);
    cases[`money(${JSON.stringify(typed)}, USD)`] = () => money(typed, "USD");
  }
  // The same text that a browser or spreadsheet would write
  for (const locale of LOCALES) {
    for (const currency of CODES) {
      for (const currencyDisplay of [
        "symbol",
        "narrowSymbol",
        "code",
        "name",
      ] as const) {
        for (const minimumFractionDigits of [0, 2]) {
          const written = new Intl.NumberFormat(locale, {
            style: "currency",
            currency,
            currencyDisplay,
            minimumFractionDigits,
            maximumFractionDigits: 2,
          });
          for (const amount of [1, 5, 1234.5, -20]) {
            const typed = written.format(amount);
            cases[`parseLocaleString(${JSON.stringify(typed)}) ${locale}`] =
              () => lib.parseLocaleString(typed, { locale });
          }
        }
      }
    }
  }

  // Writing text
  for (const locale of LOCALES) {
    for (const currency of CODES) {
      for (const amount of ["0", "1", "-1234567"]) {
        for (const options of [
          {},
          { symbol: false },
          { display: "code" },
          { display: "name" },
          { accounting: true },
        ]) {
          const name = `money("${amount}", ${currency}).format(${JSON.stringify({ locale, ...options })})`;
          cases[name] = () =>
            money(amount, currency).format({ locale, ...options });
        }
      }
    }
  }
  cases["format(money)"] = () => lib.format(money("5", "USD"));

  // Creating amounts
  for (const value of [
    0,
    5,
    -5,
    1.5,
    NaN,
    Infinity,
    2 ** 53,
    "5",
    "",
    "0x10",
    true,
    null,
    5n,
  ]) {
    const name = typeof value === "string" ? `"${value}"` : String(value);
    cases[`Money.fromMinor(${name})`] = () => Money.fromMinor(value, "USD");
    cases[`Money.fromCents(${name})`] = () => Money.fromCents(value, "USD");
  }
  for (const value of ["5", "-5.05", "5.001", "1e3", "", ".5", "5.", "1,000"]) {
    for (const currency of ["USD", "JPY", "ETH"]) {
      cases[`Money.fromMajor("${value}", ${currency})`] = () =>
        Money.fromMajor(value, currency);
      cases[`Money.fromDecimal("${value}", ${currency})`] = () =>
        Money.fromDecimal(value, currency);
    }
  }
  const floats = [
    0,
    0.1,
    0.5,
    1.005,
    2.675,
    -0.125,
    0.1 + 0.2,
    1e-7,
    1e21,
    999999.99,
    12345678901234.56,
    NaN,
    Infinity,
    ...Array.from({ length: 200 }, () => pick(-99999999, 99999999) / 1000),
  ];
  for (const value of floats) {
    for (const currency of ["USD", "JPY", "ETH"]) {
      cases[`Money.fromFloat(${value}, ${currency})`] = () =>
        Money.fromFloat(value, currency, { suppressWarning: true });
    }
  }
  cases["unknown currency"] = () => money("5", "QQQ");
  cases["Money.zero"] = () => Money.zero("USD");

  // Calculating
  const factors = [
    "0",
    "1",
    "0.5",
    "-1.5",
    "1.005",
    "0.333333",
    "",
    "0x10",
    "1e2",
    3,
    0.1,
    1 / 3,
    NaN,
  ];
  for (let i = 0; i < 40; i++) {
    const minor = pick(-500000, 500000);
    const factor = factors[i % factors.length];
    const percent = pick(-20000, 20000) / 100;
    const parts = pick(1, 12);
    const ratios = Array.from({ length: pick(1, 6) }, () => pick(0, 100));
    const a = () => Money.fromMinor(minor, "USD");
    for (const rounding of MODES) {
      cases[`${minor} multiply ${JSON.stringify(factor)} ${rounding}`] = () =>
        a().multiply(factor, { rounding });
      cases[`${minor} divide ${JSON.stringify(factor)} ${rounding}`] = () =>
        a().divide(factor, { rounding });
      cases[`${minor} percentage ${percent} ${rounding}`] = () => [
        a().percentage(percent, rounding),
        a().addPercent(percent, rounding),
        a().subtractPercent(percent, rounding),
      ];
    }
    cases[`${minor} split ${parts}`] = () => a().split(parts);
    cases[`${minor} allocate ${ratios}`] = () => a().allocate(ratios);
    const other = Money.fromMinor(pick(-500000, 500000), "USD");
    cases[`${minor} and ${other.minor}`] = () => {
      const b = Money.fromMinor(other.minor, "USD");
      return [
        a().add(b),
        a().subtract(b),
        a().compare(b),
        a().equals(b),
        a().greaterThan(b),
        a().lessThan(b),
        a().greaterThanOrEqual(b),
        a().lessThanOrEqual(b),
        Money.min(a(), b),
        Money.max(a(), b),
        a().abs(),
        a().negate(),
        a().isPositive(),
        a().isNegative(),
        a().isZero(),
        a().clamp(Money.zero("USD"), money("100", "USD")),
        a().toDecimalString(),
        a().toString(),
        a().toJSON(),
      ];
    };
  }
  // Exact halves, with the rounding left out
  for (const minor of [5, 15, 25, -5, -15, -25]) {
    cases[`${minor} with the default rounding`] = () => {
      const a = Money.fromMinor(minor, "USD");
      return [
        () => a.multiply("0.1"),
        () => a.divide(10),
        () => a.percentage(10),
        () => a.addPercent(10),
        () => a.subtractPercent(10),
        () => Money.fromFloat(minor / 1000, "USD", { suppressWarning: true }),
      ].map((run) => {
        try {
          return run();
        } catch (error) {
          return (error as Error).name;
        }
      });
    };
  }
  cases["convertWithFees with defaults"] = () =>
    lib.convertWithFees({ amount: money("10", "USD"), to: "EUR", rate: 0.9 });
  cases["format with defaults"] = () =>
    [...CODES, "ETH"].map((code) => money("-1234", code).format());

  for (const mode of MODES) {
    for (const value of [-25n, -15n, -11n, 0n, 11n, 15n, 25n]) {
      cases[`divideWithRounding(${value}, 10, ${mode})`] = () =>
        lib.divideWithRounding(value, 10n, mode);
    }
  }
  for (const parts of [0, -1, 1.5, "3", NaN]) {
    cases[`split(${JSON.stringify(parts)})`] = () =>
      money("10", "USD").split(parts);
  }
  cases["allocate([])"] = () => money("10", "USD").allocate([]);
  cases["allocate([0])"] = () => money("10", "USD").allocate([0]);
  cases["allocate([-1, 2])"] = () => money("10", "USD").allocate([-1, 2]);
  cases["add another currency"] = () =>
    money("1", "USD").add(money("1", "EUR"));
  cases["assertSameCurrency"] = () =>
    lib.assertSameCurrency(money("1", "USD"), money("1", "EUR"));
  cases["assertNonNegative"] = () => lib.assertNonNegative(money("-1", "USD"));
  cases["JSON"] = () =>
    JSON.parse(JSON.stringify({ a: money("5.05", "USD") }), Money.reviver);

  // Converting
  const rates = { USD: 1, EUR: 0.92, JPY: 149.5, KWD: 0.307, GBP: 0.79 };
  for (let i = 0; i < 60; i++) {
    const minor = pick(-9999999, 9999999);
    const from = ["USD", "EUR", "JPY", "KWD", "GBP"][i % 5];
    const to = ["EUR", "JPY", "KWD", "USD"][i % 4];
    cases[`convert ${minor} ${from} to ${to}`] = () =>
      new lib.Converter("USD", rates).convert(Money.fromMinor(minor, from), to);
    const fees = {
      to,
      rate: pick(1, 99999) / 1000,
      feePercent: pick(0, 500) / 10000,
      side: i % 2 ? "buy" : "sell",
      spread: pick(0, 10) / 10000,
    };
    cases[`convertWithFees ${minor} ${from} ${JSON.stringify(fees)}`] = () =>
      lib.convertWithFees({ amount: Money.fromMinor(minor, from), ...fees });
  }
  cases["convert without a rate"] = () =>
    new lib.Converter("USD", rates).convert(money("1", "USD"), "ZAR");
  cases["convert with a rate of zero"] = () =>
    new lib.Converter("USD", { EUR: 0 }).convert(money("1", "USD"), "EUR");
  cases["crossRate"] = () => lib.crossRate(1.1, 0.8);
  cases["crossRate with quotes"] = () =>
    lib.crossRate(
      "EUR",
      "GBP",
      { base: "EUR", quote: "USD", rate: 1.1 },
      { base: "USD", quote: "GBP", rate: 0.79 },
    );
  cases["arbitrageWarning"] = () =>
    lib.arbitrageWarning(
      "EUR",
      "GBP",
      { base: "EUR", quote: "USD", rate: 1.1 },
      { base: "USD", quote: "GBP", rate: 0.79 },
      { base: "EUR", quote: "GBP", rate: 0.9 },
    );
  cases["MoneyBag"] = () => {
    const bag = new lib.MoneyBag();
    bag.add(money("5", "USD"));
    bag.add(money("7", "EUR"));
    bag.subtract(money("2", "USD"));
    return [
      bag.get("USD"),
      bag.get("JPY"),
      bag.getAll(),
      bag.total("USD", new lib.Converter("USD", rates)),
      bag.toJSON(),
    ];
  };

  // Defining currencies. Each name is used once, because both registries keep it.
  for (const [code, decimals] of [
    ["TKA", 0],
    ["TKB", 18],
    ["TKC", -1],
    ["TKD", 1.5],
    ["TKE", "2"],
    ["TKF", NaN],
    ["USD", 3],
  ] as const) {
    cases[`defineToken ${code} with ${JSON.stringify(decimals)} decimals`] =
      () => {
        const token = lib.defineToken({ code, symbol: "t", decimals });
        return [token.code, token.decimals, lib.isCurrencyRegistered(code)];
      };
    cases[
      `registerCurrency R${code} with ${JSON.stringify(decimals)} decimals`
    ] = () => lib.registerCurrency({ code: `R${code}`, symbol: "r", decimals });
  }
  cases["a token with lowercase letters"] = () => {
    lib.defineToken({ code: "wTKN", symbol: "w", decimals: 4 });
    return [money("1", "wTKN"), lib.getCurrency("WTKN").code];
  };
  const other = { code: "USD", symbol: "$", decimals: 4 };
  cases["the same code with other decimals"] = () =>
    money("1", "USD").add(Money.fromMinor(1, other));
  cases["convert to the same code with other decimals"] = () =>
    new lib.Converter("USD", rates).convert(money("1", "USD"), other);
  cases["MoneyBag.get the same code with other decimals"] = () => {
    const bag = new lib.MoneyBag();
    bag.add(money("1", "USD"));
    return bag.get(other);
  };

  // Errors that only the caller throws
  for (const [name, args] of [
    ["MonetraError", ["message"]],
    ["InvalidArgumentError", ["message"]],
    ["InvalidPrecisionError", ["message"]],
    ["RoundingRequiredError", ["multiply", 1.5]],
    ["OverflowError", ["message"]],
    ["CurrencyMismatchError", ["USD", "EUR"]],
    ["InsufficientFundsError", [money("1", "USD"), money("2", "USD")]],
  ] as const) {
    cases[`new ${name}`] = () => {
      const error = new lib[name](...args);
      return [error.name, error.message, error.code, error instanceof Error];
    };
  }
  return cases;
}
