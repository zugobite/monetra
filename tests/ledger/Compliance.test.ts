import { describe, expect, it } from "vitest";
import {
  ClosedPeriodError,
  CurrencyMismatchError,
  DoubleEntryLedger,
  InvalidArgumentError,
  JournalMetadata,
  money,
  PostingControlError,
} from "../../src";

const usd = (amount: string) => money(amount, "USD");
const day = (text: string) => new Date(`${text}T12:00:00.000Z`);
const endOf = (text: string) => new Date(`${text}T23:59:59.999Z`);
const reload = (ledger: DoubleEntryLedger, options = {}) =>
  DoubleEntryLedger.fromSnapshot(
    JSON.parse(JSON.stringify(ledger.snapshot())),
    options,
  );

const ACCOUNTS = [
  ["cash", "asset"],
  ["receivable", "asset"],
  ["equipment", "asset"],
  ["depreciation-to-date", "contra-asset"],
  ["loan", "liability"],
  ["capital", "equity"],
  ["draws", "contra-equity"],
  ["retained", "equity"],
  ["sales", "revenue"],
  ["returns", "contra-revenue"],
  ["wages", "expense"],
  ["depreciation", "expense"],
  ["rebates", "contra-expense"],
] as const;

function empty(options = {}) {
  const ledger = new DoubleEntryLedger("USD", options);
  for (const [id, type] of ACCOUNTS) {
    ledger.createAccount({ id, name: id, type, currency: "USD" });
  }
  return ledger;
}

function post(
  ledger: DoubleEntryLedger,
  date: string,
  debit: string,
  credit: string,
  amount: string,
  metadata: Partial<JournalMetadata> = {},
) {
  return ledger.post({
    lines: [
      { accountId: debit, amount: usd(amount), type: "debit" },
      { accountId: credit, amount: usd(amount), type: "credit" },
    ],
    metadata: {
      description: `${debit}/${credit}`,
      date: day(date),
      ...metadata,
    },
  });
}

/** One year of a small business. The expected figures are added up by hand. */
function year2024(options = {}) {
  const ledger = empty(options);
  post(ledger, "2024-01-02", "cash", "capital", "10000.00");
  post(ledger, "2024-01-10", "cash", "loan", "5000.00");
  post(ledger, "2024-02-01", "equipment", "cash", "6000.00");
  post(ledger, "2024-03-05", "receivable", "sales", "8000.00");
  post(ledger, "2024-04-05", "cash", "receivable", "7000.00");
  post(ledger, "2024-05-01", "returns", "receivable", "500.00");
  post(ledger, "2024-06-30", "wages", "cash", "3000.00");
  post(ledger, "2024-07-01", "cash", "rebates", "100.00");
  post(ledger, "2024-10-01", "loan", "cash", "1000.00");
  post(ledger, "2024-11-01", "draws", "cash", "400.00");
  post(ledger, "2024-12-31", "depreciation", "depreciation-to-date", "1200.00");
  return ledger;
}

const YEAR = {
  from: new Date("2024-01-01T00:00:00Z"),
  to: endOf("2024-12-31"),
};
const ACTIVITIES = {
  receivable: "operating",
  equipment: "investing",
  "depreciation-to-date": "investing",
  loan: "financing",
} as const;
const amounts = (section: { lines: any[]; total: any }) => ({
  ...Object.fromEntries(
    section.lines.map((l) => [l.accountId, l.amount.toDecimalString()]),
  ),
  total: section.total.toDecimalString(),
});

describe("financial statements", () => {
  it("reports income with contra accounts as reductions", () => {
    const report = year2024().getIncomeStatement(YEAR);
    expect(amounts(report.revenue)).toEqual({
      sales: "8000.00",
      returns: "-500.00",
      total: "7500.00",
    });
    expect(amounts(report.expenses)).toEqual({
      wages: "3000.00",
      depreciation: "1200.00",
      rebates: "-100.00",
      total: "4100.00",
    });
    expect(report.netIncome.toDecimalString()).toBe("3400.00");
    expect(report.currency).toBe("USD");
  });

  it("only counts the period, with both ends included", () => {
    const ledger = year2024();
    const sale = day("2024-03-05");
    const revenue = (from: Date, to: Date) =>
      ledger.getIncomeStatement({ from, to }).revenue.total.toDecimalString();
    expect(revenue(sale, sale)).toBe("8000.00");
    expect(revenue(new Date(+sale + 1), endOf("2024-04-30"))).toBe("0.00");
    expect(revenue(YEAR.from, new Date(+sale - 1))).toBe("0.00");
  });

  it("reports the balance sheet, with unclosed income in equity", () => {
    const report = year2024().getBalanceSheet(YEAR.to);
    expect(amounts(report.assets)).toEqual({
      cash: "11700.00",
      receivable: "500.00",
      equipment: "6000.00",
      "depreciation-to-date": "-1200.00",
      total: "17000.00",
    });
    expect(amounts(report.liabilities)).toEqual({
      loan: "4000.00",
      total: "4000.00",
    });
    expect(amounts(report.equity)).toEqual({
      capital: "10000.00",
      draws: "-400.00",
      total: "9600.00",
    });
    expect(report.currentEarnings.format()).toBe("$3,400.00");
    expect(report.totalEquity.format()).toBe("$13,000.00");
    expect(report.totalLiabilitiesAndEquity.format()).toBe("$17,000.00");
    expect(report.isBalanced).toBe(true);
    expect(year2024().getBalanceSheet().isBalanced).toBe(true);
  });

  it("reports cash flows that explain the change in cash", () => {
    const ledger = year2024();
    const report = ledger.getCashFlowStatement({
      ...YEAR,
      cashAccounts: ["cash"],
      activities: ACTIVITIES,
    });
    expect(amounts(report.operating)).toEqual({
      receivable: "7000.00",
      wages: "-3000.00",
      rebates: "100.00",
      total: "4100.00",
    });
    expect(amounts(report.investing)).toEqual({
      equipment: "-6000.00",
      total: "-6000.00",
    });
    expect(amounts(report.financing)).toEqual({
      capital: "10000.00",
      loan: "4000.00",
      draws: "-400.00",
      total: "13600.00",
    });
    expect(report.netChange.format()).toBe("$11,700.00");
    expect(report.openingCash.isZero()).toBe(true);
    expect(report.closingCash.format()).toBe("$11,700.00");

    const later = ledger.getCashFlowStatement({
      from: day("2024-06-01"),
      to: YEAR.to,
      cashAccounts: ["cash"],
      activities: ACTIVITIES,
    });
    expect(later.openingCash.format()).toBe("$16,000.00");
    expect(later.netChange.format()).toBe("-$4,300.00");
    expect(later.closingCash.format()).toBe("$11,700.00");
  });

  const cashFlows = (ledger: DoubleEntryLedger, activities = {}) =>
    ledger.getCashFlowStatement({
      ...YEAR,
      cashAccounts: ["cash"],
      activities: { ...ACTIVITIES, ...activities },
    });

  it("reconciles net income to the operating cash flow", () => {
    const { reconciliation, operating, nonCashTransactions } =
      cashFlows(year2024());
    expect(reconciliation.netIncome.format()).toBe("$3,400.00");
    expect(amounts(reconciliation.adjustments)).toEqual({
      depreciation: "1200.00",
      total: "1200.00",
    });
    expect(amounts(reconciliation.workingCapital)).toEqual({
      receivable: "-500.00",
      total: "-500.00",
    });
    expect(reconciliation.total.format()).toBe("$4,100.00");
    expect(reconciliation.total.equals(operating.total)).toBe(true);
    // Depreciation is not a transaction with anybody
    expect(nonCashTransactions).toEqual([]);
  });

  it("reports the same cash flows after the year is closed", () => {
    const ledger = year2024();
    const before = cashFlows(ledger);
    ledger.closePeriod({
      through: YEAR.to,
      retainedEarningsAccount: "retained",
    });
    expect(cashFlows(ledger)).toEqual(before);
  });

  it("takes a gain on equipment out of the operating cash flow", () => {
    const ledger = empty();
    ledger.createAccount({
      id: "gain",
      name: "Gain on sale",
      type: "revenue",
      currency: "USD",
    });
    // Cost 140, depreciated by 30, sold for 120
    ledger.post({
      lines: [
        { accountId: "cash", amount: usd("120.00"), type: "debit" },
        {
          accountId: "depreciation-to-date",
          amount: usd("30.00"),
          type: "debit",
        },
        { accountId: "equipment", amount: usd("140.00"), type: "credit" },
        { accountId: "gain", amount: usd("10.00"), type: "credit" },
      ],
      metadata: { description: "Sell equipment", date: day("2024-05-01") },
    });
    const report = cashFlows(ledger, { gain: "investing" });
    expect(report.investing.total.format()).toBe("$120.00");
    expect(report.operating.total.isZero()).toBe(true);
    expect(report.reconciliation.netIncome.format()).toBe("$10.00");
    expect(amounts(report.reconciliation.adjustments)).toEqual({
      gain: "-10.00",
      total: "-10.00",
    });
    expect(report.reconciliation.total.isZero()).toBe(true);
    expect(report.nonCashTransactions).toEqual([]);
  });

  it("lists investing and financing without cash", () => {
    const ledger = empty();
    ledger.createAccount({
      id: "payable",
      name: "Payable",
      type: "liability",
      currency: "USD",
    });
    const on = "2024-05-01";
    const financed = post(ledger, on, "equipment", "loan", "80.00");
    const onCredit = post(ledger, on, "equipment", "payable", "20.00");
    const converted = post(ledger, on, "loan", "capital", "50.00");
    // None of these belong in the list: shares as wages, a credit sale, an
    // unpaid bill, cash, and an entry that was voided in the same year
    post(ledger, on, "wages", "capital", "5.00");
    post(ledger, on, "receivable", "sales", "7.00");
    post(ledger, on, "wages", "payable", "3.00");
    post(ledger, on, "equipment", "cash", "1.00");
    const mistake = post(ledger, on, "equipment", "loan", "9.00");
    ledger.void(mistake.id, "x", { date: day("2024-06-01") });
    // Voiding the reversal puts this one back
    const restored = post(ledger, on, "equipment", "loan", "4.00");
    const reversal = ledger.void(restored.id, "x", {
      date: day("2024-06-01"),
    });
    ledger.void(reversal.id, "x", { date: day("2024-06-02") });
    // Voided after the year, so it still belongs to the year
    const later = post(ledger, on, "equipment", "loan", "6.00");
    ledger.void(later.id, "x", { date: day("2025-02-01") });

    const report = cashFlows(ledger, { payable: "operating" });
    expect(report.nonCashTransactions.map(({ id }) => id)).toEqual(
      [financed, onCredit, converted, restored, later].map(({ id }) => id),
    );
    // The equipment on credit is not a change in working capital
    expect(amounts(report.reconciliation.workingCapital)).toEqual({
      receivable: "-7.00",
      payable: "3.00",
      total: "-4.00",
    });
    expect(amounts(report.reconciliation.adjustments)).toEqual({
      wages: "5.00",
      total: "5.00",
    });
    expect(report.reconciliation.total.isZero()).toBe(true);
    expect(report.investing.total.format()).toBe("-$1.00");
    expect(report.financing.total.isZero()).toBe(true);
  });

  it("lists the reversal of an entry from an earlier period", () => {
    const ledger = empty();
    const bought = post(ledger, "2024-05-01", "equipment", "loan", "80.00");
    const reversal = ledger.void(bought.id, "x", { date: day("2024-07-01") });
    const listed = (from: Date, to: Date) =>
      ledger
        .getCashFlowStatement({
          from,
          to,
          cashAccounts: ["cash"],
          activities: ACTIVITIES,
        })
        .nonCashTransactions.map(({ id }) => id);
    const [first, last] = [day("2024-05-01"), day("2024-07-01")];
    expect(listed(first, last)).toEqual([]);
    expect(listed(new Date(+first + 1), last)).toEqual([reversal.id]);
    expect(listed(first, new Date(+last - 1))).toEqual([bought.id]);
  });

  it("leaves out accounts whose cash flows cancel out", () => {
    const ledger = empty();
    post(ledger, "2024-05-01", "cash", "loan", "80.00");
    post(ledger, "2024-06-01", "loan", "cash", "80.00");
    expect(cashFlows(ledger).financing.lines).toEqual([]);
  });

  it("splits the balance sheet into current and non-current", () => {
    const ledger = year2024();
    const terms = {
      cash: "current",
      receivable: "current",
      equipment: "non-current",
      "depreciation-to-date": "non-current",
      loan: { currentPortion: usd("1500.00") },
    } as const;
    const report = ledger.getClassifiedBalanceSheet({ asOf: YEAR.to, terms });
    expect(amounts(report.currentAssets)).toEqual({
      cash: "11700.00",
      receivable: "500.00",
      total: "12200.00",
    });
    expect(amounts(report.nonCurrentAssets)).toEqual({
      equipment: "6000.00",
      "depreciation-to-date": "-1200.00",
      total: "4800.00",
    });
    expect(amounts(report.currentLiabilities)).toEqual({
      loan: "1500.00",
      total: "1500.00",
    });
    expect(amounts(report.nonCurrentLiabilities)).toEqual({
      loan: "2500.00",
      total: "2500.00",
    });
    expect(report.workingCapital.format()).toBe("$10,700.00");
    expect(report).toMatchObject(ledger.getBalanceSheet(YEAR.to));
    expect(ledger.getClassifiedBalanceSheet({ terms }).isBalanced).toBe(true);

    const loan = (currentPortion: unknown) =>
      ledger.getClassifiedBalanceSheet({
        asOf: YEAR.to,
        terms: { ...terms, loan: { currentPortion } as any },
      });
    expect(loan(usd("4000.00")).nonCurrentLiabilities.lines).toEqual([]);
    expect(loan(usd("0.00")).currentLiabilities.lines).toEqual([]);
    for (const wrong of [usd("4000.01"), usd("-0.01")]) {
      expect(() => loan(wrong)).toThrow(/between zero and its balance/);
    }
    expect(() => loan(money("1.00", "EUR"))).toThrow(CurrencyMismatchError);
    expect(() => loan(1500)).toThrow(/Set the term/);
  });

  it("refuses to guess whether a balance is current", () => {
    const ledger = year2024();
    const classify = (terms: any) => () =>
      ledger.getClassifiedBalanceSheet({ asOf: YEAR.to, terms });
    expect(classify({})).toThrow(/Set the term of account "cash"/);
    expect(classify({ cash: "soon" })).toThrow(/Set the term/);
    expect(classify({ nope: "current" })).toThrow(/"nope" does not name/);
    expect(classify({ capital: "current" })).toThrow(/"capital" does not name/);
    expect(classify({ sales: "current" })).toThrow(/"sales" does not name/);
  });

  it("refuses to guess the activity of a cash flow", () => {
    const ledger = year2024();
    const report = (options = {}) =>
      ledger.getCashFlowStatement({
        ...YEAR,
        cashAccounts: ["cash"],
        activities: ACTIVITIES,
        ...options,
      });
    expect(() => report({ activities: {} })).toThrow(
      /Set the activity of account/,
    );
    expect(() => report({ cashAccounts: [] })).toThrow(/at least one/);
    expect(() => report({ cashAccounts: ["loan"] })).toThrow(
      /must be an asset/,
    );
    expect(() => report({ cashAccounts: ["nope"] })).toThrow(
      /must be an asset/,
    );
    expect(() => report({ activities: { nope: "operating" } })).toThrow(/nope/);
    expect(() => report({ activities: { loan: "other" } })).toThrow(/other/);

    expect(() => report({ to: new Date("x") })).toThrow(/to must be/);

    // Lines without an amount do not need an activity
    ledger.post({
      lines: [
        { accountId: "cash", amount: usd("2.00"), type: "debit" },
        { accountId: "sales", amount: usd("2.00"), type: "credit" },
        { accountId: "loan", amount: usd("0.00"), type: "debit" },
      ],
      metadata: { description: "Zero line", date: day("2024-12-01") },
    });
    // Both sides are fine within one activity: a payout minus its fee
    ledger.post({
      lines: [
        { accountId: "cash", amount: usd("97.00"), type: "debit" },
        { accountId: "wages", amount: usd("3.00"), type: "debit" },
        { accountId: "sales", amount: usd("100.00"), type: "credit" },
      ],
      metadata: { description: "Payout", date: day("2024-12-01") },
    });
    expect(report().operating.total.format()).toBe("$4,199.00");

    // $100 of equipment, for $20 in cash and an $80 loan
    ledger.post({
      lines: [
        { accountId: "equipment", amount: usd("100.00"), type: "debit" },
        { accountId: "cash", amount: usd("20.00"), type: "credit" },
        { accountId: "loan", amount: usd("80.00"), type: "credit" },
      ],
      metadata: { description: "Mixed", date: day("2024-12-01") },
    });
    expect(() => report()).toThrow(/Entry 14 mixes investing and financing/);
  });

  it("splits one payment over activities when the sides are clear", () => {
    const ledger = empty();
    ledger.post({
      lines: [
        { accountId: "loan", amount: usd("90.00"), type: "debit" },
        { accountId: "wages", amount: usd("10.00"), type: "debit" },
        { accountId: "cash", amount: usd("100.00"), type: "credit" },
      ],
      metadata: { description: "Loan and interest", date: day("2024-02-01") },
    });
    const report = ledger.getCashFlowStatement({
      ...YEAR,
      cashAccounts: ["cash"],
      activities: ACTIVITIES,
    });
    expect(report.financing.total.format()).toBe("-$90.00");
    expect(report.operating.total.format()).toBe("-$10.00");
    expect(report.closingCash.format()).toBe("-$100.00");
  });

  it("reports changes in equity, before and after closing", () => {
    const ledger = year2024();
    const open = ledger.getEquityStatement(YEAR);
    ledger.closePeriod({
      through: YEAR.to,
      retainedEarningsAccount: "retained",
    });
    const closed = ledger.getEquityStatement(YEAR);
    for (const report of [open, closed]) {
      expect(report.opening.isZero()).toBe(true);
      expect(report.netIncome.format()).toBe("$3,400.00");
      expect(report.changes.format()).toBe("$9,600.00");
      expect(report.closing.format()).toBe("$13,000.00");
    }
    expect(open.lines.map((l) => l.accountId)).toEqual(["capital", "draws"]);
    const retained = closed.lines.find((l) => l.accountId === "retained")!;
    expect(retained.transferredEarnings.format()).toBe("$3,400.00");
    expect(retained.changes.isZero()).toBe(true);
    expect(retained.closing.format()).toBe("$3,400.00");

    post(ledger, "2025-02-01", "cash", "sales", "50.00");
    const next = ledger.getEquityStatement({
      from: new Date("2025-01-01T00:00:00Z"),
      to: endOf("2025-12-31"),
    });
    expect(next.opening.format()).toBe("$13,000.00");
    expect(next.closing.format()).toBe("$13,050.00");
  });

  it("reports each equity account from opening to closing", () => {
    const ledger = year2024();
    ledger.void(ledger.getJournalEntries()[9].id, "x", {
      date: day("2025-01-10"),
    });
    ledger.closePeriod({
      through: YEAR.to,
      retainedEarningsAccount: "retained",
    });
    post(ledger, "2025-02-01", "cash", "capital", "25.00");
    const rows = (from: Date, to: Date) =>
      ledger
        .getEquityStatement({ from, to })
        .lines.map((line) => [
          line.accountId,
          ...[
            line.opening,
            line.changes,
            line.transferredEarnings,
            line.closing,
          ].map((amount) => amount.toDecimalString()),
        ]);
    expect(rows(YEAR.from, YEAR.to)).toEqual([
      ["capital", "0.00", "10000.00", "0.00", "10000.00"],
      ["draws", "0.00", "-400.00", "0.00", "-400.00"],
      ["retained", "0.00", "0.00", "3400.00", "3400.00"],
    ]);
    expect(rows(new Date(+YEAR.to + 1), endOf("2025-12-31"))).toEqual([
      ["capital", "10000.00", "25.00", "0.00", "10025.00"],
      ["draws", "-400.00", "400.00", "0.00", "0.00"],
      ["retained", "3400.00", "0.00", "0.00", "3400.00"],
    ]);
  });

  it("refuses periods that are not valid", () => {
    const ledger = year2024();
    const to = "2024-12-31" as unknown as Date;
    expect(() => ledger.getIncomeStatement({ from: YEAR.from, to })).toThrow(
      /to must be/,
    );
    expect(() =>
      ledger.getEquityStatement({ from: YEAR.to, to: YEAR.from }),
    ).toThrow(/after/);
    expect(() => ledger.getBalanceSheet(new Date("x"))).toThrow(/asOf/);
    expect(() => ledger.getTrialBalance(to)).toThrow(/asOf/);
  });
});

describe("closing a period", () => {
  it("resets revenue and expenses, and keeps the reports", () => {
    const ledger = year2024();
    const before = ledger.getIncomeStatement(YEAR);
    const entry = ledger.closePeriod({
      through: YEAR.to,
      retainedEarningsAccount: "retained",
      createdBy: "ann",
    });
    expect(entry.metadata.createdBy).toBe("ann");
    expect(entry.closesThrough).toEqual(YEAR.to);
    for (const [id, type] of ACCOUNTS) {
      if (/revenue|expense/.test(type)) {
        expect(ledger.getAccount(id)!.getBalance().isZero()).toBe(true);
      }
    }
    expect(ledger.getAccount("retained")!.getBalance().format()).toBe(
      "$3,400.00",
    );
    expect(ledger.getIncomeStatement(YEAR)).toEqual(before);
    const sheet = ledger.getBalanceSheet(YEAR.to);
    expect(sheet.currentEarnings.isZero()).toBe(true);
    expect(sheet.totalEquity.format()).toBe("$13,000.00");
    expect(sheet.isBalanced).toBe(true);
    expect(ledger.verify()).toBe(true);
  });

  it("moves a loss to the debit side", () => {
    const ledger = empty();
    post(ledger, "2024-02-01", "wages", "cash", "70.00");
    ledger.closePeriod({
      through: YEAR.to,
      retainedEarningsAccount: "retained",
    });
    expect(ledger.getAccount("retained")!.getBalance().format()).toBe(
      "-$70.00",
    );
    expect(ledger.getAccount("wages")!.getBalance().isZero()).toBe(true);
  });

  it("includes an entry dated on the last moment of the period", () => {
    const ledger = empty();
    post(ledger, "2024-12-31", "cash", "sales", "7.00", { date: YEAR.to });
    ledger.closePeriod({
      through: YEAR.to,
      retainedEarningsAccount: "retained",
    });
    expect(ledger.getAccount("sales")!.getBalance().isZero()).toBe(true);
    expect(ledger.getAccount("retained")!.getBalance().format()).toBe("$7.00");
  });

  it("writes no lines for balances that are already zero", () => {
    const ledger = empty();
    post(ledger, "2024-02-01", "wages", "sales", "7.00");
    const { lines, metadata } = ledger.closePeriod({
      through: YEAR.to,
      retainedEarningsAccount: "retained",
    });
    expect(lines.map(({ accountId, type }) => [accountId, type])).toEqual([
      ["sales", "debit"],
      ["wages", "credit"],
    ]);
    expect(metadata.tags).toEqual(["closing"]);
    expect(Object.keys(metadata)).not.toContain("createdBy");
  });

  it("only closes what is dated in the period", () => {
    const ledger = year2024();
    post(ledger, "2025-01-15", "cash", "sales", "99.00");
    ledger.closePeriod({
      through: YEAR.to,
      retainedEarningsAccount: "retained",
    });
    expect(ledger.getAccount("sales")!.getBalance().format()).toBe("$99.00");
  });

  it("locks the period for new and backdated entries, also after a restore", () => {
    const original = year2024();
    original.closePeriod({ through: YEAR.to });
    for (const ledger of [original, reload(original)]) {
      expect(ledger.getClosedThrough()).toEqual(YEAR.to);
      const count = ledger.getJournalEntries().length;
      for (const date of [day("2024-06-01"), YEAR.to]) {
        expect(() =>
          post(ledger, "2024-06-01", "cash", "sales", "1.00", { date }),
        ).toThrow(ClosedPeriodError);
      }
      expect(ledger.getJournalEntries()).toHaveLength(count);
      expect(ledger.verify()).toBe(true);
    }
    post(original, "2025-01-01", "cash", "sales", "1.00");
    expect(original.verify()).toBe(true);
  });

  it("cannot be passed with a date that is not a Date", () => {
    const ledger = year2024();
    ledger.closePeriod({ through: YEAR.to });
    for (const date of ["2024-06-01", 0, new Date("x"), {}]) {
      expect(() =>
        post(ledger, "2024-06-01", "cash", "sales", "1.00", {
          date: date as Date,
        }),
      ).toThrow(InvalidArgumentError);
    }
    // or by one that changes while it is read
    for (const dates of [
      ["2025-03-01", "2024-06-01"],
      ["2024-06-01", "2025-03-01"],
    ]) {
      let reads = 0;
      const metadata = {
        description: "x",
        get date() {
          return day(dates[reads++ % 2]);
        },
      };
      try {
        ledger.post({
          lines: [
            { accountId: "cash", amount: usd("1.00"), type: "debit" },
            { accountId: "sales", amount: usd("1.00"), type: "credit" },
          ],
          metadata,
        });
      } catch (error) {
        expect(error).toBeInstanceOf(ClosedPeriodError);
      }
      const last = ledger.getJournalEntries().at(-1)!;
      expect(last.closesThrough || last.metadata.date! > YEAR.to).toBeTruthy();
      expect(ledger.verify()).toBe(true);
    }
  });

  it("corrects an entry of a closed period in an open one", () => {
    const ledger = year2024();
    const sale = ledger.getJournalEntries()[3];
    ledger.closePeriod({ through: YEAR.to });
    expect(() =>
      ledger.void(sale.id, "x", { date: day("2024-12-01") }),
    ).toThrow(ClosedPeriodError);
    const reversal = ledger.void(sale.id, "x", {
      date: day("2025-01-05"),
      createdBy: "ann",
      approvedBy: "bob",
    });
    expect(reversal.metadata).toMatchObject({
      date: day("2025-01-05"),
      createdBy: "ann",
      approvedBy: "bob",
    });
    expect(ledger.getIncomeStatement(YEAR).netIncome.format()).toBe(
      "$3,400.00",
    );
    expect(ledger.verify()).toBe(true);
  });

  it("does not date a reversal before the entry", () => {
    const ledger = year2024();
    const sale = ledger.getJournalEntries()[3];
    expect(() =>
      ledger.void(sale.id, "x", { date: day("2024-03-04") }),
    ).toThrow(/before the entry/);
    ledger.closePeriod({ through: day("2024-01-01") });
    expect(() => ledger.void("nope", "x")).toThrow(/not found/);
    const reversal = ledger.void(sale.id, "x", { date: sale.metadata.date });
    expect(reversal.metadata.date).toEqual(sale.metadata.date);
    expect(() =>
      ledger.void(sale.id, "x", { date: "2025-01-01" as unknown as Date }),
    ).toThrow(/valid Date/);
  });

  it("closes the year after its last month was locked", () => {
    const ledger = year2024();
    ledger.closePeriod({ through: endOf("2024-11-30") });
    ledger.closePeriod({ through: YEAR.to });
    ledger.closePeriod({
      through: YEAR.to,
      retainedEarningsAccount: "retained",
    });
    expect(reload(ledger).getClosedThrough()).toEqual(YEAR.to);
    expect(() => ledger.closePeriod({ through: YEAR.to })).toThrow(
      /already closed/,
    );
    expect(() =>
      ledger.closePeriod({
        through: endOf("2024-10-31"),
        retainedEarningsAccount: "retained",
      }),
    ).toThrow(/already closed/);
  });

  it("refuses a future period and a wrong account", () => {
    const ledger = year2024();
    const close = (options = {}) =>
      ledger.closePeriod({ through: YEAR.to, ...options });
    expect(() => close({ through: new Date(Date.now() + 60_000) })).toThrow(
      /future/,
    );
    expect(() => close({ through: "2024" })).toThrow(/valid Date/);
    expect(() => close({ retainedEarningsAccount: "cash" })).toThrow(/equity/);
    expect(() => close({ retainedEarningsAccount: "nope" })).toThrow(
      /not found/,
    );
    expect(ledger.getClosedThrough()).toBeUndefined();
  });

  it("can be reopened, last one first, and leaves both entries", () => {
    const ledger = year2024();
    expect(() => ledger.reopenPeriod("x")).toThrow(/No period/);
    ledger.closePeriod({ through: endOf("2024-06-30") });
    const closing = ledger.closePeriod({
      through: YEAR.to,
      retainedEarningsAccount: "retained",
    });
    const reversal = ledger.reopenPeriod("Late invoice", { createdBy: "ann" });
    expect(reversal).toMatchObject({ voids: closing.id });
    expect(reversal.metadata).toMatchObject({
      date: YEAR.to,
      createdBy: "ann",
    });
    expect(ledger.getClosedThrough()).toEqual(endOf("2024-06-30"));
    expect(ledger.getAccount("sales")!.getBalance().format()).toBe("$8,000.00");
    expect(ledger.getIncomeStatement(YEAR).netIncome.format()).toBe(
      "$3,400.00",
    );

    post(ledger, "2024-12-30", "cash", "sales", "5.00");
    expect(() => post(ledger, "2024-06-30", "cash", "sales", "5.00")).toThrow(
      ClosedPeriodError,
    );
    const restored = reload(ledger);
    expect(restored.getClosedThrough()).toEqual(endOf("2024-06-30"));
    restored.closePeriod({
      through: YEAR.to,
      retainedEarningsAccount: "retained",
    });
    expect(restored.getAccount("retained")!.getBalance().format()).toBe(
      "$3,405.00",
    );
    expect(restored.verify()).toBe(true);
  });

  it("cannot be undone with void()", () => {
    const ledger = year2024();
    const closing = ledger.closePeriod({ through: YEAR.to });
    expect(() => ledger.void(closing.id, "x")).toThrow(/reopenPeriod/);
    const reversal = ledger.reopenPeriod("x");
    expect(() => ledger.void(reversal.id, "x")).toThrow(/closePeriod/);
  });
});

describe("posting controls", () => {
  const controls = { requireCreatedBy: true, requireApproval: true };

  it("require an author", () => {
    const ledger = empty({ controls: { requireCreatedBy: true } });
    const sell = (metadata = {}) =>
      post(ledger, "2024-01-01", "cash", "sales", "1.00", metadata);
    expect(() => sell()).toThrow(PostingControlError);
    expect(() => sell({ createdBy: "  " })).toThrow(PostingControlError);
    expect(() => sell({ createdBy: 7 })).toThrow(PostingControlError);
    const entry = sell({ createdBy: "ann" });
    expect(() => ledger.void(entry.id, "x")).toThrow(PostingControlError);
    expect(ledger.getJournalEntries()[0].isVoided).toBe(false);
    ledger.void(entry.id, "x", { createdBy: "ann" });
    expect(ledger.verify()).toBe(true);
  });

  it("require approval by someone else, for every kind of entry", () => {
    const ledger = empty({ controls: { requireApproval: true } });
    const ok = { createdBy: "ann", approvedBy: "bob" };
    const bad = [
      {},
      { createdBy: "ann" },
      { approvedBy: "bob" },
      { createdBy: "ann", approvedBy: "ann" },
      { createdBy: "ann", approvedBy: " ann " },
    ];
    const attempts = [
      (who: object) => post(ledger, "2024-01-01", "cash", "sales", "1.00", who),
      (who: object) => ledger.void(ledger.getJournalEntries()[0].id, "x", who),
      (who: object) => ledger.closePeriod({ through: YEAR.to, ...who }),
      (who: object) => ledger.reopenPeriod("x", who),
    ];
    for (const attempt of attempts) {
      const before = JSON.stringify(ledger.getJournalEntries());
      const closed = ledger.getClosedThrough();
      for (const who of bad) {
        expect(() => attempt(who)).toThrow(PostingControlError);
      }
      expect(JSON.stringify(ledger.getJournalEntries())).toBe(before);
      expect(ledger.getClosedThrough()).toEqual(closed);
      attempt(ok);
    }
    expect(ledger.verify()).toBe(true);
  });

  it("can start at an amount, but always cover closings", () => {
    const ledger = empty({
      controls: { ...controls, approvalThreshold: usd("100.00") },
    });
    const sell = (amount: string, who = {}) =>
      post(ledger, "2024-01-01", "cash", "sales", amount, {
        createdBy: "ann",
        ...who,
      });
    sell("99.99");
    expect(() => sell("100.00")).toThrow(/approvedBy/);
    sell("100.00", { approvedBy: "bob" });
    expect(() =>
      ledger.closePeriod({ through: YEAR.to, createdBy: "ann" }),
    ).toThrow(/approvedBy/);
    expect(() =>
      empty({ controls: { approvalThreshold: money("1.00", "EUR") } }),
    ).toThrow(/USD/);
  });

  it("do not follow later edits, and are given again on restore", () => {
    const mine = { requireCreatedBy: true };
    const ledger = empty({ controls: mine });
    mine.requireCreatedBy = false;
    expect(() => post(ledger, "2024-01-01", "cash", "sales", "1.00")).toThrow(
      PostingControlError,
    );
    const restored = reload(ledger, { controls });
    expect(() => post(restored, "2024-01-01", "cash", "sales", "1.00")).toThrow(
      PostingControlError,
    );
    post(reload(ledger), "2024-01-01", "cash", "sales", "1.00");
  });
});
