import { MonetraError, MonetraErrorCode } from "../errors/BaseError";
import { InvalidArgumentError } from "../errors/InvalidArgumentError";
import { hmacSha256Sync } from "../platform/crypto";
import {
  DoubleEntryLedger,
  DoubleEntryLedgerOptions,
} from "./DoubleEntryLedger";
import { Ledger } from "./Ledger";
import { emptyLedgerChecksumSync } from "./verification";

/**
 * Secret for signing. At least 32 bytes, such as the output of
 * `openssl rand -hex 32`. A string counts as its UTF-8 bytes.
 */
export type SealKey = string | Uint8Array;

/** A snapshot as JSON text, with a signature over exactly that text. */
export interface SealedLedger {
  snapshot: string;
  /** HMAC-SHA-256 of the ledger kind and the snapshot, as hex. */
  signature: string;
  /**
   * Hash of the newest entry. Keep a copy where the people who can write to
   * your storage cannot, and pass it as `lastChecksum` when opening.
   */
  checksum: string;
}

export interface OpenSealedOptions {
  /**
   * The newest checksum you recorded elsewhere. Without it, an older snapshot
   * that was signed correctly at the time is accepted.
   */
  lastChecksum?: string;
}

/** Thrown when a sealed ledger was changed, or is older than expected. */
export class LedgerSealError extends MonetraError {
  constructor(message: string) {
    super(message, MonetraErrorCode.LEDGER_SEAL);
    this.name = "LedgerSealError";
  }
}

const MIN_KEY_BYTES = 32;

function sign(kind: string, snapshot: string, key: SealKey): string {
  const bytes = typeof key === "string" ? new TextEncoder().encode(key) : key;
  if (!(bytes instanceof Uint8Array) || bytes.length < MIN_KEY_BYTES) {
    throw new InvalidArgumentError(
      `The sealing key must have at least ${MIN_KEY_BYTES} bytes`,
    );
  }
  // The kind keeps a snapshot of one ledger class from opening as the other
  return hmacSha256Sync(bytes, `monetra-seal-1:${kind}\n${snapshot}`);
}

/** Compares without revealing, through timing, how much of the text matches. */
function equalConstantTime(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let difference = 0;
  for (let i = 0; i < a.length; i++) {
    difference |= a.charCodeAt(i) ^ b.charCodeAt(i);
  }
  return difference === 0;
}

function unseal(kind: string, sealed: SealedLedger, key: SealKey): unknown {
  const { snapshot, signature } = sealed;
  if (
    typeof snapshot !== "string" ||
    typeof signature !== "string" ||
    !equalConstantTime(sign(kind, snapshot, key), signature)
  ) {
    throw new LedgerSealError("Ledger signature does not match");
  }
  return JSON.parse(snapshot);
}

function assertContains(
  entries: ReadonlyArray<{ hash: string }>,
  lastChecksum: string | undefined,
): void {
  if (
    lastChecksum !== undefined &&
    lastChecksum !== emptyLedgerChecksumSync() &&
    !entries.some(({ hash }) => hash === lastChecksum)
  ) {
    throw new LedgerSealError(
      "Ledger does not contain the entry with the last recorded checksum",
    );
  }
}

/**
 * Signs a snapshot, so that any later change to it is detected. This includes
 * what the hash chain does not cover, such as account settings and a complete
 * rewrite with new hashes.
 *
 * Store the result as is: the signature covers the exact text.
 */
export function sealLedger(
  ledger: Ledger | DoubleEntryLedger,
  key: SealKey,
): SealedLedger {
  const kind = ledger instanceof DoubleEntryLedger ? "double-entry" : "ledger";
  const data = ledger.snapshot();
  const snapshot = JSON.stringify(data);
  return {
    snapshot,
    signature: sign(kind, snapshot, key),
    checksum: data.checksum,
  };
}

/**
 * Restores a `Ledger` from {@link sealLedger}.
 *
 * @throws {LedgerSealError} If the signature does not match, or if the entry
 * with `lastChecksum` is missing.
 */
export function openSealedLedger(
  sealed: SealedLedger,
  key: SealKey,
  options: OpenSealedOptions = {},
): Ledger {
  const data = unseal("ledger", sealed, key);
  const ledger = Ledger.fromSnapshot(
    data as Parameters<typeof Ledger.fromSnapshot>[0],
  );
  assertContains(ledger.getHistory(), options.lastChecksum);
  return ledger;
}

/**
 * Restores a `DoubleEntryLedger` from {@link sealLedger}.
 *
 * @throws {LedgerSealError} If the signature does not match, or if the entry
 * with `lastChecksum` is missing.
 */
export function openSealedDoubleEntryLedger(
  sealed: SealedLedger,
  key: SealKey,
  options: OpenSealedOptions & DoubleEntryLedgerOptions = {},
): DoubleEntryLedger {
  const { lastChecksum, ...ledgerOptions } = options;
  const data = unseal("double-entry", sealed, key);
  const ledger = DoubleEntryLedger.fromSnapshot(
    data as Parameters<typeof DoubleEntryLedger.fromSnapshot>[0],
    ledgerOptions,
  );
  assertContains(ledger.getJournalEntries(), lastChecksum);
  return ledger;
}
