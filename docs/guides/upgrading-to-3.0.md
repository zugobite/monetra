# Upgrading to 3.0

What to check when you move from 2.3.0 to 3.0.0. No function, class or method was removed, and Node.js 18 is still the oldest supported version. Most changes affect input that used to be accepted and gave a wrong result. It now throws.

---

## Before you upgrade

**You cannot go back without a copy.** Version 2.3.0 cannot verify snapshots written by 3.0. `Ledger` refuses to load them, and `DoubleEntryLedger` loads them but `verify()` returns `false`.

1. Keep a copy of every stored ledger snapshot.
2. In a test environment, install 3.0 and check that it loads each of them, as shown below.
3. Run your own tests against 3.0, and look through the changes on this page.

```typescript
// checkSnapshot.ts
import { DoubleEntryLedger, Ledger } from "monetra";

/** Loads a snapshot that was stored as JSON. Returns the problem, if any. */
export function checkSnapshot(json: string): string | undefined {
  const snapshot = JSON.parse(json);
  try {
    if ("journalEntries" in snapshot) {
      DoubleEntryLedger.fromSnapshot(snapshot);
    } else {
      Ledger.fromSnapshot(snapshot);
    }
    return undefined;
  } catch (error) {
    return error instanceof Error ? error.message : String(error);
  }
}
```

### Snapshots that do not load

3.0 loads snapshots written by 2.3.0. That includes voided entries, and dates that plain JavaScript code passed as text or a number, such as `"2024-01-01"`. Those become a real `Date`, read the way `new Date()` reads them. Check the result if you stored text in another form than year-month-day: `"03/04/2024"` becomes March 4, and text without a time zone can be read in local time. The snapshot keeps the text as it was, because the hash covers it.

It refuses a snapshot when:

- **An account was changed with `account.debit()` or `account.credit()`.** Its total does not follow from the journal entries.
- **The date of an entry cannot be read**, such as `"31/12/2024"`.
- **An entry has a line type other than `debit` or `credit`.**
- **The data was changed after it was recorded**, including nested metadata that your own code changed later.

To carry such a ledger over, create a new `DoubleEntryLedger` or `Ledger` with 3.0, record the entries again with corrected data, and compare the balances. The new entries get new ids and hashes, so keep the old snapshot as the original record.

---

## Most likely to affect you

### Change accounts through the ledger

`account.debit()` and `account.credit()` throw on an account that belongs to a ledger. They changed a balance without a journal entry. Accounts you create on their own still work.

```typescript
// 2.3.0
ledger.getAccount("cash").debit(amount);

// 3.0
ledger.post({
  lines: [
    { accountId: "cash", amount, type: "debit" },
    { accountId: "sales", amount, type: "credit" },
  ],
  metadata: { description: "Cash sale" },
});
```

### Post to active accounts only

`DoubleEntryLedger.post` throws for an account with `isActive: false`. Voiding an older entry on such an account still works.

### Pass dates as `Date`

`DoubleEntryLedger.post` throws when `metadata.date` is not a valid `Date`. Use `new Date("2024-01-01")` instead of `"2024-01-01"`.

### Do not change amounts, currencies or entries

`Money`, registered currencies and recorded entries are frozen, including nested metadata, tags and dates. Assigning to them throws in strict mode, which every ES module uses. Create a new value instead.

---

## Calls that now throw

| Call                               | Input                                                               | Do this instead                                            |
| ---------------------------------- | ------------------------------------------------------------------- | ---------------------------------------------------------- |
| `multiply`, `divide`               | `""`, `"0x10"` and other strings that are not a decimal             | Check the input first                                      |
| `Money.fromMinor`, `Money.reviver` | `""`, `"0x10"`, `"+5"`, `" 5 "`, `true`                             | Pass a whole number                                        |
| `Money.fromMinor`                  | A number above `Number.MAX_SAFE_INTEGER`                            | Pass a `BigInt`                                            |
| `Money.reviver`                    | A `precision` other than that of the registered currency            | Register the currency with the decimals it was stored with |
| `add`, `subtract` and comparisons  | The same currency code with different decimals                      | Use one definition per currency                            |
| `registerCurrency`, `defineToken`  | An ISO 4217 code with other decimals                                | Use a code of your own                                     |
| `defineToken`                      | Negative or fractional `decimals`                                   | Use a whole number                                         |
| `Converter.convert`                | A rate of zero or less                                              | Check your rate source                                     |
| `parseLocaleString`                | `"$5 or $9"`, `"12-34"`, `"1.2.3"`, `"1e5"`, or `"12,34"` for en-US | Ask the user to correct the amount                         |
| `roi`                              | An initial value of zero or less                                    | Handle this case yourself                                  |
| `irr`                              | Mixed currencies                                                    | Convert first                                              |
| `npv`                              | A rate below -100%                                                  | Check the rate                                             |
| `futureValue`, `presentValue`      | Compounding of zero or less, or a rate of -100% or less per period  | Check the options                                          |
| `loan`, `pmt`                      | A negative or fractional number of periods                          | Use a whole number of one or more                          |
| `DoubleEntryLedger.post`           | No lines, an unknown line type or a negative amount                 | Swap debit and credit for a negative amount                |
| `record`, `post`                   | A `Map` or `Set` in the metadata                                    | Use an object or array                                     |
| `createAccount`                    | An unknown account type                                             | Use one of the [account types](../core/account.md)         |
| `getTrialBalance`                  | An `asOf` that is not a valid `Date`                                | Pass a `Date`                                              |

Several calls that already failed now throw another error class, often `InvalidArgumentError` instead of `SyntaxError` or `RangeError`. Check any code that looks at the class.

---

## Results that change

| Call                                           | 2.3.0                     | 3.0                               |
| ---------------------------------------------- | ------------------------- | --------------------------------- |
| -$1.00 split three ways                        | -33, -33, -33             | -34, -33, -33                     |
| `Money.fromFloat(1.005, "USD")`                | $1.00                     | $1.01                             |
| `Money.fromFloat(-0.125, "USD")`               | -$0.12                    | -$0.13                            |
| 1.1% of $15.00, an exact half                  | $0.17                     | $0.16                             |
| $100 depreciated over three years, last year   | $33.33                    | $33.34                            |
| `parseLocaleString("5-", { locale: "en-US" })` | `"5"`                     | `"-5"`                            |
| `getAccountHistory` after a void               | The reversal              | The entry and its reversal        |
| `getTrialBalance()`                            | Without inactive accounts | With inactive accounts            |
| `getTrialBalance(asOf)`                        | Ignored the date          | Balances on that date             |
| `DoubleEntryLedger.query({ limit: 0 })`        | Every entry               | No entries                        |
| `Ledger.query({ tags })`                       | Also entries without tags | Only entries with one of the tags |
| `Ledger.query({ tags: [] })`                   | Only entries without tags | Entries with and without tags     |
| `verify()` after a void                        | `false`                   | `true`                            |

Also:

- **`npv`** rounds once at the end. Results can differ by up to about half a minor unit per cash flow.
- **`loan`** never ends with a negative payment, so the last payments of some schedules differ.
- **Rates** are applied exactly. `percentage`, `addPercent`, `subtractPercent`, `simpleInterest` and `interestOnlyPayment` can differ by one minor unit when the result is an exact half.

If you store calculated amounts, such as a loan schedule a customer has agreed to, keep the stored amounts. Do not calculate them again with 3.0.

---

## Only if your code depends on it

- The snapshot `version` is 3 for `Ledger` and 2 for `DoubleEntryLedger`. The `checksum` is the hash of the last entry.
- `Money` keeps its own copy of a currency object that is not registered. Compare `amount.currency.code`, not the object.
- On older Node.js versions such as 20, `assert.deepStrictEqual` tells the dates in an entry apart from a plain `Date`. Compare `getTime()`.

---

## New in 3.0

Period closing, financial statements, posting controls and revenue recognition are in the [compliance guide](./compliance.md). Signed snapshots are in [tamper evidence](./tamper-evidence.md). The [changelog](../../CHANGELOG.md) has the full list.
