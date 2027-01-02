# Compliance

The accounting and audit controls that Monetra provides, which requirement each one supports, and what stays your responsibility.

No library can make a company comply with GAAP, IFRS or SOX. Those rules cover judgment, policy and people as well as software. Monetra enforces the parts that code can enforce.

---

## What Monetra provides

| Requirement | Feature |
| --- | --- |
| Every transaction balances | `ledger.post()` rejects entries whose debits and credits differ |
| Posted entries are corrected, not edited | Entries are frozen. `ledger.void()` posts a reversal |
| Finished periods do not change | [`closePeriod()`](#closing-a-period) locks a period. Reopening leaves a trace |
| Net income moves to equity at year end | `closePeriod()` with `retainedEarningsAccount` |
| Financial statements that agree with each other | [Income statement, balance sheet, cash flows, changes in equity](#financial-statements) |
| Revenue is allocated and recognized as it is earned (ASC 606 and IFRS 15, steps 4 and 5) | [`allocateTransactionPrice()`, `recognitionSchedule()`](#revenue-recognition) |
| Assets are depreciated systematically | Straight-line, declining-balance, sum-of-the-years'-digits, units of production |
| Every entry has an author, and someone else approves it (segregation of duties) | [Posting controls](#posting-controls) |
| Records are protected against changes | Hash chain and [signed snapshots](./tamper-evidence.md) |

## A year from first sale to closed books

```typescript
// fiscalYear.ts
import {
  allocateTransactionPrice,
  DoubleEntryLedger,
  money,
  recognitionSchedule,
} from "monetra";

const usd = (amount: string) => money(amount, "USD");

export const ledger = new DoubleEntryLedger("USD", {
  controls: {
    requireCreatedBy: true,
    requireApproval: true,
    approvalThreshold: usd("1000.00"),
  },
});
for (const [id, name, type] of [
  ["cash", "Cash", "asset"],
  ["deferred", "Deferred Revenue", "liability"],
  ["retained", "Retained Earnings", "equity"],
  ["setup", "Setup Revenue", "revenue"],
  ["subscriptions", "Subscription Revenue", "revenue"],
] as const) {
  ledger.createAccount({ id, name, type, currency: "USD" });
}

// A customer pays $1,200 up front for setup and a year of service
const [setup, service] = allocateTransactionPrice(usd("1200.00"), [
  { id: "setup", standalonePrice: usd("300.00") },
  { id: "service", standalonePrice: usd("1200.00") },
]);
ledger.post({
  lines: [
    { accountId: "cash", amount: usd("1200.00"), type: "debit" },
    { accountId: "setup", amount: setup.allocatedPrice, type: "credit" },
    { accountId: "deferred", amount: service.allocatedPrice, type: "credit" },
  ],
  metadata: {
    description: "Annual plan",
    date: new Date("2024-07-01T00:00:00Z"),
    createdBy: "ann",
    approvedBy: "bob",
  },
});

// The service is earned day by day. Post what falls in 2024
for (const period of recognitionSchedule({
  amount: service.allocatedPrice,
  serviceStart: new Date("2024-07-01T00:00:00Z"),
  serviceEnd: new Date("2025-06-30T00:00:00Z"),
}).filter(({ end }) => end.getUTCFullYear() === 2024)) {
  ledger.post({
    lines: [
      { accountId: "deferred", amount: period.amount, type: "debit" },
      { accountId: "subscriptions", amount: period.amount, type: "credit" },
    ],
    metadata: {
      description: "Recognize revenue",
      date: period.end,
      createdBy: "billing-job",
    },
  });
}

export const year = {
  from: new Date("2024-01-01T00:00:00.000Z"),
  to: new Date("2024-12-31T23:59:59.999Z"),
};
ledger.closePeriod({
  through: year.to,
  retainedEarningsAccount: "retained",
  createdBy: "ann",
  approvedBy: "bob",
});

export const income = ledger.getIncomeStatement(year);
export const balance = ledger.getClassifiedBalanceSheet({
  asOf: year.to,
  terms: { cash: "current", deferred: "current" },
});
export const equity = ledger.getEquityStatement(year);
export const cash = ledger.getCashFlowStatement({
  ...year,
  cashAccounts: ["cash"],
  activities: { deferred: "operating" },
});
```

Net income is $723.95: $240.00 for setup, and 184 of 365 days of the $960.00 service. The balance sheet shows $1,200.00 of assets, $476.05 of deferred revenue and $723.95 of equity. Working capital is $723.95.

Cash from operations is $1,200.00 by both methods. The indirect one gets there from net income, plus the $476.05 that was received but not earned yet.

## Closing a period

```typescript
closePeriod(options: {
  through: Date;
  retainedEarningsAccount?: string;
  createdBy?: string;
  approvedBy?: string;
}): JournalEntry
```

`through` is the last moment of the period. Afterwards, posting an entry dated up to then throws `ClosedPeriodError`.

- **Month end:** leave out `retainedEarningsAccount`. The period is locked and no balance changes.
- **Year end:** set it to an equity account. Every revenue and expense account is reset to zero, and the net income moves to that account. Owner's draws and dividends stay where they are, because Monetra cannot tell them from treasury stock.

The closing is an entry in the journal, so the hash chain covers it. An entry that was voided in a closed period keeps its place there: `void()` dates the reversal today, or on the `date` you pass. If the entry itself has a later date, the reversal gets that date.

`reopenPeriod(reason, { createdBy, approvedBy })` reverses the latest closing. Both entries stay in the journal. `getClosedThrough()` returns the end of the closed periods.

Dates are moments, not calendar days. Pick one time zone for your books and use it for every `date`, `from`, `to` and `through`.

## Financial statements

| Method | Statement |
| --- | --- |
| `getIncomeStatement({ from, to })` | Revenue, expenses and net income |
| `getBalanceSheet(asOf)` | Assets, liabilities and equity. Income that is not closed yet appears as `currentEarnings` |
| `getClassifiedBalanceSheet({ asOf, terms })` | The same, with current and non-current assets and liabilities, and working capital |
| `getCashFlowStatement({ from, to, cashAccounts, activities })` | Cash flows by activity. Operating cash by the direct and the indirect method. Transactions without cash |
| `getEquityStatement({ from, to })` | Changes in equity |

Contra accounts are negative, because they reduce their section. The statements can be drawn up for any period, before or after closing.

### Current and non-current

Set the term of every asset and liability account that has a balance. Monetra does not guess, and throws an error that names the account if one is missing.

```typescript
ledger.getClassifiedBalanceSheet({
  asOf,
  terms: {
    cash: "current",
    equipment: "non-current",
    // The installments that fall due within a year
    loan: { currentPortion: money("12000.00", "USD") },
  },
});
```

### Cash flows

Revenue and expense accounts count as operating and equity accounts as financing. Set the activity of every asset and liability account that changes in the period, and of any other account that differs, such as a gain on the sale of equipment (`"investing"`).

- **`operating`** lists receipts and payments by account: the direct method.
- **`reconciliation`** starts at net income, takes out what involved no operating cash (`adjustments`, such as depreciation), and adds the changes in operating assets and liabilities (`workingCapital`): the indirect method. Its total always equals that of `operating`.
- **`nonCashTransactions`** lists the entries that changed investing or financing accounts without cash, such as equipment bought with a loan, or debt converted to shares. Entries voided within the period are left out. Review the list before you publish it: it also contains reclassifications between two such accounts, which need no disclosure.

Use a separate payable account for equipment bought on credit, with the activity `"investing"`. Paying it is then an investing cash flow, not an operating one.

An entry whose cash cannot be assigned to one activity, such as equipment paid partly in cash and partly with a loan, throws an error that names it. Post the two parts separately.

## Revenue recognition

- `allocateTransactionPrice(price, obligations)` divides a contract price in proportion to standalone selling prices.
- `recognitionSchedule({ amount, serviceStart, serviceEnd })` spreads an amount over the days of a service, per calendar month in UTC. It also works for prepaid expenses.

Both always add up to the original amount. Identifying the contract, the obligations and the price (steps 1 to 3) remains your decision, as do variable consideration and contract changes.

## Posting controls

Pass `controls` when you create a ledger, **and again when you restore it**. They are configuration, and a snapshot does not contain them, so nobody can weaken them by editing stored data.

| Control | Effect |
| --- | --- |
| `requireCreatedBy` | Every entry needs `createdBy` |
| `requireApproval` | Every entry needs `approvedBy`, and it must differ from `createdBy` |
| `approvalThreshold` | Smaller entries need no approval. Closing and reopening always do |

They apply to `post()`, `void()`, `closePeriod()` and `reopenPeriod()`, which throw `PostingControlError`. Monetra compares the names you pass. Your application has to make sure that they belong to the people who signed in.

## What remains yours

- Accounting judgment: when a contract exists, what an asset is worth, how likely a loss is
- Which balances are current, and which activity an account belongs to
- Comprehensive income, and the notes to the statements, including interest and income taxes paid
- Leases, income taxes, inventory costing, consolidation and foreign currency translation
- Access control, retention, backups, and an external audit where one is required

## How this is tested

The example above runs in the test suite. A property test builds random books with postings, voids, closings, reopenings and restores, and checks that the four statements and the trial balance always agree, and that both cash flow methods give the same result.

```bash
pnpm test:security
```
