import { describe, expect, it } from "vitest";
import * as monetra from "../../src";
import {
  Converter,
  defineToken,
  DoubleEntryLedger,
  getCurrency,
  Ledger,
  Money,
  money,
  registerCurrency,
  USD,
} from "../../src";

// TypeScript's `readonly` does not exist at runtime. These tests act as plain
// JavaScript, or as code that casts the types away.

const usd = (amount: string) => money(amount, "USD");

describe("Money", () => {
  it("cannot be changed", () => {
    const amount = usd("10.00") as any;
    expect(() => (amount.minor = 999n)).toThrow(TypeError);
    expect(() => (amount.currency = monetra.JPY)).toThrow(TypeError);
    expect(() => (amount.note = "x")).toThrow(TypeError);
    expect(() => delete amount.minor).toThrow(TypeError);
    expect(() => (amount.currency.decimals = 0)).toThrow(TypeError);
    expect(amount.format()).toBe("$10.00");
  });

  it("is frozen whichever way it was made", () => {
    const amount = usd("10.00");
    const made: Money[] = [
      Money.fromMinor(1, "USD"),
      Money.fromCents(1n, "USD"),
      Money.fromFloat(1.5, "USD", { suppressWarning: true }),
      Money.zero("USD"),
      amount.add(1),
      amount.subtract(1),
      amount.multiply(2),
      amount.divide(2),
      amount.negate(),
      amount.abs(),
      amount.percentage(10),
      ...amount.split(3),
      JSON.parse(JSON.stringify(amount), Money.reviver),
      new Converter("USD", { EUR: 0.9 }).convert(amount, "EUR"),
    ];
    for (const value of made) {
      expect(Object.isFrozen(value)).toBe(true);
      expect(Object.isFrozen(value.currency)).toBe(true);
    }
  });

  it("does not follow later edits of a custom currency object", () => {
    const points = { code: "PTS", symbol: "P", decimals: 2 };
    const amount = Money.fromMinor(100, points);
    points.decimals = 0;
    expect(amount.toDecimalString()).toBe("1.00");
  });
});

describe("currencies", () => {
  it("are frozen when built in", () => {
    const builtIn = Object.values(monetra).filter(
      (value): value is monetra.Currency =>
        typeof value === "object" && value !== null && "decimals" in value,
    );
    expect(builtIn.length).toBeGreaterThan(50);
    expect(builtIn.filter((currency) => !Object.isFrozen(currency))).toEqual(
      [],
    );
  });

  it("cannot have their ISO decimals redefined", () => {
    expect(() => registerCurrency({ ...USD, decimals: 0 })).toThrow(/ISO 4217/);
    expect(() =>
      defineToken({ code: "jpy", symbol: "¥", decimals: 2 }),
    ).toThrow(/ISO 4217/);
    expect(usd("1.00").minor).toBe(100n);
    expect(money("1", "JPY").minor).toBe(1n);
  });

  it("can still be given another symbol, or be defined as a token", () => {
    const original = getCurrency("USD");
    registerCurrency({ ...USD, symbol: "US$" });
    expect(getCurrency("USD").symbol).toBe("US$");
    registerCurrency(original);

    const token = defineToken({ code: "SECT", symbol: "S", decimals: 6 });
    expect(() => ((token as any).decimals = 0)).toThrow(TypeError);
    defineToken({ code: "SECT", symbol: "S", decimals: 18 });
    expect(getCurrency("SECT").decimals).toBe(18);
  });

  it("cannot be swapped through the map of all currencies", () => {
    monetra.getAllCurrencies().USD = { ...USD, decimals: 0 };
    expect(getCurrency("USD")).toBe(USD);
  });
});

describe("ledger entries", () => {
  const when = new Date("2026-01-02T03:04:05.000Z");
  const metadata = () => ({
    type: "credit",
    description: "text",
    when: new Date(when),
    nested: { list: [{ deep: 1 }] },
    tags: ["a"],
  });

  function books() {
    const ledger = new DoubleEntryLedger("USD");
    for (const id of ["a", "b"]) {
      ledger.createAccount({ id, name: id, type: "asset", currency: "USD" });
    }
    ledger.post({
      lines: [
        { accountId: "a", amount: usd("1.00"), type: "debit", memo: "m" },
        { accountId: "b", amount: usd("1.00"), type: "credit" },
      ],
      metadata: { ...metadata(), date: new Date(when) },
    });
    return ledger;
  }

  /** Tries to change every object that can be reached from the value. */
  function attack(value: any, seen = new Set<unknown>()): string[] {
    if (value === null || typeof value !== "object" || seen.has(value)) {
      return [];
    }
    seen.add(value);
    const changed: string[] = [];
    if (value instanceof Date) {
      const before = value.getTime();
      for (const name of Object.getOwnPropertyNames(Date.prototype)) {
        if (!name.startsWith("set")) continue;
        try {
          (value as any)[name](1);
        } catch {
          // refused
        }
      }
      if (value.getTime() !== before) changed.push("date");
      return changed;
    }
    for (const key of Object.keys(value)) {
      if (Reflect.set(value, key, "changed")) changed.push(key);
      if (Reflect.deleteProperty(value, key)) changed.push(`delete ${key}`);
    }
    if (Reflect.set(value, "added", 1)) changed.push("added");
    return changed.concat(
      Object.values(value).flatMap((item) => attack(item, seen)),
    );
  }

  it("cannot be changed at any depth, new or restored", () => {
    const simple = new Ledger("USD");
    simple.record(usd("1.00"), metadata());
    const double = books();
    for (const ledger of [
      simple,
      Ledger.fromSnapshot(JSON.parse(JSON.stringify(simple.snapshot()))),
    ]) {
      expect(attack(ledger.getHistory())).toEqual([]);
      expect(attack(ledger.query({})[0])).toEqual([]);
      expect(ledger.verify()).toBe(true);
    }
    for (const ledger of [
      double,
      DoubleEntryLedger.fromSnapshot(
        JSON.parse(JSON.stringify(double.snapshot())),
      ),
    ]) {
      expect(attack(ledger.getJournalEntries())).toEqual([]);
      expect(attack(ledger.query()[0])).toEqual([]);
      expect(ledger.verify()).toBe(true);
    }
  });

  it("do not follow later edits of what the caller passed in", () => {
    const input = metadata();
    const lines = [
      { accountId: "a", amount: usd("1.00"), type: "debit" as const },
      { accountId: "b", amount: usd("1.00"), type: "credit" as const },
    ];
    const simple = new Ledger("USD");
    simple.record(usd("1.00"), input);
    const double = books();
    double.post({ lines, metadata: input });

    input.when.setTime(0);
    input.nested.list[0].deep = 2;
    input.tags.push("b");
    (lines[0] as any).amount = usd("9.00");
    lines.pop();

    expect(simple.verify()).toBe(true);
    expect(double.verify()).toBe(true);
    const [entry] = simple.getHistory();
    expect((entry.metadata.when as Date).getTime()).toBe(when.getTime());
    expect(entry.metadata.tags).toEqual(["a"]);
    expect(double.getJournalEntries()[1].lines).toHaveLength(2);
  });

  it("keep dates that work as dates", () => {
    const entry = new Ledger("USD").record(usd("1.00"), metadata());
    const date = entry.metadata.when as Date;
    expect(date).toBeInstanceOf(Date);
    expect(() => date.setTime(0)).toThrow(TypeError);
    expect(() => entry.createdAt.setFullYear(1999)).toThrow(TypeError);
    expect(date).toEqual(when);
    expect(date.toISOString()).toBe(when.toISOString());
    expect(structuredClone(date).getTime()).toBe(when.getTime());
    expect(new Date(date).getTime()).toBe(when.getTime());
  });

  it("refuse metadata that the hash could not cover", () => {
    const ledger = new Ledger("USD");
    for (const value of [new Map([["a", 1]]), new Set([1])]) {
      expect(() =>
        ledger.record(usd("1.00"), { type: "x", deep: { value } }),
      ).toThrow(/Map or Set/);
    }
    expect(ledger.getHistory()).toHaveLength(0);
  });

  it("are not reachable through the lists a ledger returns", () => {
    const simple = new Ledger("USD");
    simple.record(usd("1.00"), metadata());
    simple.query({}).pop();
    simple.snapshot().entries.pop();
    expect(() => (simple.getHistory() as any).pop()).toThrow(TypeError);
    expect(simple.getHistory()).toHaveLength(1);

    const double = books();
    double.query().pop();
    double.snapshot().journalEntries.pop();
    double.getAccounts().pop();
    expect(() => (double.getJournalEntries() as any).pop()).toThrow(TypeError);
    expect(double.getJournalEntries()).toHaveLength(1);
    expect(double.getAccounts()).toHaveLength(2);
  });
});
