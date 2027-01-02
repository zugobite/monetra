import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import {
  Account,
  defineToken,
  DoubleEntryLedger,
  irr,
  Ledger,
  MonetraError,
  MonetraErrorCode,
  money,
  openSealedLedger,
  sealLedger,
} from "../../src";

const usd = (amount: string) => money(amount, "USD");
const KEY = "test-key-with-at-least-32-bytes!!";

function books(options = {}) {
  const ledger = new DoubleEntryLedger("USD", options);
  ledger.createAccounts([
    { id: "cash", name: "Cash", type: "asset", currency: "USD" },
    { id: "sales", name: "Sales", type: "revenue", currency: "USD" },
  ]);
  return ledger;
}

const entry = (debit: string, credit: string, account = "cash") => ({
  lines: [
    { accountId: account, amount: usd(debit), type: "debit" as const },
    { accountId: "sales", amount: usd(credit), type: "credit" as const },
  ],
  metadata: { description: "Sale", date: new Date("2024-01-15") },
});

describe("ledger errors", () => {
  it.each<[string, string, () => unknown]>([
    ["UnbalancedEntryError", "UNBALANCED_ENTRY", () => books().post(entry("1", "2"))],
    ["AccountNotFoundError", "ACCOUNT_NOT_FOUND", () => books().post(entry("1", "1", "none"))],
    [
      "DuplicateAccountError",
      "DUPLICATE_ACCOUNT",
      () => books().createAccount({ id: "cash", name: "Cash", type: "asset", currency: "USD" }),
    ],
    [
      "ClosedPeriodError",
      "CLOSED_PERIOD",
      () => {
        const ledger = books();
        ledger.createAccount({ id: "re", name: "Retained", type: "equity", currency: "USD" });
        ledger.closePeriod({ through: new Date("2024-12-31"), retainedEarningsAccount: "re" });
        ledger.post(entry("1", "1"));
      },
    ],
    [
      "PostingControlError",
      "POSTING_CONTROL",
      () => books({ controls: { requireCreatedBy: true } }).post(entry("1", "1")),
    ],
    [
      "LedgerSealError",
      "LEDGER_SEAL",
      () => {
        const sealed = sealLedger(new Ledger("USD"), KEY);
        openSealedLedger({ ...sealed, signature: "0".repeat(64) }, KEY);
      },
    ],
    [
      "MonetraError",
      "LEDGER_INTEGRITY",
      () => {
        const ledger = new Ledger("USD");
        ledger.record(usd("1.00"), { type: "credit" });
        Ledger.fromSnapshot({ ...ledger.snapshot(), balance: usd("2.00") });
      },
    ],
    [
      "MonetraError",
      "CURRENCY_MISMATCH",
      () =>
        new Account({ id: "a", name: "A", type: "asset", currency: "USD" }).debit(
          money("1.00", "EUR"),
        ),
    ],
  ])("%s has the code %s", (name, code, run) => {
    let error: unknown;
    try {
      run();
    } catch (caught) {
      error = caught;
    }
    expect(error).toBeInstanceOf(MonetraError);
    expect((error as MonetraError).name).toBe(name);
    expect((error as MonetraError).code).toBe(MonetraErrorCode[code as "LEDGER_SEAL"]);
  });

  it("covers cash flows without a rate of return", () => {
    expect(() => irr([usd("1.00"), usd("2.00")])).toThrow(MonetraError);
  });
});

describe("a ledger for a token defined with lowercase letters", () => {
  it("accepts amounts in either spelling", () => {
    defineToken({ code: "lTst", symbol: "l", decimals: 2 });
    const ledger = new Ledger("lTst");
    ledger.record(money("1.00", "lTst"), { type: "credit" });
    ledger.record(money("1.00", "LTST"), { type: "credit" });
    expect(ledger.getBalance().toDecimalString()).toBe("2.00");
    expect(Ledger.fromSnapshot(ledger.snapshot()).getBalance().minor).toBe(200n);

    const double = new DoubleEntryLedger("lTst");
    double.createAccount({ id: "a", name: "A", type: "asset", currency: "LTST" });
    expect(double.getAccount("a")).toBeDefined();
  });
});

describe("date ranges in the documentation", () => {
  const sources = ["core/double-entry-ledger", "audit/double-entry", "audit/ledger"].map(
    (name) => readFileSync(`docs/${name}.md`, "utf8"),
  );

  it("include the whole last day", () => {
    for (const text of sources) {
      const ends = [...text.matchAll(/^\s+(?:to|toDate): new Date\("([^"]+)"\)/gm)];
      expect(ends.length).toBeGreaterThan(0);
      for (const [, end] of ends) expect(end).toMatch(/T23:59:59\.999/);
    }
    const ledger = books();
    ledger.post({
      ...entry("10.00", "10.00"),
      metadata: { description: "Sale", date: new Date("2026-01-31T09:00:00Z") },
    });
    const range = /fromDate: new Date\("(.+?)"\),\s+toDate: new Date\("(.+?)"\)/.exec(sources[0])!;
    const january = { fromDate: new Date(range[1]), toDate: new Date(range[2]) };
    expect(ledger.query(january)).toHaveLength(1);
  });

  it("describe that one matching tag is enough", () => {
    const ledger = new Ledger("USD");
    ledger.record(usd("1.00"), { type: "credit", tags: ["payroll"] });
    expect(ledger.query({ tags: ["payroll", "bonus"] })).toHaveLength(1);
    expect(sources[2]).toContain("at least one of the specified tags");
  });
});
