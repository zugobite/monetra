import { Cases } from "./compare";

const KEY = "0123456789abcdef0123456789abcdef";
const day = (text: string) => new Date(`${text}T00:00:00Z`);
const year = { from: day("2025-01-01"), to: day("2025-12-31") };

/** A ledger with entries in two years, one of them voided. */
export function books(lib: any, options?: object): any {
  const usd = (amount: string) => lib.money(amount, "USD");
  const ledger = new lib.DoubleEntryLedger("USD", options);
  ledger.createAccounts(
    [
      ["cash", "asset"],
      ["equipment", "asset"],
      ["payables", "liability"],
      ["capital", "equity"],
      ["retained", "equity"],
      ["sales", "revenue"],
      ["rent", "expense"],
    ].map(([id, type]) => ({ id, name: id, type, currency: "USD" })),
  );
  const post = (date: string, debit: string, credit: string, amount: string) =>
    ledger.post({
      lines: [
        { accountId: debit, amount: usd(amount), type: "debit" },
        { accountId: credit, amount: usd(amount), type: "credit" },
      ],
      metadata: {
        description: `${debit} from ${credit}`,
        date: day(date),
        reference: `R-${date}`,
        tags: [debit],
        createdBy: "ann",
        approvedBy: "bob",
      },
    });
  post("2024-03-01", "cash", "capital", "10000.00");
  post("2025-02-01", "cash", "sales", "2500.50");
  post("2025-03-01", "equipment", "payables", "4000.00");
  post("2025-06-30", "rent", "cash", "1200.00");
  const mistake = post("2025-07-01", "cash", "sales", "999.99");
  ledger.void(mistake.id, "wrong amount", {
    date: day("2025-07-02"),
    createdBy: "ann",
    approvedBy: "bob",
  });
  return ledger;
}

/** A single-entry ledger with dates, tags and nested metadata. */
export function log(lib: any): any {
  const ledger = new lib.Ledger("USD");
  const record = (amount: string, type: string, metadata = {}) =>
    ledger.record(lib.money(amount, "USD"), { type, ...metadata });
  record("100.00", "credit", {
    timestamp: day("2025-01-05"),
    tags: ["a", "b"],
  });
  record("-30.00", "debit", { timestamp: day("2025-02-05"), reference: "R1" });
  record("-1.50", "fee", {
    details: { at: day("2025-02-05"), list: [1, "x"] },
  });
  return ledger;
}

/** The single-entry and double-entry ledgers. */
export function ledgerCases(lib: any): Cases {
  const usd = (amount: string) => lib.money(amount, "USD");
  const cases: Cases = {};

  cases["Ledger"] = () => {
    const ledger = log(lib);
    return [ledger.getBalance(), ledger.verify(), ledger.getHistory()];
  };
  for (const [name, filter] of Object.entries<object>({
    everything: {},
    type: { type: "fee" },
    types: { type: ["credit", "debit"] },
    reference: { reference: "R1" },
    tags: { tags: ["b"] },
    amounts: { minAmount: usd("-10.00"), maxAmount: usd("500.00") },
    // Exactly the date of an entry, which is included
    dates: { from: day("2025-01-05"), to: day("2025-01-05") },
    today: { from: day("2026-06-01") },
  })) {
    cases[`Ledger.query by ${name}`] = () =>
      log(lib)
        .query(filter)
        .map((entry: any) => entry.money);
  }
  cases["Ledger async"] = async () => {
    const ledger = log(lib);
    await ledger.recordAsync(usd("1.00"), { type: "credit" });
    const copy = await lib.Ledger.fromSnapshotAsync(
      await ledger.snapshotAsync(),
    );
    return [copy.getBalance(), await copy.verifyAsync()];
  };
  cases["Ledger snapshot"] = () => {
    const snapshot = JSON.parse(JSON.stringify(log(lib).snapshot()));
    return [snapshot, lib.Ledger.fromSnapshot(snapshot).getBalance()];
  };
  cases["Ledger snapshot with a changed amount"] = () => {
    const snapshot = JSON.parse(JSON.stringify(log(lib).snapshot()));
    snapshot.entries[0].money.amount = "10001";
    return lib.Ledger.fromSnapshot(snapshot);
  };
  const loop: any = {};
  loop.loop = loop;
  for (const [name, metadata] of Object.entries<object>({
    "a BigInt": { value: 1n },
    "a loop": { value: loop },
    "a promise": { value: Promise.resolve(1) },
    "an expression": { value: /a/ },
    "an error": { value: new Error("x") },
    "a Map": { value: new Map() },
    "an empty object": { value: {} },
    nothing: { value: undefined },
  })) {
    cases[`Ledger.record with ${name} in the metadata`] = () => {
      const ledger = new lib.Ledger("USD");
      ledger.record(usd("1.00"), { type: "credit", ...metadata });
      return ledger.verify();
    };
  }
  cases["Ledger.record another currency"] = () =>
    new lib.Ledger("USD").record(lib.money("1", "EUR"), { type: "credit" });
  const wrong = { code: "USDC", symbol: "u", decimals: 18 };
  cases["Ledger.record other decimals"] = () =>
    new lib.Ledger("USDC").record(lib.Money.fromMinor(1, wrong), {
      type: "credit",
    }).money;
  for (const name of ["Ledger", "DoubleEntryLedger"]) {
    cases[`new ${name} with other decimals`] = () =>
      typeof new lib[name](wrong);
    cases[`new ${name} with an unknown currency`] = () =>
      typeof new lib[name]({ code: "NEW", symbol: "n", decimals: 2 });
  }

  // Double entry
  cases["DoubleEntryLedger"] = () => {
    const ledger = books(lib);
    return [
      ledger.verify(),
      ledger.getSummary(),
      ledger.getCurrency(),
      ledger.getAccounts().map((account: any) => account.toSummary()),
      ledger.getJournalEntries(),
    ];
  };
  cases["statements"] = () => {
    const ledger = books(lib);
    const terms = Object.fromEntries(
      ["cash", "equipment", "payables"].map((id) => [
        id,
        id === "equipment" ? "non-current" : "current",
      ]),
    );
    return [
      ledger.getTrialBalance(),
      ledger.getTrialBalance(day("2025-02-01")),
      ledger.getIncomeStatement({
        from: day("2025-02-01"),
        to: day("2025-06-30"),
      }),
      ledger.getIncomeStatement(year),
      ledger.getBalanceSheet(year.to),
      ledger.getClassifiedBalanceSheet({ asOf: year.to, terms }),
      ledger.getEquityStatement(year),
      ledger.getCashFlowStatement({
        ...year,
        cashAccounts: ["cash"],
        activities: { equipment: "investing" },
      }),
    ];
  };
  for (const [name, options] of Object.entries<object>({
    dates: { fromDate: year.from, toDate: year.to },
    day: { fromDate: day("2025-02-01"), toDate: day("2025-02-01") },
    account: { accountId: "rent" },
    reference: { reference: "R-2025-02-01" },
    tags: { tags: ["equipment"] },
    voided: { includeVoided: true },
    page: { limit: 2, offset: 1 },
  })) {
    cases[`DoubleEntryLedger.query by ${name}`] = () =>
      books(lib)
        .query(options)
        .map((entry: any) => entry.entryNumber);
  }
  cases["account history"] = () =>
    books(lib)
      .getAccountHistory("cash")
      .map((line: any) => line.runningBalance);
  cases["closing a period"] = () => {
    const ledger = books(lib);
    ledger.closePeriod({
      through: year.to,
      retainedEarningsAccount: "retained",
    });
    const closed = ledger.getClosedThrough();
    const balance = ledger.getAccountOrThrow("retained").getBalance();
    ledger.reopenPeriod("a correction");
    return [closed, balance, ledger.getClosedThrough(), ledger.verify()];
  };
  cases["posting in a closed period"] = () => {
    const ledger = books(lib);
    ledger.closePeriod({ through: year.to });
    return ledger.void(ledger.getJournalEntries()[1].id, "late", {
      date: day("2025-02-02"),
    });
  };
  cases["DoubleEntryLedger snapshot"] = () => {
    const snapshot = JSON.parse(JSON.stringify(books(lib).snapshot()));
    const copy = lib.DoubleEntryLedger.fromSnapshot(snapshot);
    return [snapshot, copy.verify(), copy.getSummary()];
  };
  cases["void an entry of the future"] = () => {
    const ledger = books(lib);
    const line = { amount: usd("1.00") };
    const entry = ledger.post({
      lines: [
        { accountId: "cash", type: "debit", ...line },
        { accountId: "sales", type: "credit", ...line },
      ],
      metadata: { description: "later", date: day("2030-01-01") },
    });
    return ledger.void(entry.id, "never mind").metadata.date;
  };
  const line = (accountId: string, type: string, amount = "1.00") => ({
    accountId,
    type,
    amount: usd(amount),
  });
  for (const [name, lines] of Object.entries<object[]>({
    "no lines": [],
    "different totals": [
      line("cash", "debit"),
      line("sales", "credit", "2.00"),
    ],
    "an unknown account": [line("cash", "debit"), line("nope", "credit")],
    "a negative amount": [
      line("cash", "debit", "-1.00"),
      line("sales", "credit", "-1.00"),
    ],
    "an unknown type": [line("cash", "debit"), line("sales", "other")],
  })) {
    const input = { lines, metadata: { description: name } };
    cases[`post ${name}`] = () => books(lib).post(input);
    cases[`validate ${name}`] = () => {
      const { valid, error } = books(lib).validate(input);
      return [valid, error.name];
    };
  }
  cases["posting controls"] = () =>
    books(lib, { controls: { requireCreatedBy: true } }).post({
      lines: [line("cash", "debit"), line("sales", "credit")],
      metadata: { description: "nobody" },
    });
  cases["the same account twice"] = () =>
    books(lib).createAccount({
      id: "cash",
      name: "x",
      type: "asset",
      currency: "USD",
    });
  cases["createAccounts with one that is not valid"] = () => {
    const ledger = books(lib);
    const account = { name: "x", type: "asset", currency: "USD" };
    try {
      ledger.createAccounts([
        { id: "new", ...account },
        { id: "cash", ...account },
      ]);
    } catch {
      // Only what is left behind matters here
    }
    return ledger.getAccount("new") === undefined;
  };
  cases["getAccountOrThrow"] = () => books(lib).getAccountOrThrow("nope");
  cases["Account"] = () => {
    const account = new lib.Account({
      id: "a",
      name: "A",
      type: "contra-asset",
      currency: "USD",
    });
    account.credit(usd("5.00"));
    account.debit(usd("2.00"));
    return [
      account.toSummary(),
      account.getClassification(),
      account.increasesWithDebit(),
      account.getTotalDebits(),
      account.getTotalCredits(),
      lib.Account.getClassificationForType("revenue"),
    ];
  };
  for (const name of ["smallBusiness", "ecommerce", "saas"]) {
    cases[`ChartOfAccountsTemplates.${name}`] = () =>
      lib.ChartOfAccountsTemplates[name]("USD");
  }

  // Sealing
  cases["sealed ledgers"] = () => {
    const [single, double] = [log(lib), books(lib)].map((ledger) =>
      lib.sealLedger(ledger, KEY),
    );
    return [
      lib.openSealedLedger(single, KEY).getBalance(),
      lib.openSealedDoubleEntryLedger(double, KEY).getSummary(),
    ];
  };
  cases["a sealed ledger with another key"] = () =>
    lib.openSealedLedger(lib.sealLedger(log(lib), KEY), KEY.replace("0", "1"));

  // Hashes that are already stored have to stay the same. Cut off, because
  // whole hashes are hidden in the comparison.
  const entry = () => ({
    id: "1",
    money: usd("5.00"),
    metadata: { type: "credit", nested: { b: 1, a: day("2025-01-01") } },
    createdAt: day("2025-01-01"),
    previousHash: null,
  });
  const journalEntry = () => ({
    id: "1",
    entryNumber: 1,
    lines: [line("cash", "debit"), line("sales", "credit")],
    metadata: { description: "x", date: day("2025-01-01") },
    createdAt: day("2025-01-01"),
    previousHash: null,
    isPosted: true,
    isVoided: false,
  });
  const short = async (hash: unknown) => String(await hash).slice(0, 32);
  cases["hashes"] = async () => [
    lib.LEDGER_HASH_VERSION,
    lib.canonicalLedgerEntry(entry()),
    lib.canonicalJournalEntry(journalEntry()),
    await short(lib.ledgerEntryHash(entry())),
    await short(lib.ledgerEntryHashSync(entry())),
    await short(lib.journalEntryHash(journalEntry())),
    await short(lib.journalEntryHashSync(journalEntry())),
    await short(lib.generateHash({ a: 1 })),
    await short(lib.generateHashSync({ a: 1 })),
    await short(lib.emptyLedgerChecksum()),
    await short(lib.emptyLedgerChecksumSync()),
  ];
  cases["verifyChain"] = async () => {
    const entries = log(lib).getHistory();
    return [
      lib.verifyChainSync(entries),
      await lib.verifyChain(entries),
      lib.verifyChainSync(entries.slice(1)),
    ];
  };
  for (const [name, args] of [
    ["UnbalancedEntryError", [usd("1.00"), usd("2.00")]],
    ["AccountNotFoundError", ["cash"]],
    ["DuplicateAccountError", ["cash"]],
    ["ClosedPeriodError", [day("2025-01-01"), day("2025-12-31")]],
    ["PostingControlError", ["message"]],
    ["LedgerSealError", ["message"]],
  ] as const) {
    cases[`new ${name}`] = () => {
      const error = new lib[name](...args);
      return [error.name, error.message, error instanceof Error];
    };
  }
  // Last, because there is no way back to the built-in hash
  cases["setHashFunction"] = () => {
    lib.setHashFunction((data: string) => `${data.length}`);
    return lib.generateHashSync("abc");
  };
  return cases;
}
