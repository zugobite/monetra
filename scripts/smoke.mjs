#!/usr/bin/env node

// Checks the built package the way a consumer loads it. The unit tests import
// from src/, so they cannot see a broken bundle. Run `pnpm run build` first.
// Plain Node.js on purpose: it has to run on every version in "engines".

import assert from "node:assert/strict";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);

const formats = {
  esm: {
    main: await import("monetra"),
    ledger: await import("monetra/ledger"),
    financial: await import("monetra/financial"),
    tokens: await import("monetra/tokens"),
  },
  cjs: {
    main: require("monetra"),
    ledger: require("monetra/ledger"),
    financial: require("monetra/financial"),
    tokens: require("monetra/tokens"),
  },
};

for (const [format, { main, ledger, financial, tokens }] of Object.entries(
  formats,
)) {
  const { Money, money } = main;

  // Synchronous hashing works in both module formats
  const log = new main.Ledger("USD");
  log.record(money("5.00", "USD"), { type: "credit" });
  assert.equal(log.verify(), true);

  const books = new main.DoubleEntryLedger("USD");
  books.createAccounts(main.ChartOfAccountsTemplates.smallBusiness("USD"));
  books.post({
    lines: [
      { accountId: "cash", amount: money("10.00", "USD"), type: "debit" },
      { accountId: "sales-revenue", amount: money("10.00", "USD"), type: "credit" },
    ],
    metadata: { description: "Sale" },
  });
  const restored = main.DoubleEntryLedger.fromSnapshot(
    JSON.parse(JSON.stringify(books.snapshot())),
  );
  assert.equal(restored.verify(), true);

  // Signing works in the bundle, and a closed period stays closed
  const key = "0123456789abcdef0123456789abcdef";
  const past = new Date("2024-12-31T23:59:59.999Z");
  books.post({
    lines: [
      { accountId: "cash", amount: money("5.00", "USD"), type: "debit" },
      { accountId: "sales-revenue", amount: money("5.00", "USD"), type: "credit" },
    ],
    metadata: { description: "Old sale", date: new Date("2024-06-01") },
  });
  books.closePeriod({
    through: past,
    retainedEarningsAccount: "retained-earnings",
  });
  const sealed = ledger.sealLedger(books, key);
  const opened = main.openSealedDoubleEntryLedger(sealed, key);
  assert.equal(opened.getClosedThrough().getTime(), past.getTime());
  assert.equal(opened.getBalanceSheet().isBalanced, true);
  assert.throws(
    () => main.openSealedDoubleEntryLedger({ ...sealed, signature: "" }, key),
    { name: "LedgerSealError" },
  );

  // Every entry point shares one Money class and one currency registry
  assert.equal(ledger.Ledger, main.Ledger);
  assert.equal(tokens.ETH, main.ETH);
  assert.equal(money("1.5", "ETH").toDecimalString(), "1.500000000000000000");
  const payoff = financial.optionPayoff(
    "call",
    money("5.00", "USD"),
    money("3.00", "USD"),
  );
  assert.ok(payoff instanceof Money);
  assert.equal(payoff.toDecimalString(), "2.00");

  // Error names survive minification
  assert.throws(() => money("1", "USD").add(money("1", "EUR")), {
    name: "CurrencyMismatchError",
  });

  console.log(`${format}: ok`);
}

console.log(`Package works on Node.js ${process.version}`);
