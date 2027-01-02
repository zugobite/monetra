import { describe, it, expect, vi } from "vitest";
import * as fc from "fast-check";
import {
  Converter,
  convertWithFees,
  defineToken,
  Money,
  RoundingMode,
} from "../../src";
import { USD, EUR } from "../../src/currency/iso4217";
import { computedToRational, toRational } from "../../src/money/decimal";
import { divideWithRounding } from "../../src/rounding";

const usd = (minor: bigint | number) => Money.fromMinor(minor, USD);

describe("allocation of negative amounts", () => {
  it("does not lose the remainder of a refund", () => {
    expect(usd(-100).allocate([1, 1, 1]).map((m) => m.minor)).toEqual([
      -34n,
      -33n,
      -33n,
    ]);
  });

  it("sums to the original for any amount and any ratios with a non-zero total", async () => {
    await fc.assert(
      fc.property(
        fc.bigInt({ min: -(10n ** 20n), max: 10n ** 20n }),
        fc.array(fc.integer({ min: -1000, max: 1000 }), {
          minLength: 1,
          maxLength: 12,
        }),
        fc.constantFrom(1, 10, 1000),
        (amount, integers, scale) => {
          fc.pre(integers.reduce((a, b) => a + b, 0) !== 0);
          const parts = usd(amount).allocate(integers.map((n) => n / scale));
          expect(parts.reduce((sum, p) => sum + p.minor, 0n)).toBe(amount);
        },
      ),
    );
  });

  it("splits a refund exactly like the charge it reverses", async () => {
    await fc.assert(
      fc.property(
        fc.bigInt({ min: 0n, max: 10n ** 12n }),
        fc.array(fc.integer({ min: 0, max: 100 }), { minLength: 1, maxLength: 8 }),
        (amount, ratios) => {
          fc.pre(ratios.some((r) => r > 0));
          expect(usd(-amount).allocate(ratios).map((m) => m.minor)).toEqual(
            usd(amount).allocate(ratios).map((m) => -m.minor),
          );
        },
      ),
    );
  });

  it("gives nothing to a zero ratio", () => {
    expect(usd(101).allocate([0, 1, 1])[0].minor).toBe(0n);
    expect(usd(-101).allocate([0, 1, 1])[0].minor).toBe(0n);
  });

  it.each([NaN, Infinity, -Infinity])("rejects the ratio %s", (ratio) => {
    expect(() => usd(100).allocate([ratio, 1])).toThrow(/finite numbers/);
  });
});

describe("percentages", () => {
  it("matches exact integer arithmetic for every tenth of a percent", async () => {
    await fc.assert(
      fc.property(
        fc.bigInt({ min: -(10n ** 9n), max: 10n ** 9n }),
        fc.integer({ min: 0, max: 2000 }),
        fc.constantFrom(...Object.values(RoundingMode)),
        (amount, tenths, mode) => {
          expect(usd(amount).percentage(tenths / 10, mode).minor).toBe(
            divideWithRounding(amount * BigInt(tenths), 1000n, mode),
          );
        },
      ),
      { numRuns: 2000 },
    );
  });

  it("rounds an exact half cent to even", () => {
    // 0.7% of $5.00 is 3.5 cents and 0.9% is 4.5 cents
    expect(usd(500).percentage(0.7).minor).toBe(4n);
    expect(usd(500).percentage(0.9).minor).toBe(4n);
  });

  it("accepts a percentage that JavaScript prints in exponent notation", () => {
    expect(usd(10n ** 9n).percentage(0.00001).minor).toBe(100n);
    expect(usd(10n ** 9n).percentage(1e-7).minor).toBe(1n);
  });
});

describe("Money.fromFloat with many digits", () => {
  const text = (amount: number, currency: string) =>
    Money.fromFloat(amount, currency, { suppressWarning: true }).toDecimalString();

  it.each([
    [12345678901234.56, "USD", "12345678901234.56"],
    [-12345678901234.56, "USD", "-12345678901234.56"],
    [9007199254740991, "JPY", "9007199254740991"],
    [12345678.12345678, "BTC", "12345678.12345678"],
    [1e15, "USD", "1000000000000000.00"],
  ])("keeps every digit of %d %s", (amount, currency, expected) => {
    expect(text(amount, currency)).toBe(expected);
  });

  it("still removes the residue of a calculation", () => {
    expect(text(0.1 + 0.2, "USD")).toBe("0.30");
    expect(text(1.005, "USD")).toBe("1.01");
    const up = { suppressWarning: true, rounding: RoundingMode.CEIL };
    expect(Money.fromFloat(0.1 + 0.2, "USD", up).minor).toBe(30n);
    expect(Money.fromFloat(1.1 * 1.1 * 100, "JPY", up).minor).toBe(121n);
  });

  it("agrees with toFixed for amounts of 16 digits", () => {
    for (let i = 0; i < 2000; i++) {
      const amount = 10 ** 13 + i * 123456789.01;
      expect(text(amount, "USD")).toBe(amount.toFixed(2));
    }
  });
});

describe("Money.fromFloat rounding", () => {
  const from = (amount: number, rounding?: RoundingMode) =>
    Money.fromFloat(amount, USD, { rounding, suppressWarning: true }).minor;

  it("applies the requested mode", () => {
    expect(from(1.239, RoundingMode.FLOOR)).toBe(123n);
    expect(from(1.231, RoundingMode.CEIL)).toBe(124n);
    expect(from(-1.239, RoundingMode.TRUNCATE)).toBe(-123n);
    expect(from(1.225, RoundingMode.HALF_EVEN)).toBe(122n);
  });

  it("defaults to half up, on the decimal the caller wrote", () => {
    expect(from(1.005)).toBe(101n);
    expect(from(-1.005)).toBe(-101n);
  });

  it("ignores binary residue when rounding up", () => {
    expect(from(1.1 * 3, RoundingMode.CEIL)).toBe(330n);
  });

  it("rejects a value that is not finite", () => {
    expect(() => from(NaN)).toThrow(/finite/);
    expect(() => from(Infinity)).toThrow(/finite/);
  });

  it("works where there is no process object", () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    vi.stubGlobal("process", undefined);
    try {
      expect(Money.fromFloat(1.5, USD).minor).toBe(150n);
    } finally {
      vi.unstubAllGlobals();
      warn.mockRestore();
    }
  });
});

describe("multiplier strings", () => {
  it.each(["", "0x10", "1.2.3", "1-2", "abc", "1,5", "."])(
    "rejects %j",
    (value) => {
      expect(() => usd(100).multiply(value)).toThrow(/Invalid number format/);
    },
  );

  it("accepts signs, surrounding space and a bare fraction", () => {
    expect(usd(100).multiply(" 2 ").minor).toBe(200n);
    expect(usd(100).multiply("-.5").minor).toBe(-50n);
    expect(usd(100).multiply("+1.5").minor).toBe(150n);
  });
});

describe("very small and very large exchange rates", () => {
  const SATS = { code: "XBT", decimals: 8, symbol: "x" };

  it("keeps every digit of a small rate", () => {
    // 10 billion IDR at 6.123456e-10 is 6.123456 coins
    const amount = Money.fromMajor("10000000000", "IDR");
    const converter = new Converter("IDR", { XBT: 6.123456e-10 });
    expect(converter.convert(amount, SATS).toDecimalString()).toBe("6.12345600");
    expect(
      convertWithFees({ amount, to: SATS, rate: 6.123456e-10 }).netAmount
        .toDecimalString(),
    ).toBe("6.12345600");
  });

  it("does not turn a tiny rate into zero", () => {
    const converter = new Converter("USD", { XBT: 1e-13 });
    const result = converter.convert(Money.fromMajor("1000000000000000", USD), SATS);
    expect(result.toDecimalString()).toBe("100.00000000");
  });

  it("agrees between Converter and convertWithFees", async () => {
    await fc.assert(
      fc.property(
        fc.bigInt({ min: 1n, max: 10n ** 14n }),
        fc.double({ min: 1e-9, max: 1e6, noNaN: true }),
        (minor, rate) => {
          const amount = usd(minor);
          const converted = new Converter("USD", { EUR: rate }).convert(amount, EUR);
          const result = convertWithFees({ amount, to: EUR, rate });
          expect(result.netAmount.minor).toBe(converted.minor);
          expect(result.fees.isZero()).toBe(true);
        },
      ),
    );
  });
});

describe("one code with two precisions", () => {
  const six = { code: "TKN", decimals: 6, symbol: "T" };
  const eighteen = { code: "TKN", decimals: 18, symbol: "T" };

  it("refuses to combine or compare them", () => {
    const a = Money.fromMinor(1_000_000n, six);
    const b = Money.fromMinor(1_000_000n, eighteen);
    expect(() => a.add(b)).toThrow(/6 and 18 decimals/);
    expect(() => a.lessThan(b)).toThrow(/6 and 18 decimals/);
    expect(a.equals(b)).toBe(false);
  });

  it("refuses to read an amount stored with different decimals", () => {
    const json = '{"amount":"1000","currency":"USD","precision":4}';
    expect(() => JSON.parse(json, Money.reviver)).toThrow(/has 4 decimals/);
  });

  it.each([-1, 2.5, NaN])("rejects a token with %s decimals", (decimals) => {
    expect(() => defineToken({ code: "BAD", symbol: "B", decimals })).toThrow(
      /non-negative integer/,
    );
  });
});

describe("decimal helpers", () => {
  it("reads numbers as written", () => {
    expect(toRational(0.07)).toEqual({ numerator: 7n, denominator: 100n });
    expect(toRational(1e-7)).toEqual({ numerator: 1n, denominator: 10n ** 7n });
    expect(toRational(-2.5e21).numerator).toBe(-25n * 10n ** 20n);
  });

  it("drops the residue of a computed float", () => {
    const { numerator, denominator } = computedToRational(1.1 ** 2);
    expect(numerator * 100n).toBe(121n * denominator);
  });
});
