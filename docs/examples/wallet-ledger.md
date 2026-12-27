# Wallet Ledger

A small multi-account wallet built on [`DoubleEntryLedger`](../core/double-entry-ledger.md). The [React](./react.md), [Vue](./vue.md) and [Node.js](./node.md) examples import it.

Monetra ships two ledgers. `Ledger` is a tamper-evident log with **one** running balance. `DoubleEntryLedger` tracks **many** accounts and requires every entry to balance. An app where users hold balances needs the second one, usually behind a few methods such as `credit`, `debit` and `transfer`. Copy this file into your project and adapt it.

## How It Works

Each wallet is a **liability** account, because its balance is money you owe the user. The `cash` account is the asset that backs those balances.

| Operation | Debit | Credit |
| --------- | ----- | ------ |
| `credit(wallet)` | `cash` | wallet |
| `debit(wallet)` | wallet | `cash` |
| `transfer(from, to)` | `from` | `to` |

## Implementation

```typescript
// walletLedger.ts
import {
  DoubleEntryLedger,
  InsufficientFundsError,
  Money,
  type DoubleEntrySnapshot,
} from "monetra";

export interface WalletTransaction {
  id: string;
  type: "credit" | "debit" | "transfer";
  account: string;
  toAccount?: string;
  amount: Money;
  description: string;
  date: Date;
}

const CASH = "cash";
const PREFIX = "wallet:";

export class WalletLedger {
  private readonly books: DoubleEntryLedger;

  constructor(readonly currency: string = "USD", books?: DoubleEntryLedger) {
    this.books = books ?? new DoubleEntryLedger(currency);
    if (!this.books.getAccount(CASH)) {
      this.books.createAccount({
        id: CASH,
        name: "Cash",
        type: "asset",
        currency,
      });
    }
  }

  /** Adds money to a wallet. Returns the journal entry ID. */
  credit(account: string, amount: Money, description: string): string {
    const wallet = this.open(account);
    return this.post(CASH, wallet, amount, description, {
      type: "credit",
      account,
    });
  }

  /** Takes money out of a wallet. */
  debit(account: string, amount: Money, description: string): string {
    this.assertFunds(account, amount);
    return this.post(this.open(account), CASH, amount, description, {
      type: "debit",
      account,
    });
  }

  /** Moves money between two wallets in one entry. */
  transfer(
    from: string,
    to: string,
    amount: Money,
    description: string
  ): string {
    this.assertFunds(from, amount);
    return this.post(this.open(from), this.open(to), amount, description, {
      type: "transfer",
      account: from,
      toAccount: to,
    });
  }

  /** Balance of one wallet. A wallet that was never used has a zero balance. */
  getBalance(account: string): Money {
    return (
      this.books.getAccount(PREFIX + account)?.getBalance() ??
      Money.zero(this.currency)
    );
  }

  getAllBalances(): Map<string, Money> {
    return new Map(
      this.books
        .getAccounts({ type: "liability" })
        .map((a) => [a.id.slice(PREFIX.length), a.getBalance()])
    );
  }

  /** Total owed to all wallets. */
  getTotalBalance(): Money {
    return [...this.getAllBalances().values()].reduce(
      (sum, balance) => sum.add(balance),
      Money.zero(this.currency)
    );
  }

  getTransactions(): WalletTransaction[] {
    return this.books.getJournalEntries().map((entry) => ({
      id: entry.id,
      type: entry.metadata.type as WalletTransaction["type"],
      account: entry.metadata.account as string,
      toAccount: entry.metadata.toAccount as string | undefined,
      amount: entry.lines[0].amount,
      description: entry.metadata.description,
      date: entry.metadata.date ?? entry.createdAt,
    }));
  }

  verify(): boolean {
    return this.books.verify();
  }

  /** The snapshot can go through JSON.stringify and back. */
  snapshot(): DoubleEntrySnapshot {
    return this.books.snapshot();
  }

  static fromSnapshot(snapshot: DoubleEntrySnapshot): WalletLedger {
    return new WalletLedger(
      snapshot.currency,
      DoubleEntryLedger.fromSnapshot(snapshot)
    );
  }

  private open(account: string): string {
    const id = PREFIX + account;
    if (!this.books.getAccount(id)) {
      this.books.createAccount({
        id,
        name: account,
        type: "liability",
        currency: this.currency,
      });
    }
    return id;
  }

  private assertFunds(account: string, amount: Money): void {
    const balance = this.getBalance(account);
    if (balance.lessThan(amount)) {
      throw new InsufficientFundsError(
        `Insufficient funds: need ${amount.format()}, have ${balance.format()}`
      );
    }
  }

  private post(
    debitId: string,
    creditId: string,
    amount: Money,
    description: string,
    details: Pick<WalletTransaction, "type" | "account" | "toAccount">
  ): string {
    return this.books.post({
      lines: [
        { accountId: debitId, amount, type: "debit" },
        { accountId: creditId, amount, type: "credit" },
      ],
      metadata: { description, ...details },
    }).id;
  }
}
```

## Usage

```typescript
import { money } from "monetra";
import { WalletLedger } from "./walletLedger";

const ledger = new WalletLedger("USD");

ledger.credit("alice", money("100.00", "USD"), "Deposit");
ledger.transfer("alice", "bob", money("30.00", "USD"), "Lunch");
ledger.debit("bob", money("10.00", "USD"), "Withdrawal");

console.log(ledger.getBalance("alice").format()); // "$70.00"
console.log(ledger.getBalance("bob").format()); // "$20.00"
console.log(ledger.getTotalBalance().format()); // "$90.00"
console.log(ledger.verify()); // true

// Throws InsufficientFundsError
// ledger.debit("bob", money("500.00", "USD"), "Too much");
```

## Before Production

The ledger lives in memory. Save `snapshot()` in the same database transaction as the change it describes, and serialize writes so two requests cannot both pass the balance check. The [Node.js example](./node.md) shows the same rules on top of a SQL database.

---

## Next Steps

- **[DoubleEntryLedger](../core/double-entry-ledger.md)** - Full API
- **[Double-Entry Bookkeeping](../audit/double-entry.md)** - Debits, credits and account types
