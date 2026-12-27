import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { InsufficientFundsError, money } from "../../src";

// Runs the class printed in docs/examples/wallet-ledger.md, which the
// framework examples depend on, against the current source.
describe("docs/examples/wallet-ledger.md", () => {
  const usd = (amount: string) => money(amount, "USD");
  let dir: string;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  let WalletLedger: any;

  beforeAll(async () => {
    const page = readFileSync(
      resolve(__dirname, "../../docs/examples/wallet-ledger.md"),
      "utf8",
    );
    const code = /```typescript\n(\/\/ walletLedger\.ts\n[\s\S]*?)```/.exec(
      page,
    )![1];
    dir = mkdtempSync(join(__dirname, ".wallet-"));
    const file = join(dir, "walletLedger.ts");
    writeFileSync(file, code.replace('from "monetra"', 'from "../../../src"'));
    ({ WalletLedger } = await import(/* @vite-ignore */ file));
  });

  afterAll(() => rmSync(dir, { recursive: true, force: true }));

  it("tracks balances across wallets", () => {
    const ledger = new WalletLedger("USD");
    ledger.credit("alice", usd("100.00"), "Deposit");
    ledger.transfer("alice", "bob", usd("30.00"), "Lunch");
    ledger.debit("bob", usd("10.00"), "Withdrawal");

    expect(ledger.getBalance("alice").format()).toBe("$70.00");
    expect(ledger.getBalance("bob").format()).toBe("$20.00");
    expect(ledger.getBalance("nobody").isZero()).toBe(true);
    expect(ledger.getTotalBalance().format()).toBe("$90.00");
    expect([...ledger.getAllBalances().keys()]).toEqual(["alice", "bob"]);
    expect(ledger.verify()).toBe(true);
  });

  it("refuses to overdraw a wallet and leaves the books unchanged", () => {
    const ledger = new WalletLedger("USD");
    ledger.credit("alice", usd("5.00"), "Deposit");

    expect(() => ledger.debit("alice", usd("5.01"), "Too much")).toThrow(
      InsufficientFundsError,
    );
    expect(() => ledger.transfer("bob", "alice", usd("1.00"), "None")).toThrow(
      InsufficientFundsError,
    );
    expect(ledger.getTransactions()).toHaveLength(1);
    expect(ledger.getBalance("alice").format()).toBe("$5.00");
  });

  it("lists transactions and survives a JSON round trip", () => {
    const ledger = new WalletLedger("USD");
    ledger.credit("alice", usd("20.00"), "Deposit");
    ledger.transfer("alice", "bob", usd("7.50"), "Split");

    const restored = WalletLedger.fromSnapshot(
      JSON.parse(JSON.stringify(ledger.snapshot())),
    );
    restored.debit("bob", usd("2.50"), "Withdrawal");

    expect(restored.verify()).toBe(true);
    expect(restored.getBalance("bob").format()).toBe("$5.00");
    expect(
      restored
        .getTransactions()
        .map((t: { type: string; account: string; toAccount?: string }) => [
          t.type,
          t.account,
          t.toAccount,
        ]),
    ).toEqual([
      ["credit", "alice", undefined],
      ["transfer", "alice", "bob"],
      ["debit", "bob", undefined],
    ]);
  });
});
