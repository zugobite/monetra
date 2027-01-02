import { Entry } from "./types";
import { sha256, sha256Sync } from "../platform/crypto";
import { InvalidArgumentError } from "../errors/InvalidArgumentError";

/**
 * Entries recorded with this version hash a fixed field string.
 * Older entries omit `hashVersion` and still hash JSON.
 */
export const LEDGER_HASH_VERSION = 2;

/**
 * Set by {@link setHashFunction}. Replaces SHA-256 everywhere when present.
 */
let hashFunction: ((data: string) => string | Promise<string>) | null = null;

/**
 * Allows injecting a custom hash function for testing or special environments.
 */
export function setHashFunction(
  fn: (data: string) => string | Promise<string>,
): void {
  hashFunction = fn;
}

function serialize(data: unknown): string {
  return JSON.stringify(data, (_key, value) => {
    if (typeof value === "bigint") {
      return value.toString();
    }
    // Handle Money objects if they are passed directly and not via toJSON
    if (
      value &&
      typeof value === "object" &&
      "minor" in value &&
      "currency" in value
    ) {
      return {
        minor: (value as { minor: bigint }).minor.toString(),
        currency: (value as { currency: { code: string } }).currency.code,
      };
    }
    return value;
  });
}

/**
 * Generates a SHA-256 hash of the provided data.
 *
 * @param data - The data to hash.
 * @returns The hash as a hex string. In browsers this is a promise, because
 * it uses SubtleCrypto.
 */
export function generateHash(data: unknown): string | Promise<string> {
  return hashSerialized(serialize(data));
}

/**
 * Synchronous version of generateHash. Works in Node.js and browsers.
 *
 * @param data - The data to hash.
 * @returns The hash as a hex string.
 * @throws {InvalidArgumentError} If an asynchronous function was injected with setHashFunction.
 */
export function generateHashSync(data: unknown): string {
  return hashSerializedSync(serialize(data));
}

function hashSerialized(serialized: string): string | Promise<string> {
  return (hashFunction ?? sha256)(serialized);
}

function hashSerializedSync(serialized: string): string {
  const result = (hashFunction ?? sha256Sync)(serialized);
  if (result instanceof Promise) {
    throw new InvalidArgumentError(
      "Synchronous hashing not available in this environment. " +
        "Use generateHash() with await instead.",
    );
  }
  return result;
}

function moneyCode(currency: { code: string } | string): string {
  return typeof currency === "string" ? currency : currency.code;
}

function encodeString(value: string): string {
  if (
    value.includes("\\") ||
    value.includes('"') ||
    value.includes("\n") ||
    value.includes("\r")
  ) {
    return JSON.stringify(value);
  }
  return `"${value}"`;
}

/**
 * Encodes a metadata value the way it reads after a JSON round trip, with
 * object keys sorted. A date hashes like its ISO string and a Money like its
 * `toJSON()`, so a ledger restored from stored JSON still verifies.
 */
function encodeField(value: unknown): string {
  if (typeof value === "string") return encodeString(value);
  if (typeof value === "bigint") return encodeString(value.toString());
  if (value === null || typeof value !== "object") {
    return JSON.stringify(value) ?? "null";
  }
  const toJSON = (value as { toJSON?: unknown }).toJSON;
  if (typeof toJSON === "function") {
    return encodeField(toJSON.call(value));
  }
  if (Array.isArray(value)) {
    return `[${value.map(encodeField).join(",")}]`;
  }
  const record = value as Record<string, unknown>;
  const fields = Object.keys(record)
    .filter((key) => isEncodable(record[key]))
    .sort()
    .map((key) => `${encodeString(key)}:${encodeField(record[key])}`);
  return `{${fields.join(",")}}`;
}

/** JSON drops these from an object, so the hash leaves them out too. */
function isEncodable(value: unknown): boolean {
  return (
    value !== undefined &&
    typeof value !== "function" &&
    typeof value !== "symbol"
  );
}

function canonicalMetadata(metadata: object): string {
  const record = metadata as Record<string, unknown>;
  const keys = Object.keys(record).sort();
  let out = "";
  for (const key of keys) {
    const value = record[key];
    if (!isEncodable(value)) continue;
    out += encodeField(key);
    out += "=";
    out += encodeField(value);
    out += "\n";
  }
  return out;
}

/**
 * Canonical preimage for a simple ledger entry. Does not include `hash`.
 */
export function canonicalLedgerEntry(entry: {
  id: string;
  money: { minor: bigint; currency: { code: string } | string };
  metadata: object;
  createdAt: Date;
  previousHash: string | null;
}): string {
  return (
    encodeString(entry.id) +
    "\n" +
    entry.money.minor.toString() +
    " " +
    moneyCode(entry.money.currency) +
    "\n" +
    canonicalMetadata(entry.metadata) +
    entry.createdAt.toISOString() +
    "\n" +
    (entry.previousHash ?? "")
  );
}

/**
 * Canonical preimage for a double-entry journal entry. Does not include `hash`.
 * Free text is quoted and the line count is written out, so text that contains
 * line breaks cannot pass for another line.
 * Void flags that are applied after posting must be passed as they were hashed
 * (`isPosted` true, `isVoided` false). An entry that reverses another one ends
 * with the ID of that entry, and one that closes a period with its last moment.
 */
export function canonicalJournalEntry(entry: {
  id: string;
  entryNumber: number;
  lines: ReadonlyArray<{
    accountId: string;
    amount: { minor: bigint; currency: { code: string } | string };
    type: string;
    memo?: string;
  }>;
  metadata: object;
  createdAt: Date;
  previousHash: string | null;
  isPosted: boolean;
  isVoided: boolean;
  voids?: string;
  closesThrough?: Date;
}): string {
  let lines = String(entry.lines.length) + "\n";
  for (const line of entry.lines) {
    lines += encodeString(line.accountId);
    lines += "\n";
    lines += line.amount.minor.toString();
    lines += " ";
    lines += moneyCode(line.amount.currency);
    lines += "\n";
    lines += encodeString(line.type);
    lines += "\n";
    lines += line.memo === undefined ? "" : encodeString(line.memo);
    lines += "\n";
  }
  return (
    encodeString(entry.id) +
    "\n" +
    String(entry.entryNumber) +
    "\n" +
    lines +
    canonicalMetadata(entry.metadata) +
    entry.createdAt.toISOString() +
    "\n" +
    (entry.previousHash ?? "") +
    "\n" +
    (entry.isPosted ? "1" : "0") +
    (entry.isVoided ? "1" : "0") +
    (entry.voids === undefined ? "" : "\n" + encodeString(entry.voids)) +
    (entry.closesThrough === undefined
      ? ""
      : "\ncloses " + entry.closesThrough.toISOString())
  );
}

export function ledgerEntryHash(entry: {
  id: string;
  money: { minor: bigint; currency: { code: string } | string };
  metadata: object;
  createdAt: Date;
  previousHash: string | null;
}): string | Promise<string> {
  return hashSerialized(canonicalLedgerEntry(entry));
}

export function ledgerEntryHashSync(entry: {
  id: string;
  money: { minor: bigint; currency: { code: string } | string };
  metadata: object;
  createdAt: Date;
  previousHash: string | null;
}): string {
  return hashSerializedSync(canonicalLedgerEntry(entry));
}

export function journalEntryHashSync(entry: {
  id: string;
  entryNumber: number;
  lines: ReadonlyArray<{
    accountId: string;
    amount: { minor: bigint; currency: { code: string } | string };
    type: string;
    memo?: string;
  }>;
  metadata: object;
  createdAt: Date;
  previousHash: string | null;
  isPosted: boolean;
  isVoided: boolean;
  voids?: string;
  closesThrough?: Date;
}): string {
  return hashSerializedSync(canonicalJournalEntry(entry));
}

export function journalEntryHash(entry: {
  id: string;
  entryNumber: number;
  lines: ReadonlyArray<{
    accountId: string;
    amount: { minor: bigint; currency: { code: string } | string };
    type: string;
    memo?: string;
  }>;
  metadata: object;
  createdAt: Date;
  previousHash: string | null;
  isPosted: boolean;
  isVoided: boolean;
  voids?: string;
  closesThrough?: Date;
}): string | Promise<string> {
  return hashSerialized(canonicalJournalEntry(entry));
}

/**
 * Checksum for a ledger with no entries. Non-empty ledgers reuse the last
 * entry hash instead of hashing the history again.
 */
export function emptyLedgerChecksum(): string | Promise<string> {
  return hashSerialized("ledger:empty");
}

export function emptyLedgerChecksumSync(): string {
  return hashSerializedSync("ledger:empty");
}

function storedLedgerHashSync(entry: Entry): string {
  if (entry.hashVersion === LEDGER_HASH_VERSION) {
    return ledgerEntryHashSync(entry);
  }
  const { hash: _hash, hashVersion: _version, ...content } = entry;
  return generateHashSync(content);
}

async function storedLedgerHash(entry: Entry): Promise<string> {
  if (entry.hashVersion === LEDGER_HASH_VERSION) {
    return ledgerEntryHash(entry);
  }
  const { hash: _hash, hashVersion: _version, ...content } = entry;
  return generateHash(content);
}

/**
 * Verifies the integrity of a chain of ledger entries.
 * Checks that each entry's hash is correct and that previousHash pointers form a valid chain.
 *
 * @param entries - The entries to verify.
 * @returns True if the chain is valid, false if tampered.
 */
export async function verifyChain(entries: Entry[]): Promise<boolean> {
  for (let i = 0; i < entries.length; i++) {
    const entry = entries[i];
    const previousEntry = i > 0 ? entries[i - 1] : null;

    // Check previous hash pointer
    if (previousEntry) {
      if (entry.previousHash !== previousEntry.hash) return false;
    } else {
      if (entry.previousHash !== null) return false;
    }

    // Check integrity of current entry
    const calculatedHash = await storedLedgerHash(entry);

    if (entry.hash !== calculatedHash) return false;
  }
  return true;
}

/**
 * Synchronous version of verifyChain for Node.js environments.
 *
 * @param entries - The entries to verify.
 * @returns True if the chain is valid.
 */
export function verifyChainSync(entries: Entry[]): boolean {
  for (let i = 0; i < entries.length; i++) {
    const entry = entries[i];
    const previousEntry = i > 0 ? entries[i - 1] : null;

    if (previousEntry) {
      if (entry.previousHash !== previousEntry.hash) return false;
    } else {
      if (entry.previousHash !== null) return false;
    }

    const calculatedHash = storedLedgerHashSync(entry);

    if (entry.hash !== calculatedHash) return false;
  }
  return true;
}
