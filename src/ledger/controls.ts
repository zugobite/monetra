import { MonetraError, MonetraErrorCode } from "../errors/BaseError";
import { InvalidArgumentError } from "../errors/InvalidArgumentError";
import { Money } from "../money/Money";
import { JournalMetadata } from "./JournalEntry";

/**
 * Rules that every new entry has to meet, voids and period closings included.
 *
 * They are configuration, not ledger data. A snapshot does not contain them,
 * so pass them to `fromSnapshot()` as well.
 */
export interface PostingControls {
  /** Every entry must name who created it, in `metadata.createdBy`. */
  requireCreatedBy?: boolean;
  /**
   * Every entry must name who approved it, in `metadata.approvedBy`. That has
   * to be someone other than `createdBy`.
   */
  requireApproval?: boolean;
  /**
   * Smallest entry total that needs approval. Closing and reopening a period
   * always needs it. Has no effect without `requireApproval`.
   */
  approvalThreshold?: Money;
}

/** Thrown when an entry does not meet the posting controls. */
export class PostingControlError extends MonetraError {
  constructor(message: string) {
    super(message, MonetraErrorCode.POSTING_CONTROL);
    this.name = "PostingControlError";
  }
}

export function frozenControls(
  controls: PostingControls,
  currency: string,
): PostingControls {
  const { requireCreatedBy, requireApproval, approvalThreshold } = controls;
  if (approvalThreshold && approvalThreshold.currency.code !== currency) {
    throw new InvalidArgumentError(
      `Approval threshold must be in ${currency}, the ledger currency`,
    );
  }
  return Object.freeze({
    requireCreatedBy,
    requireApproval,
    approvalThreshold,
  });
}

function nameOf(value: unknown): string {
  return typeof value === "string" ? value.trim() : "";
}

/**
 * @param total - Total of the debits, or undefined for a period closing, which
 * needs approval whatever the amount.
 */
export function assertControls(
  controls: PostingControls,
  metadata: Readonly<JournalMetadata>,
  total: Money | undefined,
): void {
  const { requireCreatedBy, requireApproval, approvalThreshold } = controls;
  const createdBy = nameOf(metadata.createdBy);
  const approvedBy = nameOf(metadata.approvedBy);
  const needsApproval =
    requireApproval === true &&
    !(total && approvalThreshold && total.lessThan(approvalThreshold));

  if ((requireCreatedBy || needsApproval) && createdBy === "") {
    throw new PostingControlError("Entry needs a createdBy");
  }
  if (needsApproval && approvedBy === "") {
    throw new PostingControlError("Entry needs an approvedBy");
  }
  if (needsApproval && approvedBy === createdBy) {
    throw new PostingControlError(
      `"${createdBy}" cannot approve an entry they created`,
    );
  }
}
