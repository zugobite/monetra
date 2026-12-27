# Tamper Evidence

What the ledgers detect when someone changes stored data, what they cannot detect on their own, and how to close that gap.

---

## What the hash chain detects

Every entry stores a SHA-256 hash of its content and the hash of the entry before it. `verify()` recalculates the chain. `fromSnapshot()` does the same and throws if anything does not match.

| Change to a stored snapshot | Detected |
| --- | --- |
| Amount, currency, account, side, memo, description, date, reference, tags or other metadata of an entry | Yes |
| Entry removed from the start or middle, inserted, duplicated or reordered | Yes |
| Void removed, invented, or pointed at another entry | Yes, see the note on 2.3.0 |
| Closed period moved, removed or invented, or an entry posted into it | Yes |
| Balance or account totals that do not follow from the entries | Yes |
| Newest entries cut off, with the balance adjusted to match | **No** |
| Everything rewritten, with every hash recalculated | **No** |
| Account settings in a `DoubleEntryLedger`: name, type, description, parent, number, active flag, metadata | **No** |
| `createdAt` and `checksum` of the snapshot itself | Ignored on restore |

The hashes use no secret, so the chain is tamper-**evident**, not tamper-**proof**. It exposes edits by someone who does not also recalculate the hashes. Someone who can write to your storage and run this library can produce a new chain that verifies.

**Entries written by 2.3.0** do not cover the link between a reversal and the entry it voids, so removing or inventing that link in old entries is not detected. All other fields are covered.

## Closing the gap

Two additions cover the rows marked **No**:

1. **Sign the snapshot** with a key that is not in the database. This covers every byte, account settings included.
2. **Keep the latest checksum somewhere else**, such as an append-only log, another account, or a printed report. A signature cannot tell the newest snapshot from an older one that was signed just as correctly. The checksum can.

```typescript
// sealedLedger.ts
import {
  DoubleEntryLedger,
  openSealedDoubleEntryLedger,
  SealedLedger,
  sealLedger,
} from "monetra";

/** `newestChecksum` stands for the separate place, such as an audit log. */
export interface Storage {
  sealed: SealedLedger;
  newestChecksum: string;
}

export function save(ledger: DoubleEntryLedger, key: string): Storage {
  const sealed = sealLedger(ledger, key);
  return { sealed, newestChecksum: sealed.checksum };
}

/** Throws LedgerSealError if anything was changed, or if entries are missing. */
export function load(storage: Storage, key: string): DoubleEntryLedger {
  return openSealedDoubleEntryLedger(storage.sealed, key, {
    lastChecksum: storage.newestChecksum,
  });
}
```

Store the sealed ledger as it is, because the signature covers the exact text. The `checksum` inside it is only a convenience for recording it elsewhere: pass the copy from the separate place when you open the ledger.

The signature is an HMAC-SHA-256. The key needs at least 32 bytes, for example from `openssl rand -hex 32`. Keep it in a secret manager, not next to the data. Anyone who holds the key can sign a forged ledger, so the separate checksum matters even then.

For a `Ledger`, use `openSealedLedger()`. Pass `controls` along with `lastChecksum` if your ledger has [posting controls](./compliance.md#posting-controls).

## In memory

Entries, `Money` objects and currencies are frozen, dates in entries have no working setters, and an account that belongs to a ledger only changes through `ledger.post()` and `ledger.void()`. This guards against mistakes. It is not a sandbox: code running in the same process can replace the hash function with `setHashFunction()` or reach private fields.

## How this is tested

[`tests/security`](https://github.com/zugobite/monetra/tree/main/tests/security) changes, deletes, adds and reorders every field of a snapshot, one at a time and in random combinations, and fails if a change goes unnoticed that is not in the table above. It also forges a complete chain, to prove both the limit and the two countermeasures. The code on this page runs in the test suite.

```bash
pnpm test:security
```
