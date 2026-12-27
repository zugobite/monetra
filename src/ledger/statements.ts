import { InvalidArgumentError } from "../errors/InvalidArgumentError";
import { Money } from "../money/Money";
import { Account, AccountType } from "./Account";
import { JournalEntry, JournalLine } from "./JournalEntry";

/** One account in a financial statement. */
export interface StatementLine {
  accountId: string;
  accountName: string;
  accountType: AccountType;
  /** Contra accounts are negative, because they reduce their section. */
  amount: Money;
}

/** A group of accounts and their sum. */
export interface StatementSection {
  lines: StatementLine[];
  total: Money;
}

/** First and last moment of a reporting period. Both are included. */
export interface ReportingPeriod {
  from: Date;
  to: Date;
}

/** Revenue, expenses and net income for a period. */
export interface IncomeStatementReport extends ReportingPeriod {
  revenue: StatementSection;
  expenses: StatementSection;
  /** Negative for a loss. */
  netIncome: Money;
  currency: string;
}

/** Assets, liabilities and equity at a moment. */
export interface BalanceSheetReport {
  asOf: Date;
  assets: StatementSection;
  liabilities: StatementSection;
  /** Equity accounts. The total leaves out `currentEarnings`. */
  equity: StatementSection;
  /** Net income that has not been closed to an equity account yet. */
  currentEarnings: Money;
  /** Equity accounts plus current earnings. */
  totalEquity: Money;
  totalLiabilitiesAndEquity: Money;
  /** Whether assets equal liabilities plus equity. */
  isBalanced: boolean;
  currency: string;
}

/**
 * When an asset turns into cash, or a liability falls due. Current is within a
 * year, or within the operating cycle if that is longer. For an account that is
 * partly current, such as a loan paid off in installments, give that part.
 */
export type BalanceTerm = "current" | "non-current" | { currentPortion: Money };

export interface ClassifiedBalanceSheetOptions {
  /** Defaults to now. */
  asOf?: Date;
  /** The term of every asset and liability account that has a balance. */
  terms: Record<string, BalanceTerm>;
}

/** A balance sheet with assets and liabilities split by term. */
export interface ClassifiedBalanceSheetReport extends BalanceSheetReport {
  currentAssets: StatementSection;
  nonCurrentAssets: StatementSection;
  currentLiabilities: StatementSection;
  nonCurrentLiabilities: StatementSection;
  /** Current assets minus current liabilities. */
  workingCapital: Money;
}

export type CashFlowActivity = "operating" | "investing" | "financing";

export interface CashFlowOptions extends ReportingPeriod {
  /** Asset accounts that hold cash or cash equivalents. */
  cashAccounts: string[];
  /**
   * The activity of the accounts that are not cash. Income statement accounts
   * default to operating, and equity accounts to financing. Asset and liability
   * accounts have no default.
   */
  activities?: Record<string, CashFlowActivity>;
}

/**
 * The indirect method: how net income leads to the cash flow from operating
 * activities.
 */
export interface OperatingReconciliation {
  netIncome: Money;
  /**
   * Income and expenses without an operating cash flow, taken out again.
   * Depreciation is positive, and a gain on the sale of equipment negative.
   */
  adjustments: StatementSection;
  /**
   * Changes in operating assets and liabilities, by their effect on cash. A
   * higher receivable is negative, and a higher payable positive.
   */
  workingCapital: StatementSection;
  /** Always equals the total of `operating`. */
  total: Money;
}

/** Cash movements by activity. */
export interface CashFlowReport extends ReportingPeriod {
  /** The direct method: receipts and payments by account. */
  operating: StatementSection;
  /** The same total by the indirect method. */
  reconciliation: OperatingReconciliation;
  investing: StatementSection;
  financing: StatementSection;
  netChange: Money;
  openingCash: Money;
  closingCash: Money;
  /**
   * Entries that changed investing or financing accounts without any cash, such
   * as equipment bought with a loan. These have to be disclosed. The list can
   * include reclassifications, which do not.
   */
  nonCashTransactions: JournalEntry[];
  currency: string;
}

/** Movement of one equity account during a period. */
export interface EquityReportLine {
  accountId: string;
  accountName: string;
  accountType: AccountType;
  opening: Money;
  /** Contributions, distributions and other direct changes. */
  changes: Money;
  /** Net income received from closing entries. */
  transferredEarnings: Money;
  closing: Money;
}

/** Changes in equity for a period. */
export interface EquityReport extends ReportingPeriod {
  lines: EquityReportLine[];
  /** Total equity before the period, unclosed earnings included. */
  opening: Money;
  netIncome: Money;
  /** Sum of the direct changes of all equity accounts. */
  changes: Money;
  /** Total equity at the end: opening, plus net income, plus changes. */
  closing: Money;
  currency: string;
}

/** What the statements are calculated from. */
export interface Books {
  accounts: ReadonlyArray<Account>;
  entries: ReadonlyArray<JournalEntry>;
  currency: string;
}

type Section = "asset" | "liability" | "equity" | "revenue" | "expense";

/** Section of an account type. A contra account belongs with its counterpart. */
function sectionOf(type: AccountType): Section {
  return type.replace("contra-", "") as Section;
}

/** Whether closing entries reset this type of account. */
export function isTemporary(type: AccountType): boolean {
  const section = sectionOf(type);
  return section === "revenue" || section === "expense";
}

/** The date an entry counts for. */
export function entryDate(entry: JournalEntry): Date {
  return entry.metadata.date ?? entry.createdAt;
}

/** Credits minus debits of one line, in minor units. */
function signed(line: Readonly<JournalLine>): bigint {
  return line.type === "credit" ? line.amount.minor : -line.amount.minor;
}

/** Credits minus debits per account, for the entries that pass the filter. */
export function netCredits(
  entries: ReadonlyArray<JournalEntry>,
  include: (entry: JournalEntry) => boolean,
): Map<string, bigint> {
  const totals = new Map<string, bigint>();
  for (const entry of entries) {
    if (!include(entry)) continue;
    for (const line of entry.lines) {
      addTo(totals, line.accountId, signed(line));
    }
  }
  return totals;
}

/** Closing entries, and the entries that reverse them. */
function closingIds(entries: ReadonlyArray<JournalEntry>): Set<string> {
  const ids = new Set<string>();
  for (const { id, closesThrough, voids } of entries) {
    if (closesThrough || (voids !== undefined && ids.has(voids))) ids.add(id);
  }
  return ids;
}

export function assertDate(date: unknown, name: string): asserts date is Date {
  if (!(date instanceof Date) || Number.isNaN(date.getTime())) {
    throw new InvalidArgumentError(`${name} must be a valid Date`);
  }
}

function assertPeriod({ from, to }: ReportingPeriod): void {
  assertDate(from, "from");
  assertDate(to, "to");
  if (from > to) {
    throw new InvalidArgumentError("from must not be after to");
  }
}

/**
 * The accounts of one section with their amounts, without zero balances.
 * Assets and expenses grow with debits, everything else with credits.
 */
function section(
  books: Books,
  net: Map<string, bigint>,
  name: Section,
): StatementSection {
  const sign = name === "asset" || name === "expense" ? -1n : 1n;
  let total = 0n;
  const lines: StatementLine[] = [];
  for (const account of books.accounts) {
    const amount = sign * (net.get(account.id) ?? 0n);
    if (sectionOf(account.type) !== name || amount === 0n) continue;
    total += amount;
    lines.push({
      accountId: account.id,
      accountName: account.name,
      accountType: account.type,
      amount: Money.fromMinor(amount, books.currency),
    });
  }
  return { lines, total: Money.fromMinor(total, books.currency) };
}

/** Credits minus debits of all revenue and expense accounts. */
function earnings(books: Books, net: Map<string, bigint>): bigint {
  return books.accounts.reduce(
    (sum, { id, type }) =>
      isTemporary(type) ? sum + (net.get(id) ?? 0n) : sum,
    0n,
  );
}

export function incomeStatement(
  books: Books,
  period: ReportingPeriod,
): IncomeStatementReport {
  assertPeriod(period);
  const { from, to } = period;
  const closings = closingIds(books.entries);
  const net = netCredits(books.entries, (entry) => {
    const date = entryDate(entry);
    return date >= from && date <= to && !closings.has(entry.id);
  });
  const revenue = section(books, net, "revenue");
  const expenses = section(books, net, "expense");
  return {
    from,
    to,
    revenue,
    expenses,
    netIncome: revenue.total.subtract(expenses.total),
    currency: books.currency,
  };
}

export function balanceSheet(books: Books, asOf: Date): BalanceSheetReport {
  assertDate(asOf, "asOf");
  const net = netCredits(books.entries, (entry) => entryDate(entry) <= asOf);
  const assets = section(books, net, "asset");
  const liabilities = section(books, net, "liability");
  const equity = section(books, net, "equity");
  const currentEarnings = Money.fromMinor(earnings(books, net), books.currency);
  const totalEquity = equity.total.add(currentEarnings);
  const totalLiabilitiesAndEquity = liabilities.total.add(totalEquity);
  return {
    asOf,
    assets,
    liabilities,
    equity,
    currentEarnings,
    totalEquity,
    totalLiabilitiesAndEquity,
    isBalanced: assets.total.equals(totalLiabilitiesAndEquity),
    currency: books.currency,
  };
}

export function classifiedBalanceSheet(
  books: Books,
  options: ClassifiedBalanceSheetOptions,
): ClassifiedBalanceSheetReport {
  const report = balanceSheet(books, options.asOf ?? new Date());
  const types = new Map(books.accounts.map(({ id, type }) => [id, type]));
  const terms = new Map(Object.entries(options.terms));
  for (const id of terms.keys()) {
    const type = types.get(id);
    if (!type || !["asset", "liability"].includes(sectionOf(type))) {
      throw new InvalidArgumentError(
        `"${id}" does not name an asset or liability account`,
      );
    }
  }

  const split = ({ lines }: StatementSection) => {
    const current: StatementLine[] = [];
    const nonCurrent: StatementLine[] = [];
    for (const line of lines) {
      const portion = currentPortion(line, terms.get(line.accountId));
      const rest = line.amount.subtract(portion);
      if (!portion.isZero()) current.push({ ...line, amount: portion });
      if (!rest.isZero()) nonCurrent.push({ ...line, amount: rest });
    }
    return [current, nonCurrent].map((part) => ({
      lines: part,
      total: part.reduce(
        (sum, { amount }) => sum.add(amount),
        Money.zero(books.currency),
      ),
    }));
  };
  const [currentAssets, nonCurrentAssets] = split(report.assets);
  const [currentLiabilities, nonCurrentLiabilities] = split(report.liabilities);
  return {
    ...report,
    currentAssets,
    nonCurrentAssets,
    currentLiabilities,
    nonCurrentLiabilities,
    workingCapital: currentAssets.total.subtract(currentLiabilities.total),
  };
}

/** The part of a balance that is current. */
function currentPortion(
  { accountId, amount }: StatementLine,
  term: BalanceTerm | undefined,
): Money {
  if (term === "current") return amount;
  if (term === "non-current") return Money.zero(amount.currency);
  const portion = term?.currentPortion;
  if (!(portion instanceof Money)) {
    throw new InvalidArgumentError(
      `Set the term of account "${accountId}" to current, non-current or a current portion`,
    );
  }
  if (portion.isNegative() || portion.greaterThan(amount)) {
    throw new InvalidArgumentError(
      `The current portion of "${accountId}" must be between zero and its balance of ${amount.format()}`,
    );
  }
  return portion;
}

export function equityStatement(
  books: Books,
  period: ReportingPeriod,
): EquityReport {
  assertPeriod(period);
  const { from, to } = period;
  const closings = closingIds(books.entries);
  const inPeriod = (entry: JournalEntry) => {
    const date = entryDate(entry);
    return date >= from && date <= to;
  };
  const before = netCredits(books.entries, (entry) => entryDate(entry) < from);
  const direct = netCredits(
    books.entries,
    (entry) => inPeriod(entry) && !closings.has(entry.id),
  );
  const closed = netCredits(
    books.entries,
    (entry) => inPeriod(entry) && closings.has(entry.id),
  );

  const amount = (minor: bigint) => Money.fromMinor(minor, books.currency);
  let opening = earnings(books, before);
  let changes = 0n;
  const lines: EquityReportLine[] = [];
  for (const { id, name, type } of books.accounts) {
    if (sectionOf(type) !== "equity") continue;
    const was = before.get(id) ?? 0n;
    const change = direct.get(id) ?? 0n;
    const transferred = closed.get(id) ?? 0n;
    opening += was;
    changes += change;
    if (was === 0n && change === 0n && transferred === 0n) continue;
    lines.push({
      accountId: id,
      accountName: name,
      accountType: type,
      opening: amount(was),
      changes: amount(change),
      transferredEarnings: amount(transferred),
      closing: amount(was + change + transferred),
    });
  }
  const netIncome = earnings(books, direct);
  return {
    from,
    to,
    lines,
    opening: amount(opening),
    netIncome: amount(netIncome),
    changes: amount(changes),
    closing: amount(opening + netIncome + changes),
    currency: books.currency,
  };
}

const ACTIVITIES: ReadonlyArray<CashFlowActivity> = [
  "operating",
  "investing",
  "financing",
];

export function cashFlowStatement(
  books: Books,
  options: CashFlowOptions,
): CashFlowReport {
  assertPeriod(options);
  const { from, to } = options;
  const byId = new Map(books.accounts.map((account) => [account.id, account]));
  const cash = new Set(options.cashAccounts);
  if (cash.size === 0) {
    throw new InvalidArgumentError("Name at least one cash account");
  }
  for (const id of cash) {
    if (byId.get(id)?.type !== "asset") {
      throw new InvalidArgumentError(`Cash account "${id}" must be an asset`);
    }
  }
  const activities = new Map(Object.entries(options.activities ?? {}));
  for (const [id, activity] of activities) {
    if (!byId.has(id) || !ACTIVITIES.includes(activity)) {
      throw new InvalidArgumentError(
        `"${id}: ${String(activity)}" does not name an account and an activity`,
      );
    }
  }

  const activityOf = (accountId: string): CashFlowActivity => {
    const type = byId.get(accountId)!.type;
    const activity =
      activities.get(accountId) ??
      (isTemporary(type)
        ? "operating"
        : sectionOf(type) === "equity"
          ? "financing"
          : undefined);
    if (!activity) {
      throw new InvalidArgumentError(
        `Set the activity of account "${accountId}" to operating, investing or financing`,
      );
    }
    return activity;
  };

  const flows: Record<CashFlowActivity, Map<string, bigint>> = {
    operating: new Map(),
    investing: new Map(),
    financing: new Map(),
  };
  const adjustments = new Map<string, bigint>();
  const workingCapital = new Map<string, bigint>();
  const nonCashTransactions: JournalEntry[] = [];
  const closings = closingIds(books.entries);
  const cancelled = cancelledIds(books.entries, options);
  let netIncome = 0n;
  let openingCash = 0n;
  let netChange = 0n;

  for (const entry of books.entries) {
    const date = entryDate(entry);
    // Closing entries move income within equity. No cash is involved
    if (date > to || closings.has(entry.id)) continue;
    const lines = entry.lines.filter((line) => !line.amount.isZero());
    const cashMoved = lines
      .filter((line) => cash.has(line.accountId))
      .reduce((sum, line) => sum - signed(line), 0n);
    if (date < from) {
      openingCash += cashMoved;
      continue;
    }

    const others = lines
      .filter((line) => !cash.has(line.accountId))
      .map((line) => ({
        accountId: line.accountId,
        side: line.type,
        amount: signed(line),
        activity: activityOf(line.accountId),
        isIncome: isTemporary(byId.get(line.accountId)!.type),
      }));
    const sides = new Set(others.map(({ side }) => side));
    const usesCash = others.length < lines.length;

    if (usesCash) {
      // A purchase paid partly in cash and partly with a loan says how much
      // cash moved, but not for which activity when both sides are present.
      const used = new Set(others.map(({ activity }) => activity));
      if (used.size > 1 && sides.size > 1) {
        throw new InvalidArgumentError(
          `Entry ${entry.entryNumber} mixes ${[...used].join(" and ")} activities on both sides. ` +
            "Post the cash part and the non-cash part as separate entries",
        );
      }
      netChange += cashMoved;
    }

    // Depreciation, or equipment bought on credit
    const balances = others.filter(({ isIncome }) => !isIncome);
    const isNonOperating =
      !usesCash && balances.some(({ activity }) => activity !== "operating");
    if (
      isNonOperating &&
      new Set(balances.map(({ side }) => side)).size > 1 &&
      !cancelled.has(entry.id)
    ) {
      nonCashTransactions.push(entry);
    }

    for (const { accountId, amount, activity, isIncome } of others) {
      if (usesCash) addTo(flows[activity], accountId, amount);
      if (isIncome) {
        netIncome += amount;
        if (isNonOperating || (usesCash && activity !== "operating")) {
          addTo(adjustments, accountId, -amount);
        }
      } else if (activity === "operating" && !isNonOperating) {
        addTo(workingCapital, accountId, amount);
      }
    }
  }

  const amount = (minor: bigint) => Money.fromMinor(minor, books.currency);
  const report = (amounts: Map<string, bigint>): StatementSection => {
    let total = 0n;
    const lines: StatementLine[] = [];
    for (const [id, minor] of amounts) {
      if (minor === 0n) continue;
      const { name, type } = byId.get(id)!;
      total += minor;
      lines.push({
        accountId: id,
        accountName: name,
        accountType: type,
        amount: amount(minor),
      });
    }
    return { lines, total: amount(total) };
  };
  const reconciliation = {
    netIncome: amount(netIncome),
    adjustments: report(adjustments),
    workingCapital: report(workingCapital),
  };
  return {
    from,
    to,
    operating: report(flows.operating),
    reconciliation: {
      ...reconciliation,
      total: reconciliation.netIncome
        .add(reconciliation.adjustments.total)
        .add(reconciliation.workingCapital.total),
    },
    investing: report(flows.investing),
    financing: report(flows.financing),
    netChange: amount(netChange),
    openingCash: amount(openingCash),
    closingCash: amount(openingCash + netChange),
    nonCashTransactions,
    currency: books.currency,
  };
}

function addTo(totals: Map<string, bigint>, id: string, amount: bigint): void {
  totals.set(id, (totals.get(id) ?? 0n) + amount);
}

/**
 * Entries that were voided within the period, and their reversals. Newest
 * first, because voiding a reversal puts the original entry back in force.
 */
function cancelledIds(
  entries: ReadonlyArray<JournalEntry>,
  { from, to }: ReportingPeriod,
): Set<string> {
  const inPeriod = entries.filter((entry) => {
    const date = entryDate(entry);
    return date >= from && date <= to;
  });
  const ids = new Set(inPeriod.map(({ id }) => id));
  const cancelled = new Set<string>();
  for (const { id, voids } of inPeriod.reverse()) {
    if (voids !== undefined && ids.has(voids) && !cancelled.has(id)) {
      cancelled.add(id).add(voids);
    }
  }
  return cancelled;
}
