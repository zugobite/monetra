import { Money } from "../money/Money";
import { Currency } from "../currency/Currency";
import {
  Account,
  AccountConfig,
  AccountType,
  attachToLedger,
  postToAccount,
} from "./Account";
import { assertControls, frozenControls, PostingControls } from "./controls";
import {
  assertDate,
  BalanceSheetReport,
  balanceSheet,
  Books,
  CashFlowOptions,
  CashFlowReport,
  cashFlowStatement,
  classifiedBalanceSheet,
  ClassifiedBalanceSheetOptions,
  ClassifiedBalanceSheetReport,
  entryDate,
  EquityReport,
  equityStatement,
  IncomeStatementReport,
  incomeStatement,
  isTemporary,
  netCredits,
  ReportingPeriod,
} from "./statements";
import {
  AccountHistoryEntry,
  ClosePeriodOptions,
  EntryAuthor,
  JournalEntry,
  JournalEntryInput,
  JournalEntryValidation,
  JournalLine,
  JournalMetadata,
  JournalQueryOptions,
  TrialBalance,
  TrialBalanceEntry,
  DoubleEntrySnapshot,
  VoidOptions,
} from "./JournalEntry";
import {
  emptyLedgerChecksumSync,
  generateHashSync,
  journalEntryHashSync,
  LEDGER_HASH_VERSION,
} from "./verification";
import { registeredCode } from "./currency";
import { InvalidArgumentError } from "../errors/InvalidArgumentError";
import { randomId } from "../platform/crypto";
import {
  readonlyDate,
  reviveDate,
  reviveMetadata,
  reviveMoney,
  storableCopy,
} from "./restore";
import { MonetraError, MonetraErrorCode } from "../errors/BaseError";

/** Copies the fields that the entry hash covers, and only those. */
function hashedLine(line: JournalLine): Readonly<JournalLine> {
  const { accountId, amount, type, memo } = line;
  return Object.freeze(
    memo === undefined
      ? { accountId, amount, type }
      : { accountId, amount, type, memo },
  );
}

/**
 * Current snapshot format version.
 */
const SNAPSHOT_VERSION = 2;

/**
 * Error thrown when a journal entry is not balanced.
 */
export class UnbalancedEntryError extends MonetraError {
  readonly debits: Money;
  readonly credits: Money;
  readonly difference: Money;

  constructor(debits: Money, credits: Money) {
    const diff = debits.subtract(credits);
    super(
      `Journal entry is not balanced. ` +
        `Debits: ${debits.format()}, Credits: ${credits.format()}, ` +
        `Difference: ${diff.format()}`,
      MonetraErrorCode.UNBALANCED_ENTRY,
    );
    this.name = "UnbalancedEntryError";
    this.debits = debits;
    this.credits = credits;
    this.difference = diff;
  }
}

/**
 * Error thrown when referencing a non-existent account.
 */
export class AccountNotFoundError extends MonetraError {
  readonly accountId: string;

  constructor(accountId: string) {
    super(
      `Account not found: "${accountId}"`,
      MonetraErrorCode.ACCOUNT_NOT_FOUND,
    );
    this.name = "AccountNotFoundError";
    this.accountId = accountId;
  }
}

/**
 * Error thrown when trying to create a duplicate account.
 */
export class DuplicateAccountError extends MonetraError {
  readonly accountId: string;

  constructor(accountId: string) {
    super(
      `Account already exists: "${accountId}"`,
      MonetraErrorCode.DUPLICATE_ACCOUNT,
    );
    this.name = "DuplicateAccountError";
    this.accountId = accountId;
  }
}

/**
 * Error thrown when an entry is dated in a period that has been closed.
 */
export class ClosedPeriodError extends MonetraError {
  readonly date: Date;
  readonly closedThrough: Date;

  constructor(date: Date, closedThrough: Date) {
    super(
      `Cannot post an entry dated ${date.toISOString()}. ` +
        `The books are closed through ${closedThrough.toISOString()}`,
      MonetraErrorCode.CLOSED_PERIOD,
    );
    this.name = "ClosedPeriodError";
    this.date = date;
    this.closedThrough = closedThrough;
  }
}

/** Settings of a DoubleEntryLedger. A snapshot does not contain them. */
export interface DoubleEntryLedgerOptions {
  /** Rules that every new entry has to meet */
  controls?: PostingControls;
}

/** What an entry does besides moving money. The hash covers it. */
interface EntryPurpose {
  /** ID of the entry that this one reverses */
  voids?: string;
  /** Last moment of the period that this entry closes */
  closesThrough?: Date;
  /** The reversed entry closed a period */
  reopens?: boolean;
}

/**
 * Double-entry ledger. Every entry must balance before it posts.
 *
 * This ledger enforces the fundamental accounting equation:
 * Assets = Liabilities + Equity
 *
 * Every transaction must have equal debits and credits (balanced entries).
 * All entries are immutable and form a hash chain for audit integrity.
 *
 * @example
 * ```typescript
 * const ledger = new DoubleEntryLedger("USD");
 *
 * // Create chart of accounts
 * ledger.createAccount({ id: "cash", name: "Cash", type: "asset", currency: "USD" });
 * ledger.createAccount({ id: "revenue", name: "Sales Revenue", type: "revenue", currency: "USD" });
 * ledger.createAccount({ id: "ar", name: "Accounts Receivable", type: "asset", currency: "USD" });
 *
 * // Record a sale: Debit AR, Credit Revenue
 * ledger.post({
 *   lines: [
 *     { accountId: "ar", amount: Money.fromMajor("1000", "USD"), type: "debit" },
 *     { accountId: "revenue", amount: Money.fromMajor("1000", "USD"), type: "credit" },
 *   ],
 *   metadata: { description: "Invoice #1001 - Web development services" }
 * });
 *
 * // Receive payment: Debit Cash, Credit AR
 * ledger.post({
 *   lines: [
 *     { accountId: "cash", amount: Money.fromMajor("1000", "USD"), type: "debit" },
 *     { accountId: "ar", amount: Money.fromMajor("1000", "USD"), type: "credit" },
 *   ],
 *   metadata: { description: "Payment received for Invoice #1001" }
 * });
 *
 * // Generate trial balance
 * const trialBalance = ledger.getTrialBalance();
 * console.log(trialBalance.isBalanced); // true
 * ```
 */
export class DoubleEntryLedger {
  private accounts: Map<string, Account> = new Map();
  private journalEntries: JournalEntry[] = [];
  private nextEntryNumber: number = 1;
  private currency: string;
  private controls: PostingControls;
  /** Closing entries that are in effect, oldest first. */
  private closings: JournalEntry[] = [];

  constructor(
    currency: string | Currency,
    options: DoubleEntryLedgerOptions = {},
  ) {
    this.currency = registeredCode(currency);
    this.controls = frozenControls(options.controls ?? {}, this.currency);
  }

  /**
   * Creates a new account in the chart of accounts.
   */
  createAccount(config: AccountConfig): Account {
    return this.createAccounts([config])[0];
  }

  /** Checks an account and builds it, without adding it. */
  private newAccount(config: AccountConfig): Account {
    if (this.accounts.has(config.id)) {
      throw new DuplicateAccountError(config.id);
    }

    // Validate currency matches ledger
    const accountCurrency = registeredCode(config.currency);
    if (accountCurrency !== this.currency) {
      throw new InvalidArgumentError(
        `Account currency (${accountCurrency}) must match ledger currency (${this.currency})`,
      );
    }

    return new Account(config);
  }

  /**
   * Creates multiple accounts at once (for setting up chart of accounts).
   * If one of them is not valid, none is created.
   */
  createAccounts(configs: AccountConfig[]): Account[] {
    const ids = new Set<string>();
    const accounts = configs.map((config) => {
      const account = this.newAccount(config);
      if (ids.has(account.id)) throw new DuplicateAccountError(account.id);
      ids.add(account.id);
      return account;
    });
    for (const account of accounts) {
      attachToLedger(account);
      this.accounts.set(account.id, account);
    }
    return accounts;
  }

  /**
   * Gets an account by ID.
   */
  getAccount(id: string): Account | undefined {
    return this.accounts.get(id);
  }

  /**
   * Gets an account by ID or throws if not found.
   */
  getAccountOrThrow(id: string): Account {
    const account = this.accounts.get(id);
    if (!account) {
      throw new AccountNotFoundError(id);
    }
    return account;
  }

  /**
   * Gets all accounts, optionally filtered by type.
   */
  getAccounts(filter?: { type?: AccountType; isActive?: boolean }): Account[] {
    let accounts = Array.from(this.accounts.values());

    if (filter?.type) {
      accounts = accounts.filter((a) => a.type === filter.type);
    }
    if (filter?.isActive !== undefined) {
      accounts = accounts.filter((a) => a.isActive === filter.isActive);
    }

    return accounts;
  }

  /**
   * Posts a journal entry to the ledger.
   *
   * The entry must be balanced (total debits = total credits).
   * All account IDs must exist in the chart of accounts and be active.
   *
   * @throws UnbalancedEntryError if debits don't equal credits
   * @throws AccountNotFoundError if any account ID is invalid
   * @throws InvalidArgumentError if there are no lines, an amount is negative,
   * a line is neither a debit nor a credit, an account is inactive, the date is
   * not a valid Date, or the metadata cannot be stored
   * @throws ClosedPeriodError if the date is in a closed period
   * @throws PostingControlError if the posting controls are not met
   */
  post(input: JournalEntryInput): JournalEntry {
    return this.postLines(this.linesFor(input), input.metadata);
  }

  /**
   * Checks an entry the way `post()` does, without posting it. The ledger does
   * not change. Use it to validate a form, or before saving to a database.
   *
   * @returns The totals if `post()` would accept the entry now, or the error it
   * would throw.
   */
  validate(input: JournalEntryInput): JournalEntryValidation {
    try {
      const { totalDebits, totalCredits } = this.checkEntry(
        this.linesFor(input),
        input.metadata,
      );
      return { valid: true, totalDebits, totalCredits };
    } catch (error) {
      return { valid: false, error: error as Error };
    }
  }

  /** Copies the lines, so that what is checked is also what gets posted. */
  private linesFor(input: JournalEntryInput): Readonly<JournalLine>[] {
    const lines = input.lines.map(hashedLine);
    for (const line of lines) {
      const account = this.getAccountOrThrow(line.accountId);
      if (!account.isActive) {
        throw new InvalidArgumentError(
          `Account "${account.id}" is inactive and does not accept new entries`,
        );
      }
    }
    return lines;
  }

  /** Every rule except the active-account check. Changes nothing. */
  private checkEntry(
    lines: ReadonlyArray<Readonly<JournalLine>>,
    input: JournalMetadata,
    purpose: EntryPurpose = {},
  ): {
    metadata: JournalEntry["metadata"];
    totalDebits: Money;
    totalCredits: Money;
  } {
    const closesOrReopens =
      purpose.closesThrough !== undefined || purpose.reopens;
    // A closing without a transfer has no lines
    if (lines.length === 0 && !closesOrReopens) {
      throw new InvalidArgumentError(
        "Journal entry must have at least one line",
      );
    }
    for (const line of lines) {
      if (line.type !== "debit" && line.type !== "credit") {
        throw new InvalidArgumentError(
          `Journal line type must be "debit" or "credit", received "${String(line.type)}"`,
        );
      }
      if (line.amount.isNegative()) {
        throw new InvalidArgumentError(
          "Journal line amount must not be negative. Swap debit and credit instead",
        );
      }
    }

    // Calculate totals
    const totalDebits = lines
      .filter((l) => l.type === "debit")
      .reduce((sum, l) => sum.add(l.amount), Money.zero(this.currency));

    const totalCredits = lines
      .filter((l) => l.type === "credit")
      .reduce((sum, l) => sum.add(l.amount), Money.zero(this.currency));

    // Verify balanced
    if (!totalDebits.equals(totalCredits)) {
      throw new UnbalancedEntryError(totalDebits, totalCredits);
    }

    const metadata = storableCopy({
      ...input,
      date: input.date ?? new Date(),
    });
    // A string would compare as false with every date, and pass any check
    assertDate(metadata.date, "Entry date");
    if (!closesOrReopens) this.assertOpen(metadata.date);
    assertControls(
      this.controls,
      metadata,
      closesOrReopens ? undefined : totalDebits,
    );
    return { metadata, totalDebits, totalCredits };
  }

  /**
   * Posts without the active-account check, so that an entry can still be
   * voided when one of its accounts is inactive.
   */
  private postLines(
    lines: ReadonlyArray<Readonly<JournalLine>>,
    input: JournalMetadata,
    purpose: EntryPurpose = {},
  ): JournalEntry {
    const { voids, closesThrough } = purpose;
    const { metadata } = this.checkEntry(lines, input, purpose);

    // Create the entry
    const previousHash =
      this.journalEntries.length > 0
        ? this.journalEntries[this.journalEntries.length - 1].hash
        : null;

    const entryContent = {
      id: randomId(),
      entryNumber: this.nextEntryNumber,
      lines: Object.freeze(lines),
      metadata,
      createdAt: readonlyDate(new Date()),
      previousHash,
      isPosted: true,
      isVoided: false,
      ...(voids === undefined ? {} : { voids }),
      ...(closesThrough === undefined
        ? {}
        : { closesThrough: readonlyDate(closesThrough) }),
    };

    const hash = journalEntryHashSync(entryContent);

    const entry: JournalEntry = Object.freeze({
      ...entryContent,
      hash,
      hashVersion: LEDGER_HASH_VERSION,
    });

    // Post to accounts
    for (const line of lines) {
      postToAccount(this.accounts.get(line.accountId)!, line.type, line.amount);
    }

    this.journalEntries.push(entry);
    this.nextEntryNumber++;

    return entry;
  }

  /**
   * Voids a journal entry by creating a reversing entry.
   *
   * The original entry is marked as voided, and a new entry is created
   * with all debits and credits reversed.
   *
   * @param entryId - ID of the entry to void
   * @param reason - Reason for voiding
   * @param options - Date and author of the reversing entry. The date defaults
   * to now, or to the date of the entry if that is later.
   * @throws ClosedPeriodError if the reversal is dated in a closed period. An
   * entry from a closed period can be voided, but the reversal belongs to a
   * period that is still open.
   */
  void(
    entryId: string,
    reason: string,
    options: VoidOptions = {},
  ): JournalEntry {
    const original = this.journalEntries.find((e) => e.id === entryId);
    if (
      original?.closesThrough ||
      this.journalEntries.some(
        (e) => e.closesThrough && e.id === original?.voids,
      )
    ) {
      throw new InvalidArgumentError(
        "A period closing cannot be voided. Use reopenPeriod() or closePeriod()",
      );
    }
    let { date } = options;
    if (date !== undefined) assertDate(date, "Date of the reversal");
    if (original && (date ?? new Date()) < entryDate(original)) {
      if (date !== undefined) {
        throw new InvalidArgumentError(
          "A reversal cannot be dated before the entry it reverses",
        );
      }
      // Reversed today, an entry for next month would show up as negative until then
      date = entryDate(original);
    }
    return this.reverse(entryId, reason, { ...options, date });
  }

  private reverse(
    entryId: string,
    reason: string,
    { date, createdBy, approvedBy }: VoidOptions,
    reopens = false,
  ): JournalEntry {
    const originalIndex = this.journalEntries.findIndex(
      (e) => e.id === entryId,
    );
    if (originalIndex === -1) {
      throw new InvalidArgumentError(`Journal entry not found: ${entryId}`);
    }

    const original = this.journalEntries[originalIndex];
    if (original.isVoided) {
      throw new InvalidArgumentError(
        `Journal entry ${entryId} is already voided`,
      );
    }

    // Create reversing entry (swap debits and credits)
    const reversingLines = original.lines.map((line) =>
      hashedLine({
        accountId: line.accountId,
        amount: line.amount,
        type: line.type === "debit" ? "credit" : "debit",
        memo: `Reversal: ${line.memo ?? ""}`.trim(),
      }),
    );

    // The hash of the reversing entry covers the ID of the entry it voids
    const reversingEntry = this.postLines(
      reversingLines,
      {
        description: `VOID: ${original.metadata.description} - ${reason}`,
        reference: original.metadata.reference,
        tags: [...(original.metadata.tags ?? []), "void", "reversal"],
        date,
        ...(createdBy === undefined ? {} : { createdBy }),
        ...(approvedBy === undefined ? {} : { approvedBy }),
      },
      { voids: entryId, reopens },
    );

    // Mark original as voided (create new frozen object)
    const voidedOriginal: JournalEntry = Object.freeze({
      ...original,
      isVoided: true,
      voidedBy: reversingEntry.id,
    });

    // Update in place (the array slot)
    this.journalEntries[originalIndex] = voidedOriginal;

    return reversingEntry;
  }

  /**
   * The last moment of the closed periods, or undefined if none is closed.
   * Nothing can be posted with a date up to then.
   */
  getClosedThrough(): Date | undefined {
    return this.closings[this.closings.length - 1]?.closesThrough;
  }

  /**
   * Closes a period. From then on no entry can be dated in it.
   *
   * The closing is an entry in the journal, so the hash chain covers it. With
   * `retainedEarningsAccount` it also moves the net income to that account and
   * resets every revenue and expense account to zero. Do that at the end of the
   * fiscal year.
   *
   * @throws InvalidArgumentError if the period is in the future or already
   * closed, or the account is not an active equity account
   */
  closePeriod(options: ClosePeriodOptions): JournalEntry {
    const { retainedEarningsAccount, createdBy, approvedBy } = options;
    assertDate(options.through, "through");
    const through = readonlyDate(options.through);
    if (through > new Date()) {
      throw new InvalidArgumentError("Cannot close a period in the future");
    }
    const closed = this.getClosedThrough();
    // The year can still be closed after its last month was locked
    if (
      closed &&
      (retainedEarningsAccount === undefined
        ? through <= closed
        : through < closed)
    ) {
      throw new InvalidArgumentError(
        `The books are already closed through ${closed.toISOString()}`,
      );
    }

    const lines =
      retainedEarningsAccount === undefined
        ? []
        : this.closingLines(through, retainedEarningsAccount);
    const entry = this.postLines(
      lines,
      {
        description: `Close period through ${through.toISOString()}`,
        tags: ["closing"],
        date: through,
        ...(createdBy === undefined ? {} : { createdBy }),
        ...(approvedBy === undefined ? {} : { approvedBy }),
      },
      { closesThrough: through },
    );
    this.closings.push(entry);
    return entry;
  }

  /**
   * Reopens the period that was closed last, by reversing its closing entry.
   * Both entries stay in the journal.
   *
   * @throws InvalidArgumentError if no period is closed
   */
  reopenPeriod(reason: string, author: EntryAuthor = {}): JournalEntry {
    const closing = this.closings[this.closings.length - 1];
    if (!closing) {
      throw new InvalidArgumentError("No period is closed");
    }
    const { createdBy, approvedBy } = author;
    const reversal = this.reverse(
      closing.id,
      reason,
      { date: closing.closesThrough, createdBy, approvedBy },
      true,
    );
    this.closings.pop();
    return reversal;
  }

  private assertOpen(date: Date): void {
    const closed = this.getClosedThrough();
    if (closed && date <= closed) throw new ClosedPeriodError(date, closed);
  }

  /** Lines that move every revenue and expense balance to one account. */
  private closingLines(through: Date, targetId: string): JournalLine[] {
    const target = this.getAccountOrThrow(targetId);
    if (target.type !== "equity" || !target.isActive) {
      throw new InvalidArgumentError(
        `"${targetId}" must be an active equity account`,
      );
    }

    const net = netCredits(this.journalEntries, (e) => entryDate(e) <= through);
    const lines: JournalLine[] = [];
    const add = (accountId: string, credit: bigint) => {
      if (credit === 0n) return;
      lines.push(
        hashedLine({
          accountId,
          amount: Money.fromMinor(
            credit < 0n ? -credit : credit,
            this.currency,
          ),
          type: credit < 0n ? "debit" : "credit",
        }),
      );
    };
    let income = 0n;
    for (const { id, type } of this.accounts.values()) {
      if (!isTemporary(type)) continue;
      const balance = net.get(id) ?? 0n;
      add(id, -balance);
      income += balance;
    }
    add(targetId, income);
    return lines;
  }

  /**
   * Income statement: revenue, expenses and net income for a period. Closing
   * entries are left out, so a closed year still reports its income.
   */
  getIncomeStatement(period: ReportingPeriod): IncomeStatementReport {
    return incomeStatement(this.books(), period);
  }

  /**
   * Balance sheet: assets, liabilities and equity at a moment. Income that has
   * not been closed yet is part of equity, as `currentEarnings`.
   */
  getBalanceSheet(asOf: Date = new Date()): BalanceSheetReport {
    return balanceSheet(this.books(), asOf);
  }

  /**
   * Balance sheet with current and non-current assets and liabilities.
   *
   * @throws InvalidArgumentError if an asset or liability account with a
   * balance has no term, or if a current portion exceeds the balance
   */
  getClassifiedBalanceSheet(
    options: ClassifiedBalanceSheetOptions,
  ): ClassifiedBalanceSheetReport {
    return classifiedBalanceSheet(this.books(), options);
  }

  /**
   * Statement of cash flows for a period. It has the operating cash flow by the
   * direct and the indirect method, and the investing and financing
   * transactions that involved no cash.
   *
   * @throws InvalidArgumentError if an asset or liability account that changed
   * in the period has no activity, or if an entry does not show which activity
   * its cash belongs to
   */
  getCashFlowStatement(options: CashFlowOptions): CashFlowReport {
    return cashFlowStatement(this.books(), options);
  }

  /** Statement of changes in equity for a period. */
  getEquityStatement(period: ReportingPeriod): EquityReport {
    return equityStatement(this.books(), period);
  }

  private books(): Books {
    return {
      accounts: [...this.accounts.values()],
      entries: this.journalEntries,
      currency: this.currency,
    };
  }

  /**
   * Queries journal entries with various filters.
   *
   * A voided entry is left out unless `includeVoided` is set, but the entry
   * that reverses it is always returned. Set `includeVoided` when adding up
   * amounts, so that both sides of a void are counted.
   */
  query(options: JournalQueryOptions = {}): JournalEntry[] {
    let entries = [...this.journalEntries];

    // Filter voided entries (excluded by default)
    if (!options.includeVoided) {
      entries = entries.filter((e) => !e.isVoided);
    }

    // Filter by date range
    if (options.fromDate) {
      entries = entries.filter(
        (e) =>
          (e.metadata.date ?? e.createdAt) >= (options.fromDate ?? new Date(0)),
      );
    }
    if (options.toDate) {
      entries = entries.filter(
        (e) =>
          (e.metadata.date ?? e.createdAt) <=
          (options.toDate ?? new Date(8640000000000000)),
      );
    }

    // Filter by account
    if (options.accountId) {
      entries = entries.filter((e) =>
        e.lines.some((l) => l.accountId === options.accountId),
      );
    }

    // Filter by reference
    if (options.reference) {
      entries = entries.filter(
        (e) => e.metadata.reference === options.reference,
      );
    }

    // Filter by tags
    if (options.tags && options.tags.length > 0) {
      entries = entries.filter((e) =>
        options.tags!.some((tag) => e.metadata.tags?.includes(tag)),
      );
    }

    // Pagination
    if (options.offset) {
      entries = entries.slice(options.offset);
    }
    if (options.limit !== undefined) {
      entries = entries.slice(0, options.limit);
    }

    return entries;
  }

  /**
   * Gets the account balance history for a specific account.
   *
   * Voided entries are listed along with the entries that reverse them, so the
   * last running balance always equals the account balance.
   */
  getAccountHistory(accountId: string): AccountHistoryEntry[] {
    const account = this.getAccountOrThrow(accountId);
    const history: AccountHistoryEntry[] = [];

    let runningDebits = Money.zero(this.currency);
    let runningCredits = Money.zero(this.currency);

    for (const entry of this.journalEntries) {
      for (const line of entry.lines) {
        if (line.accountId === accountId) {
          if (line.type === "debit") {
            runningDebits = runningDebits.add(line.amount);
          } else {
            runningCredits = runningCredits.add(line.amount);
          }

          const runningBalance = account.increasesWithDebit()
            ? runningDebits.subtract(runningCredits)
            : runningCredits.subtract(runningDebits);

          history.push({
            entry,
            line: line as JournalLine,
            runningBalance,
          });
        }
      }
    }

    return history;
  }

  /**
   * Generates a trial balance report.
   *
   * A trial balance lists all accounts with their debit or credit balances.
   * In a properly maintained ledger, total debits must equal total credits.
   *
   * @param asOf - Only count entries dated on or before this moment. The entry
   * date is `metadata.date`. Without it, every posted entry counts.
   */
  getTrialBalance(asOf?: Date): TrialBalance {
    if (asOf !== undefined) assertDate(asOf, "asOf");
    const totals = asOf ? this.journalTotals(asOf) : undefined;
    const entries: TrialBalanceEntry[] = [];
    let totalDebits = Money.zero(this.currency);
    let totalCredits = Money.zero(this.currency);

    for (const account of this.accounts.values()) {
      const classification = account.getClassification();
      let balance = account.getBalance();
      if (totals) {
        const { debits, credits } = totals.get(account.id)!;
        balance = account.increasesWithDebit()
          ? debits.subtract(credits)
          : credits.subtract(debits);
      }

      let debitBalance = Money.zero(this.currency);
      let creditBalance = Money.zero(this.currency);

      // Place balance on appropriate side
      if (balance.isPositive()) {
        if (classification.normalBalance === "debit") {
          debitBalance = balance;
          totalDebits = totalDebits.add(balance);
        } else {
          creditBalance = balance;
          totalCredits = totalCredits.add(balance);
        }
      } else if (balance.isNegative()) {
        // Contra balance - put on opposite side
        const absBalance = balance.abs();
        if (classification.normalBalance === "debit") {
          creditBalance = absBalance;
          totalCredits = totalCredits.add(absBalance);
        } else {
          debitBalance = absBalance;
          totalDebits = totalDebits.add(absBalance);
        }
      }

      // Only include accounts with activity
      if (!debitBalance.isZero() || !creditBalance.isZero()) {
        entries.push({
          accountId: account.id,
          accountName: account.name,
          accountType: account.type,
          debitBalance,
          creditBalance,
        });
      }
    }

    return {
      asOf: asOf ?? new Date(),
      entries,
      totalDebits,
      totalCredits,
      isBalanced: totalDebits.equals(totalCredits),
      currency: this.currency,
    };
  }

  /**
   * Gets all journal entries (read-only).
   */
  getJournalEntries(): ReadonlyArray<JournalEntry> {
    return Object.freeze([...this.journalEntries]);
  }

  /**
   * Verifies the hash chain, the entry numbers, that every account balance
   * follows from the journal, and that nothing was posted to a closed period.
   *
   * Voided entries are hashed as they were when posted, because the void
   * fields are added later. Those fields are checked separately: a voided entry
   * and the entry that reverses it have to point at each other, and the hash of
   * the reversing entry covers its side.
   *
   * Someone who can rewrite the whole ledger can also recompute every hash, or
   * cut off the newest entries. To detect that, keep the `checksum` of a
   * snapshot somewhere they cannot write, and compare.
   */
  verify(): boolean {
    for (let i = 0; i < this.journalEntries.length; i++) {
      const entry = this.journalEntries[i];
      const previousEntry = i > 0 ? this.journalEntries[i - 1] : null;

      // Check previous hash pointer
      if (previousEntry) {
        if (entry.previousHash !== previousEntry.hash) return false;
      } else {
        if (entry.previousHash !== null) return false;
      }

      // Check integrity of current entry
      // Reconstruct content as it was when the hash was originally calculated
      // (before any post-creation modifications like voiding)
      const content = {
        id: entry.id,
        entryNumber: entry.entryNumber,
        lines: entry.lines,
        metadata: entry.metadata,
        createdAt: entry.createdAt,
        previousHash: entry.previousHash,
        isPosted: true, // Always true at creation time
        // Void flags are written after the hash. The hashed value is always false.
        isVoided: false,
      };

      const calculatedHash =
        entry.hashVersion === LEDGER_HASH_VERSION
          ? journalEntryHashSync({
              ...content,
              voids: entry.voids,
              closesThrough: entry.closesThrough,
            })
          : generateHashSync(content);
      if (entry.hash !== calculatedHash) return false;
      // Hashed as true above, so a changed value has to be caught here
      if (entry.isPosted !== true) return false;
    }
    return (
      this.voidLinksMatch() &&
      this.entryNumbersMatch() &&
      this.accountTotalsMatchJournal() &&
      this.closingsMatchJournal()
    );
  }

  private closingsMatchJournal(): boolean {
    const closings = this.replayClosings();
    return (
      closings !== undefined &&
      closings.length === this.closings.length &&
      closings.every(({ id }, i) => id === this.closings[i].id)
    );
  }

  /**
   * Follows the closings and reopenings through the journal. Returns those that
   * are in effect, or undefined if an entry breaks the rules.
   */
  private replayClosings(): JournalEntry[] | undefined {
    const closingIds = new Set<string>();
    const open: JournalEntry[] = [];
    for (const entry of this.journalEntries) {
      const last = open[open.length - 1];
      const date = entryDate(entry);
      if (entry.closesThrough) {
        // The hash of older entries does not cover this field
        if (entry.hashVersion !== LEDGER_HASH_VERSION) return undefined;
        if (date.getTime() !== entry.closesThrough.getTime()) return undefined;
        if (last && date < last.closesThrough!) return undefined;
        closingIds.add(entry.id);
        open.push(entry);
      } else if (entry.voids !== undefined && closingIds.has(entry.voids)) {
        if (last?.id !== entry.voids) return undefined;
        open.pop();
      } else if (last && date <= last.closesThrough!) {
        return undefined;
      }
    }
    return open;
  }

  private voidLinksMatch(): boolean {
    const byId = new Map(this.journalEntries.map((entry) => [entry.id, entry]));
    return this.journalEntries.every((entry) => {
      if (entry.isVoided !== (entry.voidedBy !== undefined)) return false;
      if (
        entry.voidedBy !== undefined &&
        byId.get(entry.voidedBy)?.voids !== entry.id
      ) {
        return false;
      }
      return (
        entry.voids === undefined ||
        byId.get(entry.voids)?.voidedBy === entry.id
      );
    });
  }

  /**
   * Creates a snapshot for backup/restore.
   */
  snapshot(): DoubleEntrySnapshot {
    const accounts = Array.from(this.accounts.values()).map((account) => ({
      id: account.id,
      name: account.name,
      type: account.type,
      currency: account.currency,
      description: account.description,
      parentId: account.parentId,
      accountNumber: account.accountNumber,
      isActive: account.isActive,
      metadata: { ...account.metadata },
      debits: JSON.stringify(account.getTotalDebits().toJSON()),
      credits: JSON.stringify(account.getTotalCredits().toJSON()),
    }));

    return {
      version: SNAPSHOT_VERSION,
      accounts,
      journalEntries: [...this.journalEntries],
      nextEntryNumber: this.nextEntryNumber,
      currency: this.currency,
      createdAt: new Date(),
      checksum:
        this.journalEntries.length === 0
          ? emptyLedgerChecksumSync()
          : this.journalEntries[this.journalEntries.length - 1].hash,
    };
  }

  /** Entries are numbered from 1 without gaps, and the next number follows on. */
  private entryNumbersMatch(): boolean {
    return (
      this.nextEntryNumber === this.journalEntries.length + 1 &&
      this.journalEntries.every((entry, i) => entry.entryNumber === i + 1)
    );
  }

  /**
   * Restores from a snapshot.
   *
   * Accepts the object returned by `snapshot()`, or that object after
   * `JSON.stringify` and `JSON.parse`.
   *
   * @throws {MonetraError} If the hash chain, entry numbers, or account totals do not
   * match. The `checksum` field is not checked.
   *
   * @param options - Posting controls. A snapshot does not contain them.
   */
  static fromSnapshot(
    snapshot: DoubleEntrySnapshot,
    options: DoubleEntryLedgerOptions = {},
  ): DoubleEntryLedger {
    const ledger = new DoubleEntryLedger(snapshot.currency, options);

    // Restore accounts
    for (const accountData of snapshot.accounts) {
      // createAccount rejects a duplicate ID and a foreign currency
      const account = ledger.createAccount({
        id: accountData.id,
        name: accountData.name,
        type: accountData.type as AccountType,
        currency: accountData.currency,
        description: accountData.description,
        parentId: accountData.parentId,
        accountNumber: accountData.accountNumber,
        isActive: accountData.isActive,
        metadata: accountData.metadata,
      });

      // Restore balances directly (skip normal posting)
      const debits = reviveMoney(JSON.parse(accountData.debits));
      const credits = reviveMoney(JSON.parse(accountData.credits));

      postToAccount(account, "debit", debits);
      postToAccount(account, "credit", credits);
    }

    // Restore journal entries
    ledger.journalEntries = snapshot.journalEntries.map((entry) =>
      Object.freeze({
        id: entry.id,
        entryNumber: entry.entryNumber,
        lines: Object.freeze(
          entry.lines.map((line) => {
            const revived = { ...line, amount: reviveMoney(line.amount) };
            // Lines hashed as JSON depend on every key and on the key order
            return entry.hashVersion === LEDGER_HASH_VERSION
              ? hashedLine(revived)
              : Object.freeze(revived);
          }),
        ),
        metadata: reviveMetadata(entry.metadata, "date", entry.hashVersion),
        createdAt: reviveDate(entry.createdAt),
        previousHash: entry.previousHash,
        isPosted: entry.isPosted,
        isVoided: entry.isVoided,
        hash: entry.hash,
        ...(entry.hashVersion === undefined
          ? {}
          : { hashVersion: entry.hashVersion }),
        ...(entry.voidedBy === undefined ? {} : { voidedBy: entry.voidedBy }),
        ...(entry.voids === undefined ? {} : { voids: entry.voids }),
        ...(entry.closesThrough === undefined
          ? {}
          : { closesThrough: reviveDate(entry.closesThrough) }),
      }),
    );
    ledger.nextEntryNumber = snapshot.nextEntryNumber;
    ledger.closings = ledger.replayClosings() ?? [];

    if (!ledger.verify()) {
      throw new MonetraError(
        "Ledger snapshot integrity check failed",
        MonetraErrorCode.LEDGER_INTEGRITY,
      );
    }

    return ledger;
  }

  /**
   * Debit and credit totals per account, added up from the journal lines.
   *
   * @param asOf - Skip entries dated after this moment.
   * @throws AccountNotFoundError if a line names an unknown account
   */
  private journalTotals(
    asOf?: Date,
  ): Map<string, { debits: Money; credits: Money }> {
    const zero = Money.zero(this.currency);
    const totals = new Map<string, { debits: Money; credits: Money }>();
    for (const id of this.accounts.keys()) {
      totals.set(id, { debits: zero, credits: zero });
    }

    for (const entry of this.journalEntries) {
      if (asOf && entryDate(entry) > asOf) continue;
      for (const line of entry.lines) {
        const total = totals.get(line.accountId);
        if (!total) throw new AccountNotFoundError(line.accountId);
        if (line.type === "debit") {
          total.debits = total.debits.add(line.amount);
        } else {
          total.credits = total.credits.add(line.amount);
        }
      }
    }
    return totals;
  }

  /**
   * Stored debit and credit totals must equal the journal lines.
   */
  private accountTotalsMatchJournal(): boolean {
    const known = this.journalEntries.every((entry) =>
      entry.lines.every(
        (line) =>
          this.accounts.has(line.accountId) &&
          (line.type === "debit" || line.type === "credit"),
      ),
    );
    if (!known) return false;

    const totals = this.journalTotals();
    return Array.from(this.accounts.values()).every((account) => {
      const { debits, credits } = totals.get(account.id)!;
      return (
        account.getTotalDebits().equals(debits) &&
        account.getTotalCredits().equals(credits)
      );
    });
  }

  /**
   * Gets the ledger currency.
   */
  getCurrency(): string {
    return this.currency;
  }

  /**
   * Gets summary statistics about the ledger.
   */
  getSummary(): {
    accountCount: number;
    entryCount: number;
    currency: string;
    isBalanced: boolean;
  } {
    const trialBalance = this.getTrialBalance();
    return {
      accountCount: this.accounts.size,
      entryCount: this.journalEntries.length,
      currency: this.currency,
      isBalanced: trialBalance.isBalanced,
    };
  }
}

/**
 * Common chart of accounts templates for SMB use cases.
 */
export const ChartOfAccountsTemplates = {
  /**
   * Basic template for a small business.
   */
  smallBusiness: (currency: string): AccountConfig[] => [
    // Assets (1000s)
    {
      id: "cash",
      name: "Cash",
      type: "asset",
      currency,
      accountNumber: "1000",
    },
    {
      id: "bank",
      name: "Bank Account",
      type: "asset",
      currency,
      accountNumber: "1010",
    },
    {
      id: "accounts-receivable",
      name: "Accounts Receivable",
      type: "asset",
      currency,
      accountNumber: "1200",
    },
    {
      id: "inventory",
      name: "Inventory",
      type: "asset",
      currency,
      accountNumber: "1400",
    },
    {
      id: "prepaid-expenses",
      name: "Prepaid Expenses",
      type: "asset",
      currency,
      accountNumber: "1500",
    },
    {
      id: "equipment",
      name: "Equipment",
      type: "asset",
      currency,
      accountNumber: "1600",
    },
    {
      id: "accumulated-depreciation",
      name: "Accumulated Depreciation",
      type: "contra-asset",
      currency,
      accountNumber: "1650",
    },

    // Liabilities (2000s)
    {
      id: "accounts-payable",
      name: "Accounts Payable",
      type: "liability",
      currency,
      accountNumber: "2000",
    },
    {
      id: "credit-cards",
      name: "Credit Cards Payable",
      type: "liability",
      currency,
      accountNumber: "2100",
    },
    {
      id: "payroll-liabilities",
      name: "Payroll Liabilities",
      type: "liability",
      currency,
      accountNumber: "2200",
    },
    {
      id: "sales-tax-payable",
      name: "Sales Tax Payable",
      type: "liability",
      currency,
      accountNumber: "2300",
    },
    {
      id: "loans-payable",
      name: "Loans Payable",
      type: "liability",
      currency,
      accountNumber: "2500",
    },

    // Equity (3000s)
    {
      id: "owner-equity",
      name: "Owner's Equity",
      type: "equity",
      currency,
      accountNumber: "3000",
    },
    {
      id: "retained-earnings",
      name: "Retained Earnings",
      type: "equity",
      currency,
      accountNumber: "3200",
    },
    {
      id: "owner-draws",
      name: "Owner's Draws",
      type: "contra-equity",
      currency,
      accountNumber: "3300",
    },

    // Revenue (4000s)
    {
      id: "sales-revenue",
      name: "Sales Revenue",
      type: "revenue",
      currency,
      accountNumber: "4000",
    },
    {
      id: "service-revenue",
      name: "Service Revenue",
      type: "revenue",
      currency,
      accountNumber: "4100",
    },
    {
      id: "other-income",
      name: "Other Income",
      type: "revenue",
      currency,
      accountNumber: "4900",
    },
    {
      id: "sales-discounts",
      name: "Sales Discounts",
      type: "contra-revenue",
      currency,
      accountNumber: "4010",
    },
    {
      id: "sales-returns",
      name: "Sales Returns",
      type: "contra-revenue",
      currency,
      accountNumber: "4020",
    },

    // Expenses (5000s-6000s)
    {
      id: "cost-of-goods-sold",
      name: "Cost of Goods Sold",
      type: "expense",
      currency,
      accountNumber: "5000",
    },
    {
      id: "wages-expense",
      name: "Wages Expense",
      type: "expense",
      currency,
      accountNumber: "6000",
    },
    {
      id: "rent-expense",
      name: "Rent Expense",
      type: "expense",
      currency,
      accountNumber: "6100",
    },
    {
      id: "utilities-expense",
      name: "Utilities Expense",
      type: "expense",
      currency,
      accountNumber: "6200",
    },
    {
      id: "office-supplies",
      name: "Office Supplies",
      type: "expense",
      currency,
      accountNumber: "6300",
    },
    {
      id: "insurance-expense",
      name: "Insurance Expense",
      type: "expense",
      currency,
      accountNumber: "6400",
    },
    {
      id: "depreciation-expense",
      name: "Depreciation Expense",
      type: "expense",
      currency,
      accountNumber: "6500",
    },
    {
      id: "bank-fees",
      name: "Bank Fees",
      type: "expense",
      currency,
      accountNumber: "6600",
    },
    {
      id: "professional-services",
      name: "Professional Services",
      type: "expense",
      currency,
      accountNumber: "6700",
    },
    {
      id: "marketing-expense",
      name: "Marketing & Advertising",
      type: "expense",
      currency,
      accountNumber: "6800",
    },
  ],

  /**
   * E-commerce specific accounts.
   */
  ecommerce: (currency: string): AccountConfig[] => [
    ...ChartOfAccountsTemplates.smallBusiness(currency),
    {
      id: "stripe-clearing",
      name: "Stripe Clearing",
      type: "asset",
      currency,
      accountNumber: "1020",
    },
    {
      id: "paypal-clearing",
      name: "PayPal Clearing",
      type: "asset",
      currency,
      accountNumber: "1021",
    },
    {
      id: "shipping-income",
      name: "Shipping Income",
      type: "revenue",
      currency,
      accountNumber: "4200",
    },
    {
      id: "payment-processing-fees",
      name: "Payment Processing Fees",
      type: "expense",
      currency,
      accountNumber: "5100",
    },
    {
      id: "shipping-expense",
      name: "Shipping Expense",
      type: "expense",
      currency,
      accountNumber: "5200",
    },
    {
      id: "refunds-expense",
      name: "Refunds Expense",
      type: "expense",
      currency,
      accountNumber: "5300",
    },
  ],

  /**
   * SaaS/Subscription business accounts.
   */
  saas: (currency: string): AccountConfig[] => [
    ...ChartOfAccountsTemplates.smallBusiness(currency),
    {
      id: "deferred-revenue",
      name: "Deferred Revenue",
      type: "liability",
      currency,
      accountNumber: "2400",
    },
    {
      id: "subscription-revenue",
      name: "Subscription Revenue",
      type: "revenue",
      currency,
      accountNumber: "4000",
    },
    {
      id: "usage-revenue",
      name: "Usage Revenue",
      type: "revenue",
      currency,
      accountNumber: "4100",
    },
    {
      id: "hosting-costs",
      name: "Hosting & Infrastructure",
      type: "expense",
      currency,
      accountNumber: "5100",
    },
    {
      id: "customer-success",
      name: "Customer Success",
      type: "expense",
      currency,
      accountNumber: "6900",
    },
  ],
};
