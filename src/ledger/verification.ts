import { Entry } from "./types";

/**
 * Entries recorded with this version hash a fixed field string.
 * Older entries omit `hashVersion` and still hash JSON.
 */
export const LEDGER_HASH_VERSION = 2;

/**
 * SHA-256 hash function that works in both Node.js and browsers.
 */
let hashFunction: ((data: string) => string | Promise<string>) | null = null;

/**
 * Initializes the hash function based on the environment.
 * Uses Node.js crypto if available, falls back to SubtleCrypto for browsers.
 */
function getHashFunction(): (data: string) => string | Promise<string> {
  if (hashFunction) return hashFunction;

  // Private escape hatch for tests to force the SubtleCrypto path.
  // This does not affect normal usage unless explicitly set.
  const disableNodeCrypto =
    (globalThis as unknown as { __MONETRA_DISABLE_NODE_CRYPTO__?: boolean })
      .__MONETRA_DISABLE_NODE_CRYPTO__ === true;

  // Try Node.js crypto first
  if (!disableNodeCrypto && typeof globalThis !== "undefined") {
    try {
      // Dynamic import to avoid bundler issues
      const nodeCrypto = require("crypto");
      if (nodeCrypto && nodeCrypto.createHash) {
        hashFunction = (data: string): string => {
          return nodeCrypto.createHash("sha256").update(data).digest("hex");
        };
        return hashFunction;
      }
    } catch {
      // Node crypto not available
    }
  }

  // Fall back to SubtleCrypto (browser)
  if (
    typeof globalThis !== "undefined" &&
    globalThis.crypto &&
    globalThis.crypto.subtle
  ) {
    hashFunction = async (data: string): Promise<string> => {
      const encoder = new TextEncoder();
      const dataBuffer = encoder.encode(data);
      const hashBuffer = await globalThis.crypto.subtle.digest(
        "SHA-256",
        dataBuffer,
      );
      const hashArray = Array.from(new Uint8Array(hashBuffer));
      return hashArray.map((b) => b.toString(16).padStart(2, "0")).join("");
    };
    return hashFunction;
  }

  // No crypto available
  throw new Error(
    "No cryptographic hash function available. " +
      "Ensure you are running in Node.js or a browser with SubtleCrypto support.",
  );
}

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
 * Works in both Node.js and browser environments.
 *
 * @param data - The data to hash.
 * @returns The hash as a hex string (sync in Node.js, may be async in browser).
 */
export function generateHash(data: unknown): string | Promise<string> {
  const serialized = serialize(data);
  const fn = getHashFunction();
  return fn(serialized);
}

/**
 * Synchronous version of generateHash for environments that support it.
 * Throws if only async hashing is available (browser without await).
 *
 * @param data - The data to hash.
 * @returns The hash as a hex string.
 */
export function generateHashSync(data: unknown): string {
  const result = generateHash(data);
  if (result instanceof Promise) {
    throw new Error(
      "Synchronous hashing not available in this environment. " +
        "Use generateHash() with await instead.",
    );
  }
  return result;
}

function hashSerialized(serialized: string): string | Promise<string> {
  return getHashFunction()(serialized);
}

function hashSerializedSync(serialized: string): string {
  const result = hashSerialized(serialized);
  if (result instanceof Promise) {
    throw new Error(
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

function encodeField(value: unknown): string {
  if (typeof value === "string") return encodeString(value);
  if (typeof value === "number" || typeof value === "boolean") {
    return JSON.stringify(value);
  }
  if (value === null) return "null";
  if (value instanceof Date) return value.toISOString();
  if (typeof value === "bigint") return value.toString();
  if (
    value &&
    typeof value === "object" &&
    "minor" in value &&
    "currency" in value
  ) {
    const money = value as {
      minor: bigint;
      currency: { code: string } | string;
    };
    return `${money.minor.toString()} ${moneyCode(money.currency)}`;
  }
  return JSON.stringify(value, (_key, nested) =>
    typeof nested === "bigint" ? nested.toString() : nested,
  );
}

function canonicalMetadata(metadata: object): string {
  const record = metadata as Record<string, unknown>;
  const keys = Object.keys(record).sort();
  let out = "";
  for (const key of keys) {
    const value = record[key];
    if (value === undefined) continue;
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
    entry.id +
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
 * Void flags that are applied after posting must be passed as they were hashed
 * (`isPosted` true, `isVoided` false).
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
}): string {
  let lines = "";
  for (const line of entry.lines) {
    lines += line.accountId;
    lines += "\n";
    lines += line.amount.minor.toString();
    lines += " ";
    lines += moneyCode(line.amount.currency);
    lines += "\n";
    lines += line.type;
    lines += "\n";
    lines += line.memo ?? "";
    lines += "\n";
  }
  return (
    entry.id +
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
    (entry.isVoided ? "1" : "0")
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
