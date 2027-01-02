import { describe, expect, it } from "vitest";
import {
  Account,
  DoubleEntryLedger,
  Ledger,
  Money,
  money,
  Rate,
  registerCurrency,
  sealLedger,
} from "../../src";
import { InvalidArgumentError, InvalidPrecisionError } from "../../src/errors";

const KEY = "test-key-with-at-least-32-bytes!!";
const usd = (amount: string) => money(amount, "USD");
/** USDC as it exists on BNB Chain. The registered one has 6 decimals. */
const bnbUsdc = { code: "USDC", symbol: "USDC", decimals: 18 };

function books() {
  const ledger = new DoubleEntryLedger("USD");
  ledger.createAccounts([
    { id: "cash", name: "Cash", type: "asset", currency: "USD" },
    { id: "sales", name: "Sales", type: "revenue", currency: "USD" },
  ]);
  return ledger;
}

const sale = (amount: string, metadata: object = {}) => ({
  lines: [
    { accountId: "cash", amount: usd(amount), type: "debit" as const },
    { accountId: "sales", amount: usd(amount), type: "credit" as const },
  ],
  metadata: { description: "Sale", ...metadata },
});

describe("amounts with the code of the ledger but other decimals", () => {
  it("are refused, and the ledger stays usable", async () => {
    const ledger = new Ledger("USDC");
    ledger.record(money("5", "USDC"), { type: "credit" });
    const wrong = Money.fromMajor("1", bnbUsdc);

    expect(() => ledger.record(wrong, { type: "credit" })).toThrow(InvalidPrecisionError);
    await expect(ledger.recordAsync(wrong, { type: "credit" })).rejects.toThrow(
      InvalidPrecisionError,
    );

    expect(ledger.getHistory()).toHaveLength(1);
    expect(ledger.getBalance().toDecimalString()).toBe("5.000000");
    expect(ledger.snapshot().entries).toHaveLength(1);
  });
});

describe("a currency object", () => {
  const points = { code: "RECORDS_PTS", symbol: "P", decimals: 0 };

  it("has to be registered before it can have a ledger", () => {
    expect(() => new Ledger(points)).toThrow(InvalidArgumentError);
    expect(() => new DoubleEntryLedger(points)).toThrow(/registerCurrency/);
    expect(
      () => new Account({ id: "a", name: "A", type: "asset", currency: points }),
    ).toThrow(InvalidArgumentError);

    registerCurrency({ ...points });
    const ledger = new Ledger(points);
    ledger.record(Money.fromMinor(5, points), { type: "credit" });
    expect(ledger.getBalance().minor).toBe(5n);
    expect(Ledger.fromSnapshot(ledger.snapshot()).getBalance().minor).toBe(5n);
  });

  it("has to have the registered decimals", () => {
    expect(() => new Ledger(bnbUsdc)).toThrow(InvalidPrecisionError);
    expect(() => new DoubleEntryLedger(bnbUsdc)).toThrow(/6 decimals, not 18/);
    expect(() =>
      new DoubleEntryLedger("USDC").createAccount({
        id: "a",
        name: "A",
        type: "asset",
        currency: bnbUsdc,
      }),
    ).toThrow(InvalidPrecisionError);
  });
});

describe("Ledger.query by date", () => {
  const january = { from: new Date("2024-01-01"), to: new Date("2024-02-01") };

  it("uses the date of the transaction", () => {
    const ledger = new Ledger("USD");
    const at = (day: string) =>
      ledger.record(usd("1.00"), { type: "credit", timestamp: new Date(day) });
    at("2023-12-31T23:59:59.999Z");
    const inside = [at("2024-01-01"), at("2024-01-15"), at("2024-02-01")];
    at("2024-02-01T00:00:00.001Z");

    expect(ledger.query(january)).toEqual(inside);
    const restored = Ledger.fromSnapshot(JSON.parse(JSON.stringify(ledger.snapshot())));
    expect(restored.query(january)).toHaveLength(3);
  });

  it("uses the time of recording when there is no other date", () => {
    const ledger = new Ledger("USD");
    const before = new Date();
    ledger.record(usd("1.00"), { type: "credit" });
    expect(ledger.query({ from: before, to: new Date() })).toHaveLength(1);
    expect(ledger.query(january)).toHaveLength(0);
  });
});

describe("voiding an entry with a future date", () => {
  const future = new Date("2099-01-01");

  it("never shows a negative amount in between", () => {
    const ledger = books();
    const entry = ledger.post(sale("10.00", { date: future }));
    const reversal = ledger.void(entry.id, "Cancelled");

    expect(reversal.metadata.date).toEqual(future);
    for (const asOf of [new Date(), new Date("2098-12-31"), future]) {
      expect(ledger.getBalanceSheet(asOf).assets.total.isZero()).toBe(true);
    }
    expect(ledger.verify()).toBe(true);
  });

  it("dates the reversal of a past entry today", () => {
    const ledger = books();
    const entry = ledger.post(sale("10.00", { date: new Date("2024-01-15") }));
    const start = new Date();
    const { date } = ledger.void(entry.id, "Cancelled", { createdBy: "ann" }).metadata;
    expect(date!.getTime()).toBeGreaterThanOrEqual(start.getTime());
    expect(date!.getTime()).toBeLessThanOrEqual(Date.now());
  });

  it("still refuses an explicit date before the entry", () => {
    const ledger = books();
    const entry = ledger.post(sale("10.00", { date: future }));
    expect(() => ledger.void(entry.id, "x", { date: new Date() })).toThrow(/before the entry/);
  });
});

describe("metadata", () => {
  class Customer {
    constructor(
      public name: string,
      public since = new Date("2020-01-01"),
    ) {}
  }
  const loop: Record<string, unknown> = {};
  loop.inner = { loop };

  /** Records the metadata in either kind of ledger. */
  const kinds = {
    Ledger: (metadata: object) => {
      const ledger = new Ledger("USD");
      return { ledger, run: () => ledger.record(usd("1.00"), { type: "credit", ...metadata }) };
    },
    DoubleEntryLedger: (metadata: object) => {
      const ledger = books();
      return { ledger, run: () => ledger.post(sale("1.00", metadata)) };
    },
  };

  describe.each(Object.entries(kinds))("of a %s", (_name, start) => {
    it.each([
      ["a BigInt", { order: { id: 5n } }, /"order.id".*BigInt/],
      ["a BigInt in a list", { ids: [1, 5n] }, /"ids.1"/],
      ["an object that contains itself", { loop }, /"loop.inner.loop".*contains itself/],
      ["a Map", { map: new Map() }, /"map".*Map or Set/],
      ["a Set", { set: new Set() }, /"set".*Map or Set/],
      ["a promise", { later: Promise.resolve(1) }, /"later".*Promise has no fields/],
      ["a regular expression", { pattern: /x/ }, /"pattern".*RegExp/],
    ])("refuses %s when it is recorded", (_what, metadata, message) => {
      const { ledger, run } = start(metadata);
      expect(run).toThrow(InvalidArgumentError);
      expect(run).toThrow(message);
      expect(ledger.verify()).toBe(true);
      expect(JSON.stringify(ledger.snapshot())).not.toContain("previousHash");
    });

    it("copies the fields of an object, so that later changes do not matter", () => {
      const customer = new Customer("Ann");
      const shared = { a: 1 };
      const { ledger, run } = start({ customer, rate: Rate.percent(5), one: shared, two: shared });
      const { metadata } = run();
      customer.name = "Bob";
      customer.since.setFullYear(1999);
      shared.a = 2;

      expect(metadata.customer).toEqual({ name: "Ann", since: new Date("2020-01-01") });
      expect(metadata.rate).toEqual({ percent: 5, decimal: 0.05 });
      expect(metadata.two).toEqual({ a: 1 });
      expect(Object.isFrozen(metadata.customer)).toBe(true);
      expect(ledger.verify()).toBe(true);
      expect(sealLedger(ledger, KEY)).toBeDefined();
      const stored = JSON.parse(JSON.stringify(ledger.snapshot()));
      const Kind = ledger.constructor as typeof Ledger;
      expect(Kind.fromSnapshot(stored).verify()).toBe(true);
    });

    it("keeps Money, dates, lists, null and empty objects", () => {
      const date = new Date("2024-01-01");
      const { metadata } = start({
        fee: usd("1.00"),
        due: date,
        list: [1, [2]],
        none: null,
        empty: {},
        bare: Object.create(null),
      }).run();
      expect(metadata.fee).toBeInstanceOf(Money);
      expect(metadata.due).toBeInstanceOf(Date);
      expect(metadata.list).toEqual([1, [2]]);
      expect(metadata.none).toBeNull();
      expect(metadata.empty).toEqual({});
      expect(metadata.bare).toEqual({});
    });
  });

  it("with a BigInt from an earlier version can still be loaded", () => {
    const ledger = new Ledger("USD");
    ledger.record(usd("1.00"), { type: "credit", order: "5" });
    const { entries, ...rest } = ledger.snapshot();
    // Earlier versions accepted this, and hashed it like the text "5"
    const old = { ...entries[0], metadata: { ...entries[0].metadata, order: 5n } };
    expect(Ledger.fromSnapshot({ ...rest, entries: [old] }).verify()).toBe(true);
  });
});

describe("createAccounts", () => {
  const cash = { id: "cash", name: "Cash", type: "asset", currency: "USD" } as const;

  it.each([
    ["another currency", { ...cash, id: "bank", currency: "EUR" }],
    ["an unknown type", { ...cash, id: "bank", type: "nothing" as "asset" }],
    ["an ID that is twice in the list", cash],
    ["an ID that exists", { ...cash, id: "old" }],
  ])("adds nothing when one account has %s", (_what, wrong) => {
    const ledger = new DoubleEntryLedger("USD");
    ledger.createAccount({ ...cash, id: "old" });
    expect(() => ledger.createAccounts([cash, wrong])).toThrow();
    expect(ledger.getAccounts().map((a) => a.id)).toEqual(["old"]);
    expect(ledger.createAccounts([cash])[0]).toBe(ledger.getAccount("cash"));
  });
});
