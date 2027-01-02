import { Money } from "../money/Money";
import { Currency } from "../currency/Currency";
import { assertSameCurrency } from "../money/guards";
import { CurrencyMismatchError } from "../errors/CurrencyMismatchError";
import { registeredCode } from "./currency";
import {
  Entry,
  TransactionMetadata,
  LedgerSnapshot,
  TransactionType,
} from "./types";
import {
  emptyLedgerChecksum,
  emptyLedgerChecksumSync,
  LEDGER_HASH_VERSION,
  ledgerEntryHash,
  ledgerEntryHashSync,
  verifyChain,
  verifyChainSync,
} from "./verification";
import { randomId } from "../platform/crypto";
import {
  readonlyDate,
  reviveDate,
  reviveMetadata,
  reviveMoney,
  storableCopy,
} from "./restore";
import { MonetraError, MonetraErrorCode } from "../errors/BaseError";

/**
 * Current snapshot format version.
 */
const SNAPSHOT_VERSION = 3;

const INTEGRITY_ERROR = "Ledger snapshot integrity check failed";

/**
 * Rebuilds the entries of a snapshot, including one that went through JSON.
 */
function reviveEntries(entries: Entry[]): Entry[] {
  return entries.map((entry) => {
    // Entries hashed as JSON depend on every key and on the key order. The
    // current format covers a fixed set of fields, so nothing else is kept.
    const { id, previousHash, hash, hashVersion } = entry;
    const fields =
      hashVersion === LEDGER_HASH_VERSION
        ? { id, previousHash, hash, hashVersion }
        : entry;
    return Object.freeze({
      ...fields,
      money: reviveMoney(entry.money),
      metadata: reviveMetadata(entry.metadata, "timestamp", hashVersion),
      createdAt: reviveDate(entry.createdAt),
    });
  });
}

/** When the transaction took place, which can be before it was recorded. */
function transactionDate({ metadata, createdAt }: Entry): Date {
  return new Date(metadata.timestamp ?? createdAt);
}

export class Ledger {
  private entries: Entry[] = [];
  private currency: string;
  /** Settles when every `recordAsync` call made so far has finished. */
  private pending: Promise<unknown> = Promise.resolve();

  /**
   * @param currency - A currency code, or a registered currency.
   * @throws {InvalidArgumentError} If a currency object is not registered.
   * @throws {InvalidPrecisionError} If it is registered with other decimals.
   */
  constructor(currency: string | Currency) {
    this.currency = registeredCode(currency);
  }

  /**
   * Records a transaction in the ledger.
   * Returns the created entry for reference.
   *
   * @throws {CurrencyMismatchError} If the amount is in another currency.
   * @throws {InvalidPrecisionError} If the amount has other decimals than the
   * currency of the ledger.
   * @throws {InvalidArgumentError} If the metadata cannot be stored, such as a
   * BigInt or an object that contains itself.
   */
  record(money: Money, metadata: TransactionMetadata): Entry {
    const content = this.entryContent(money, metadata);
    return this.append(content, ledgerEntryHashSync(content));
  }

  /**
   * Records a transaction in the ledger, hashing with SubtleCrypto in browsers.
   * Returns the created entry for reference.
   *
   * Calls made at the same time are recorded one after another, in call order.
   */
  async recordAsync(
    money: Money,
    metadata: TransactionMetadata,
  ): Promise<Entry> {
    // Reject a bad amount, and copy the metadata, before waiting for a turn.
    let content = this.entryContent(money, metadata);

    const recorded = this.pending.then(async () => {
      for (;;) {
        const previousHash = this.lastHash();
        content = { ...content, previousHash };
        const hash = await ledgerEntryHash(content);
        // record() may have added an entry during the wait. Link to that one.
        if (this.lastHash() === previousHash) {
          return this.append(content, hash);
        }
      }
    });
    this.pending = recorded.catch(() => undefined);
    return recorded;
  }

  private lastHash(): string | null {
    return this.entries.length > 0
      ? this.entries[this.entries.length - 1].hash
      : null;
  }

  private entryContent(
    money: Money,
    metadata: TransactionMetadata,
  ): Omit<Entry, "hash" | "hashVersion"> {
    if (money.currency.code !== this.currency) {
      throw new CurrencyMismatchError(this.currency, money.currency.code);
    }
    // The same code with other decimals could never be added to the balance
    assertSameCurrency(Money.zero(this.currency), money);
    return {
      id: randomId(),
      money,
      metadata: storableCopy({
        ...metadata,
        timestamp: metadata.timestamp ?? new Date(),
      }),
      createdAt: readonlyDate(new Date()),
      previousHash: this.lastHash(),
    };
  }

  private append(
    content: Omit<Entry, "hash" | "hashVersion">,
    hash: string,
  ): Entry {
    const entry: Entry = Object.freeze({
      ...content,
      hash,
      hashVersion: LEDGER_HASH_VERSION,
    });
    this.entries.push(entry);
    return entry;
  }

  /**
   * Gets the current balance.
   */
  getBalance(): Money {
    return this.entries.reduce(
      (balance, entry) => balance.add(entry.money),
      Money.zero(this.currency),
    );
  }

  /**
   * Returns the complete transaction history.
   */
  getHistory(): ReadonlyArray<Entry> {
    return Object.freeze([...this.entries]);
  }

  /**
   * Filters entries by criteria.
   *
   * `from` and `to` are moments, both included. They are compared with the
   * `timestamp` in the metadata, which is the time of recording when the caller
   * gave none.
   */
  query(filter: {
    type?: TransactionType | TransactionType[];
    from?: Date;
    to?: Date;
    reference?: string;
    minAmount?: Money;
    maxAmount?: Money;
    tags?: string[];
  }): Entry[] {
    return this.entries.filter((entry) => {
      if (filter.type) {
        const types = Array.isArray(filter.type) ? filter.type : [filter.type];
        if (!types.includes(entry.metadata.type)) return false;
      }
      if (filter.from && transactionDate(entry) < filter.from) return false;
      if (filter.to && transactionDate(entry) > filter.to) return false;
      if (filter.reference && entry.metadata.reference !== filter.reference)
        return false;
      if (filter.minAmount && entry.money.lessThan(filter.minAmount))
        return false;
      if (filter.maxAmount && entry.money.greaterThan(filter.maxAmount))
        return false;
      if (filter.tags && filter.tags.length > 0) {
        const hasTag = filter.tags.some((tag) =>
          entry.metadata.tags?.includes(tag),
        );
        if (!hasTag) return false;
      }
      return true;
    });
  }

  /**
   * Verifies the integrity of the ledger using hash chain (sync version).
   * @returns true if all hashes are valid and chain is unbroken.
   */
  verify(): boolean {
    return verifyChainSync(this.entries);
  }

  /**
   * Verifies the integrity of the ledger using hash chain (async version for browsers).
   * @returns Promise resolving to true if all hashes are valid and chain is unbroken.
   */
  async verifyAsync(): Promise<boolean> {
    return verifyChain(this.entries);
  }

  /**
   * Exports a snapshot for backup/audit purposes (sync version).
   */
  snapshot(): LedgerSnapshot {
    return {
      version: SNAPSHOT_VERSION,
      entries: [...this.entries],
      balance: this.getBalance(),
      currency: this.currency,
      createdAt: new Date(),
      checksum:
        this.entries.length === 0
          ? emptyLedgerChecksumSync()
          : this.entries[this.entries.length - 1].hash,
    };
  }

  /**
   * Exports a snapshot for backup/audit purposes (async version for browsers).
   */
  async snapshotAsync(): Promise<LedgerSnapshot> {
    const checksum =
      this.entries.length === 0
        ? await emptyLedgerChecksum()
        : this.entries[this.entries.length - 1].hash;
    return {
      version: SNAPSHOT_VERSION,
      entries: [...this.entries],
      balance: this.getBalance(),
      currency: this.currency,
      createdAt: new Date(),
      checksum,
    };
  }

  /**
   * Restores from a snapshot (sync version).
   *
   * Accepts the object returned by `snapshot()`, or that object after
   * `JSON.stringify` and `JSON.parse`.
   *
   * @throws {MonetraError} If the hash chain, currency, or balance does not match. The
   * `checksum` field is not checked.
   */
  static fromSnapshot(snapshot: LedgerSnapshot): Ledger {
    const ledger = Ledger.revive(snapshot);
    if (!verifyChainSync(ledger.entries) || !ledger.matches(snapshot)) {
      throw new MonetraError(
        INTEGRITY_ERROR,
        MonetraErrorCode.LEDGER_INTEGRITY,
      );
    }
    return ledger;
  }

  /**
   * Restores from a snapshot (async version for browsers).
   * See {@link Ledger.fromSnapshot}.
   */
  static async fromSnapshotAsync(snapshot: LedgerSnapshot): Promise<Ledger> {
    const ledger = Ledger.revive(snapshot);
    if (!(await verifyChain(ledger.entries)) || !ledger.matches(snapshot)) {
      throw new MonetraError(
        INTEGRITY_ERROR,
        MonetraErrorCode.LEDGER_INTEGRITY,
      );
    }
    return ledger;
  }

  private static revive(snapshot: LedgerSnapshot): Ledger {
    const ledger = new Ledger(snapshot.currency);
    ledger.entries = reviveEntries(snapshot.entries);
    return ledger;
  }

  /**
   * The chain alone still verifies when the newest entries are missing. The
   * recorded balance shows that something was cut off.
   */
  private matches(snapshot: LedgerSnapshot): boolean {
    return (
      this.entries.every(
        (entry) => entry.money.currency.code === this.currency,
      ) && this.getBalance().equals(reviveMoney(snapshot.balance))
    );
  }
}
