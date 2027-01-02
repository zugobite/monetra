# Changelog

All notable changes to this project will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.0.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

## [4.0.0] - 2027-01-02

This version corrects wrong amounts, and has breaking changes: some input that gave a wrong result now throws, and some results differ. Read the [upgrade guide](docs/guides/upgrading-to-4.0.md) first. Stored ledger snapshots load without changes.

### Added

- Error codes for the ledger and for calculations without a result, such as `UNBALANCED_ENTRY` and `NO_CONVERGENCE`. The [error handling guide](docs/guides/error-handling.md) lists them all.
- An [upgrade guide](docs/guides/upgrading-to-4.0.md) from 3.x.

### Changed

- `Ledger.query({ from, to })` used the time of recording. It uses `metadata.timestamp` now, so imported and backdated transactions are found in the period they belong to. Check reports that relied on the old result.
- Amounts use the separators for money instead of those for plain numbers: `1'234.50 CHF` in fr-CH and `€ 1.234.567,50` in de-AT. A few languages, such as Marathi and Tamil, group digits differently too, as `Intl` does. `parseLocaleString` reads the new and the old form.
- Every error extends `MonetraError` and has a code, as the documentation said. Most messages are the same. Errors that were a plain `Error` have another `name` now, mostly `InvalidArgumentError`.
- The ledger errors, such as `UnbalancedEntryError`, extend `MonetraError` and have their own codes.

### Fixed

- `futureValue` and `presentValue` are exact. They used a float, so large amounts could be off: $10 million at 9% for 40 years with daily interest was one cent too high. Below $5 million, results were rarely off by a cent, or by more at extreme rates and terms. `loan` and the functions based on it use an exact payment as well, which can change payments on loans above about $100 billion.
- `parseLocaleString` and `parseLocaleToMinor` returned a wrong amount for text that they now refuse:
  - `"5k"`, `"$1.5M"`, `"1.5 million"` and `"50%"` lost the text that changes the amount. Only currency symbols, codes and names in the language of the locale are accepted around it now, so text such as `"Total: 5.00"` throws too.
  - `",50"` in en-US and `".50"` in de-DE were read as 50.
  - `"5.-"` and `"100/-"` were read as negative.
- `parseLocaleString("$100.00 (USD)")` was negative because of the brackets. So were names with a hyphen, such as the German `"5 US-Dollar"`. Both are positive now, and `"USD.50"` is 0.50 instead of 50.
- `parseLocaleString` throws for text without digits, instead of returning an empty string.
- `Money.fromFloat` changed amounts of 16 digits or more: `12345678901234.56` became `12345678901234.60`. For currencies with 18 decimals, this also keeps the residue of a calculation: `0.1 + 0.2` ETH is `0.30000000000000004`.
- `Rate.percent("7,25")` was read as 7%. Text with digits left over after the number now throws `InvalidArgumentError`. A suffix without digits, such as `%`, is still allowed.
- `Rate.multiply`, `divide` and `periodic` are exact, and round the 18th decimal instead of cutting it off. An invalid factor throws `InvalidArgumentError` instead of a `RangeError`.
- `Ledger.record` and `recordAsync` accepted an amount with the code of the ledger but other decimals, such as USDC with 18. After that, `getBalance` and `snapshot` always threw. The amount is refused now.
- `DoubleEntryLedger.void` dated the reversal of a future entry today, so reports in between showed negative amounts. Without a `date`, the reversal is never earlier than the entry.
- Ledger metadata that cannot be stored is refused when it is recorded: a BigInt, an object that contains itself, and objects without fields, such as a promise. A class instance is copied, so changing it later no longer makes `verify()` fail. Stored snapshots still load.
- `Ledger`, `DoubleEntryLedger` and `Account` refuse a currency object that is not registered, or is registered with other decimals. Before, a later call failed, or used the registered decimals.
- `createAccounts` adds no accounts when one of them is not valid.
- A token defined with lowercase letters, such as `wETH`, is found by that code. Its stored code stays in capitals.
- `registerCurrency`, and every function that takes a currency object, refuse decimals that are not a whole number of zero or more.
- `Converter.convert` and `MoneyBag.get` throw `InvalidPrecisionError` when the code matches but the decimals differ. They returned an amount with the wrong decimals.
- `Money.split` refuses anything but a whole number of 1 or more. `split("3")` returned one part.
- The date range examples in the documentation left out the last day.

## [3.1.0] - 2026-12-28

### Added

- **`DoubleEntryLedger.validate()`** - Check an entry with the rules of `post()`, without posting it. Returns the totals, or the error `post()` would throw.
- Every active ISO 4217 currency that has a minor unit: 109 more, including CLF with four decimals, XOF, XAF, TND and RSD. The documentation already claimed this, but only 58 were built in.
- An [AI policy](AI_POLICY.md).

### Changed

- The new currencies have fixed decimals like the others, so `registerCurrency` and `defineToken` refuse these codes with other decimals. If you registered one of them yourself, or named a token after one (such as `TOP`), check the decimals.
- The published code is no longer minified, so you can read what you install. The download grows from about 99 kB to 132 kB. Bundlers that minify your application still minify Monetra with it.

### Fixed

- Documentation: two samples for cleaning up user input turned `€ 999,99` into €99,999. They use `parseLocaleString` now. `OverflowError` was described as thrown by the library, which never does, and `post()` listed the wrong errors.

## [3.0.0] - 2026-12-27

This version has breaking changes. Read the [upgrade guide](docs/guides/upgrading-to-3.0.md) first, and keep a copy of your stored ledger snapshots.

### Added

#### Holding Period Return

- **`holdingPeriodReturn({ beginningValue, endingValue, income })`** - Total return over the time a position was held
  - Formula: `HPR = (Ending Value - Beginning Value + Income) / Beginning Value`
  - Income (dividends, interest) defaults to zero
  - Returns a decimal (e.g., `0.12` for 12%)
  - The result is the return for the holding period and is **not annualized**
  - All `Money` inputs must share a currency
  - Supports negative returns (losses)
  - Example: `holdingPeriodReturn({ beginningValue: money("1000", "USD"), endingValue: money("1100", "USD"), income: money("20", "USD") })` returns `0.12`

#### Expected Return

- **`expectedReturn()`** - Probability-weighted expected return, `E(R) = Σ (Pᵢ × Rᵢ)`
- **`validateScenarios()`** - Checks that each probability is between 0 and 1 and that probabilities sum to 1
- **`Scenario`** - A scenario with a probability and a decimal return, including negative returns

#### Option Payoff and Profit

- **`optionPayoff(type, spotPrice, strikePrice)`** - Intrinsic value of a long call or put at expiration: `max(S - K, 0)` or `max(K - S, 0)`. The payoff is never negative.
- **`optionProfit(type, spotPrice, strikePrice, premium)`** - Payoff minus the premium paid. Profit can be negative, and the loss on a long option is limited to the premium.
- **`optionBreakeven(type, strikePrice, premium)`** - Expiration break-even spot: strike plus premium for calls, strike minus premium for puts.

#### Investment Analysis

- **`paybackPeriod(initialInvestment, annualCashFlow)`** - Payback period for a uniform cash flow
  - Formula: `Initial Investment / Periodic Cash Flow`
  - Returns the number of periods (may be fractional)
  - Requires matching currencies and a positive investment
  - Throws if the periodic cash flow never recovers the investment
- **`paybackPeriodUneven(initialInvestment, cashFlows)`** - Payback period for uneven cash flows
  - Interpolates inside the period where the investment is recovered
  - Ignores cash flows after payback and the time value of money
  - Throws if the cumulative cash flows never recover the investment

#### Profitability Ratios

- **`grossMargin(revenue, cogs)`** - Gross margin
  - Formula: `(Revenue - COGS) / Revenue`
  - Returns a decimal (`0.15` for 15%)
  - Share of revenue left after the direct cost of goods sold
- **`operatingMargin(revenue, operatingIncome)`** - Operating margin
  - Formula: `Operating Income / Revenue`
  - Profit from core operations, before interest and tax, per dollar of revenue
- **`netMargin(revenue, netIncome)`** - Net margin
  - Formula: `Net Income / Revenue`
  - Bottom-line profit per dollar of revenue after interest and tax
- **`returnOnEquity(netIncome, equity)`** - Return on equity (ROE)
  - Formula: `Net Income / Shareholders' Equity`
  - Profit generated for each dollar of book equity
- **`returnOnAssets(netIncome, totalAssets)`** - Return on assets (ROA)
  - Formula: `Net Income / Total Assets`
  - Profit generated for each dollar of assets
- **`profitabilityRatios(income, balance)`** - All five ratios from the income-statement and balance-sheet amounts those ratios need

Negative income yields a negative ratio. Zero revenue, equity, or total assets throws `InvalidArgumentError`. Mixed currencies throw `CurrencyMismatchError`.

- **`remainingBalance()`** - Remaining principal after a given number of payments. Matches the `loan()` schedule balance, including per-period rounding, rather than the unrounded closed form.

- **`crossRate`** - Derive an A/C exchange rate from two rates against a common currency. Each leg may be quoted in either direction (EUR/USD or USD/EUR).
- **`arbitrageWarning`** - Report when a direct quote disagrees with that cross by more than a relative tolerance (default 1 basis point).
- **`convertWithFees`** — convert at a mid-market rate and return `grossAmount`, `fees`, `netAmount`, and `effectiveRate`.
  - `feePercent` is a decimal fraction (`0.03` means 3%) of the converted principal.
  - A flat fee in the **source** currency is deducted before conversion. A flat fee in the **target** currency is deducted after conversion and after the percentage fee.
  - `spread` is the full bid-ask width and is applied as a **half-spread** on the mid rate (`sell`: mid - spread/2, `buy`: mid + spread/2).

#### Liquidity Ratios

- **`currentRatio(currentAssets, currentLiabilities)`** - Current assets / current liabilities
- **`quickRatio(currentAssets, inventory, currentLiabilities)`** - (Current assets - inventory) / current liabilities
- **`cashRatio(cash, currentLiabilities)`** - Cash and cash equivalents / current liabilities
- **`liquidityRatios(inputs)`** - Calculates all three ratios at once
- Results are dimensionless numbers, not percentages (`2` means 2:1, not 200%)
- Zero current liabilities returns `Infinity` (no short-term obligations to cover), including when the numerator is also zero. Currency is validated first
- Typical healthy ranges, which vary by industry: current > 1.5, quick > 1.0, cash > 0.2 (`HEALTHY_LIQUIDITY_RANGES`)

#### Compliance

See the [compliance guide](docs/guides/compliance.md) for what each feature covers and what it does not.

- **`DoubleEntryLedger.closePeriod()`**, **`reopenPeriod()`**, **`getClosedThrough()`** - Lock a period, and close the fiscal year to retained earnings. Entries dated in a closed period throw `ClosedPeriodError`.
- **`getIncomeStatement()`**, **`getBalanceSheet()`**, **`getCashFlowStatement()`**, **`getEquityStatement()`** - The four financial statements. The cash flow statement has the direct and the indirect method, and lists investing and financing without cash.
- **`getClassifiedBalanceSheet()`** - Current and non-current assets and liabilities, and working capital. An account can be partly current.
- **Posting controls** - Require an author, and approval by someone else, for every entry or from an amount upwards.
- **`allocateTransactionPrice()`**, **`recognitionSchedule()`** - Revenue recognition under ASC 606 and IFRS 15.
- **`decliningBalanceDepreciation()`**, **`sumOfYearsDigitsDepreciation()`**, **`unitsOfProductionDepreciation()`**.
- **`sealLedger()`**, **`openSealedLedger()`**, **`openSealedDoubleEntryLedger()`** - Snapshots signed with HMAC-SHA-256.
- `DoubleEntryLedger.void()` accepts a date and an author for the reversal.

#### Exports

- `ETH`, `BTC`, `USDC`, `USDT` and `defineToken` are exported from `"monetra"`, as the documentation already said. `"monetra/tokens"` still works.
- `AccountHistoryEntry`, the type returned by `DoubleEntryLedger.getAccountHistory`.

### Changed

These calls used to return a wrong or misleading result, and now throw:

- Multiplying or dividing by a string that is not a plain decimal, such as `""` (was `0`) or `"0x10"` (was `16`).
- Combining amounts with the same currency code but different decimals (`InvalidPrecisionError`), and `defineToken` with decimals that are not a whole number of zero or more.
- `roi` with an initial value of zero or less (returned `Infinity`), and `irr` with mixed currencies.
- `npv` with a discount rate below -100%.
- `futureValue` and `presentValue` with a negative compounding frequency, or a rate of -100% or less per compounding period.
- `loan` with a negative or fractional number of periods, and `pmt` with a fractional one.
- `DoubleEntryLedger.post` with no lines, a line type other than `debit` or `credit`, a negative amount, or an inactive account.
- Restoring a snapshot with missing entries, a balance that does not match, or changed void flags.
- `Money.fromMinor` and `Money.reviver` with anything but a whole number, such as `""` (was `0`), `"0x10"` (was `16`), `"+5"`, `" 5 "` or `true`, and `Money.fromMinor` with a number beyond `Number.MAX_SAFE_INTEGER`. Pass a `BigInt` there.
- `Money.reviver` when the stored `precision` differs from the decimals of the registered currency (`InvalidPrecisionError`).
- `parseLocaleString` with more than one amount, such as `"$5 or $9"` or `"12-34"` (was `1234`), with more than one decimal separator, such as `"1.2.3"`, or with digit groups that do not fit the locale, such as `"12,34"` for en-US (was `1234`).
- `registerCurrency` and `defineToken` for an ISO 4217 code with other decimals than the standard, which changed the meaning of every later amount.
- `account.debit()` and `account.credit()` on an account that belongs to a ledger. They changed the balance without a journal entry. Standalone accounts still work.
- `DoubleEntryLedger.post` with a `date` that is not a valid `Date`, such as an ISO string. Date filters skipped those entries.
- A `Map` or `Set` in ledger metadata. The hash did not cover its content.
- Creating an account with an unknown type, and `getTrialBalance` with an `asOf` that is not a valid `Date`.

Other changes:

- **Version 2.3.0 cannot verify snapshots written by this version.** `Ledger.fromSnapshot` rejects them there, and `DoubleEntryLedger.fromSnapshot` restores a ledger whose `verify()` returns `false`. Keep a copy of your 2.3.0 snapshots if you may need to go back.
- Some 2.3.0 snapshots do not load: those with an account changed through `account.debit()` or `account.credit()`, with a date that cannot be read, or with an unknown line type. The upgrade guide has a check for this.
- The snapshot `version` is now 3 for `Ledger` (was 2) and 2 for `DoubleEntryLedger` (was 1).
- `npv` rounds once at the end instead of rounding every cash flow. Results can differ by up to about half a minor unit per cash flow, so by several minor units for a long series.
- `getTrialBalance` includes inactive accounts. Leaving them out could make balanced books look unbalanced.
- `getAccountHistory` lists a voided entry as well as its reversal. It only listed the reversal.
- `Ledger.query` with an empty `tags` array does not filter by tag. It left out every entry with tags.
- `Money.equals` returns `false` for amounts with the same currency code but different decimals.
- `Money` keeps a frozen copy of a currency object that is not registered, so `amount.currency` is no longer the same object. Compare `currency.code` instead.
- Several calls that already failed on invalid input throw another error class, often `InvalidArgumentError` instead of `SyntaxError` or `RangeError`.
- `loan` with zero periods throws `InvalidArgumentError` instead of an internal error.
- Hashing is synchronous in every environment. `Ledger.record` and `DoubleEntryLedger` work in browsers and other runtimes without Node.js crypto.
- New ledger and double-entry entries hash a fixed field string instead of `JSON.stringify`. The snapshot checksum is the last entry hash, so snapshot does not hash the history again. Snapshots written earlier omit `hashVersion` and still verify with the JSON preimage.
- `Money.allocate` uses safe-integer ratios directly and skips the remainder sort when the amount divides evenly.
- `Money.multiply` and `Money.divide` accept a safe integer without parsing a decimal string.
- `Converter.convert` applies each exchange rate as an exact fraction, read to 15 significant digits, with `HALF_EVEN`, instead of multiplying by a binary float.

### Fixed

- `futureValue` and `presentValue` reject a compounding frequency that is zero or not finite, instead of returning the original amount.
- `DoubleEntryLedger.fromSnapshot` rejects a snapshot whose journal hash chain does not verify, or whose stored account totals do not match the journal lines.
- `Converter.convert` rejects an exchange rate that is zero, negative, or not finite.

#### Money

- Allocating or splitting a negative amount lost minor units: -100 split three ways summed to -99.
- `percentage`, `addPercent`, `subtractPercent`, `simpleInterest` and `interestOnlyPayment` could round an exact half the wrong way, because the rate went through a binary float first.
- `Money.fromFloat` ignored its `rounding` option, and failed where `process` does not exist.
- `Money.fromFloat` rounds the decimal value, with halves away from zero. `1.005` is $1.01 (was $1.00), and `-0.125` is -$0.13 (was -$0.12).

#### Financial

- The last payment of a `loan` schedule could be negative when earlier payments had been rounded up.
- `loan` and `pmt` failed for very small or very large rates, and `irr` for long schedules and steep losses.
- `Rate.percent(7).toPercent()` returned `7.000000000000001`.
- `straightLineDepreciation` could end a few minor units away from the salvage value. The final year now takes the remainder, so $100 over three years is $33.33, $33.33 and $33.34.
- `straightLineDepreciation(...).bookValueAtYear` failed for a fractional year.

#### Formatting and parsing

- `money(".-5", "USD")` was accepted and gave -$0.05.
- `parseLocaleString` dropped the sign for the Unicode minus (used in Swedish, for example) and for a trailing minus, and read `"1e5"` as `15`.
- Locales with their own digits, such as Arabic and Bengali, no longer mix two digit scripts in one amount.

#### Ledgers

- `getAccountHistory` showed the wrong running balance after a void.
- `getTrialBalance(asOf)` ignored the date.
- Snapshots stored as JSON, as documented, can be restored. Snapshots written by 2.3.0 still restore and verify, also when a date was passed as text or a number.
- `recordAsync` calls made at the same time no longer break the hash chain.
- Editing a metadata object after recording it no longer breaks verification.
- Querying by tag no longer returns untagged entries, and `limit: 0` returns nothing.

#### Security

- `Money` objects and registered currencies are frozen, and dates in ledger entries cannot be changed. They were only read-only in TypeScript. On older Node.js versions such as 20, `assert.deepStrictEqual` tells these dates apart from a plain `Date`, so compare `getTime()` there.
- The hash of a reversing entry covers the entry it voids. Removing a void from a stored snapshot went unnoticed, and allowed the entry to be reversed twice.
- `DoubleEntryLedger.verify()` also checks entry numbers and account totals.
- `DoubleEntryLedger.post` checks and posts the same copy of its input.
- Added `tests/security`, and a [guide](docs/guides/tamper-evidence.md) to what the ledgers detect and what they do not.

#### Package

- The ES module build could not hash synchronously, so `Ledger.record` and `DoubleEntryLedger` threw.
- `"monetra"`, `"monetra/ledger"`, `"monetra/financial"` and `"monetra/tokens"` share one `Money` class and one currency registry. `instanceof` checks failed between them.
- Errors keep their class name in `error.name` in the minified build.
- Bundling for the browser no longer needs a `crypto` polyfill.

#### Documentation

- Added an [upgrade guide](docs/guides/upgrading-to-3.0.md) from 2.3.0.
- Corrected wrong figures in the financial guide, and code samples that used methods that do not exist.
- Added a [wallet ledger example](docs/examples/wallet-ledger.md) for apps where users hold balances.

## [2.3.0] - 2026-02-06

### Added

#### True Double-Entry Bookkeeping

- **`DoubleEntryLedger`** - GAAP-compliant double-entry bookkeeping system
  - Enforces balanced journal entries (total debits = total credits)
  - Journal entry posting with multi-line support
  - Entry voiding with automatic reversal entries
  - Trial balance generation
  - Account history with running balance
  - SHA-256 hash chain verification
  - Snapshot/restore for backup and audit

- **`Account`** - Ledger account management
  - 10 account types: asset, liability, equity, revenue, expense + contra accounts
  - Automatic natural balance side handling (debit/credit normal)
  - Balance sheet vs income statement classification
  - Account hierarchies with parent/child relationships

- **`JournalEntry`** - Immutable journal entries
  - Multi-line debit/credit entries
  - Metadata with references, tags, and custom fields
  - Hash chain integrity for tamper detection

- **`ChartOfAccountsTemplates`** - Ready-made templates
  - `smallBusiness` - 30+ accounts for general SMB use
  - `ecommerce` - Adds Stripe, PayPal clearing, shipping accounts
  - `saas` - Adds deferred revenue, subscription accounts

#### New Error Classes

- **`UnbalancedEntryError`** - Thrown when journal entry debits ≠ credits
- **`AccountNotFoundError`** - Thrown when referencing non-existent account
- **`DuplicateAccountError`** - Thrown when creating duplicate account ID

### Changed

- Updated README with SMB fintech positioning
- Added migration guide for Dinero.js users
- Added SMB-focused examples (invoicing, payments, subscriptions, expenses)

### Documentation

- New: [Double-Entry Bookkeeping Guide](docs/audit/double-entry.md)
- New: [Dinero.js Migration Guide](docs/guides/migration-dinero.md)
- New: [SMB Fintech Examples](docs/examples/smb.md)
- New: [Account API Reference](docs/core/account.md)
- New: [DoubleEntryLedger API Reference](docs/core/double-entry-ledger.md)
- New: [Journal Entry Types Reference](docs/core/journal-entry.md)
- Updated: [Documentation Index](docs/index.md) with new API references

### Testing

- Improved test coverage to 99.41% statements, 99.89% lines
- Enhanced mutation testing score to 86.23% (Stryker)
- Added 358 total tests (22 new tests)
- Improved `simple.ts` mutation score from 57.89% to 78.95%
- Added comprehensive ChartOfAccountsTemplates validation tests
- Added edge case tests for trial balance, account history, and snapshots

## [2.2.1] - 2026-01-07

### Changed

- Reduced published package size by disabling sourcemaps in the shipped build, enabling minification/tree-shaking, and keeping test tooling out of runtime dependencies.

## [2.2.0] - 2026-01-07

### Added

#### Leverage Ratios

- **`debtToEquity(totalDebt, totalEquity)`** - Calculates Debt-to-Equity ratio
  - Formula: `Total Debt / Total Equity`
  - Measures financial leverage and solvency
- **`debtToAssets(totalDebt, totalAssets)`** - Calculates Debt-to-Assets ratio
  - Formula: `Total Debt / Total Assets`
  - Indicates the percentage of assets financed by debt
- **`interestCoverage(ebit, interestExpense)`** - Calculates Interest Coverage ratio
  - Formula: `EBIT / Interest Expense`
  - Measures ability to pay interest on outstanding debt
- **`equityMultiplier(totalAssets, totalEquity)`** - Calculates Equity Multiplier
  - Formula: `Total Assets / Total Equity`
  - Measures the portion of assets funded by equity
- **`leverageRatios(inputs)`** - Calculates all leverage ratios at once
  - Returns an object containing all the above ratios

#### Investment Analysis

- **`currentYield(annualCoupon, currentPrice)`** - Calculates the current yield of a bond
  - Formula: `Annual Coupon / Current Price`
  - Returns yield as a decimal (e.g., 0.05 for 5%)
  - Validates currency match and positive price

#### Asset Management

- **`straightLineDepreciation(options)`** - Calculates straight-line depreciation
  - Formula: `(Cost - Salvage Value) / Useful Life`
  - Generates full depreciation schedule
  - Ensures book value never drops below salvage value

#### Simple Interest Calculations

- **`simpleInterest(principal, options)`** - Calculates simple interest earned on principal
  - Formula: `Interest = P × r × t`
  - Uses Rate class for type-safe interest rate handling
  - Supports fractional years for precise time calculations
  - Handles edge cases (zero rate, zero time) gracefully
  - Example: `simpleInterest(Money.fromMajor("1000", "USD"), { rate: Rate.percent(5), years: 2 })` returns `$100.00`

- **`simpleInterestTotal(principal, options)`** - Calculates total amount (principal + simple interest)
  - Formula: `Total = P × (1 + r × t)`
  - Returns final amount after simple interest accrual
  - Mathematically equivalent to `principal.add(simpleInterest(...))`
  - Example: `simpleInterestTotal(Money.fromMajor("1000", "USD"), { rate: Rate.percent(5), years: 2 })` returns `$1,100.00`

#### Total Interest Paid Calculations

- **`totalInterest(options)`** - Calculates total interest over the life of a loan
  - Formula: `Total Interest = (PMT × n) - P`
  - Uses existing `LoanOptions` interface for consistency
  - Handles zero-interest loans gracefully (returns zero)
  - Useful for comparing loan offers and understanding true cost of borrowing
  - Example: `totalInterest({ principal: money("10000", "USD"), annualRate: 0.05, periods: 12 })` returns `$272.84`

- **`totalInterestFromSchedule(schedule)`** - Sums interest from an existing amortization schedule
  - Takes `LoanScheduleEntry[]` from `loan()` function
  - Useful when schedule is already generated for other purposes
  - Throws error if schedule is empty
  - Example: `totalInterestFromSchedule(loan({ principal, annualRate: 0.05, periods: 12 }))`

#### Return on Investment (ROI)

- **`roi(initialValue, finalValue)`** - Calculates Return on Investment
  - Formula: `ROI = (Final Value - Initial Value) / Initial Value`
  - Returns decimal value (e.g., 0.15 for 15%)
  - Validates currency consistency between initial and final values
  - Handles negative returns (losses) and break-even scenarios
  - Example: `roi(money("1000", "USD"), money("1150", "USD"))` returns `0.15`

#### Interest-Only Loan Payment

- **`interestOnlyPayment(options)`** - Calculates periodic payment for interest-only loans
  - Formula: `Payment = Principal × (Annual Rate / Periods Per Year)`
  - Supports different compounding frequencies (monthly, quarterly, etc.)
  - Useful for commercial real estate, construction loans, and HELOCs
  - Example: `interestOnlyPayment({ principal: money("100000", "USD"), annualRate: 0.06 })` returns `$500.00`

#### Documentation Updates

- Added Simple Interest section to Financial API Reference (`docs/api/financial.md`)
- Added Total Interest Paid section with `totalInterest()` and `totalInterestFromSchedule()` to Financial API Reference
- Added ROI section to Financial API Reference (`docs/api/financial.md`)
- Updated formulas tracking in `docs/formulas/easy.md` marking simple interest, total interest paid, and ROI as implemented
- Comprehensive examples covering short-term loans, bond accrued interest, and comparative analysis
- Mathematical formulas with LaTeX notation for clarity

#### Testing

- Complete test suite for simple interest functions (`tests/financial/simple.test.ts`)
- Added tests for `totalInterest()` and `totalInterestFromSchedule()` in `tests/financial/loan.test.ts`
- Added tests for `roi()` in `tests/financial/investment.test.ts`
- Tests cover known values, fractional years, different currencies, edge cases, and rounding modes
- Property-based testing verifying mathematical relationships between functions
- Edge case testing for minimal amounts, large amounts, and currency consistency

### Changed

- Updated development dependencies to latest versions (Vitest v4, Vite v7, Node types v25)

### Technical Details

- Implementation uses existing `Rate` class for type-safe rate handling
- Integrates seamlessly with `Money` class arithmetic operations
- Follows existing patterns in financial module for consistency
- Proper BigInt-based precision arithmetic prevents floating-point errors
- Full TypeScript support with comprehensive JSDoc documentation

---

## [2.1.0] - 2026-01-03

### Added

- **Project Management Workflow**: Integrated GitHub Projects for roadmap and issue tracking.
- Comprehensive developer documentation with framework-specific examples
- New documentation structure in `docs/` directory:
  - Getting Started guide with installation and quick start
  - Core Concepts explaining integer arithmetic, immutability, and rounding
  - API Reference for Money, Ledger, Financial functions, and Currency/Tokens
  - Guides for allocation, formatting, custom tokens, and error handling
  - Framework examples for React.js, Vue.js, and Node.js
  - Best practices with patterns, anti-patterns, and performance tips
  - Library comparison with Dinero.js, currency.js, big.js, and decimal.js

### Changed

- Restructured documentation from numbered files to organized directory structure
- Updated README.md with cleaner, more professional format
- Simplified README.md feature descriptions and API summary tables

### Removed

- Old documentation files (000-INTRODUCTION.md through 007-COOKBOOK.md)

---

## [2.0.0] - 2026-01-02

### Added

#### Core Money Improvements

- `Money.fromCents(amount, currency)` - Alias for `fromMinor` for better discoverability.
- `Money.fromDecimal(amount, currency)` - Alias for `fromMajor` for better discoverability.
- `Money.clamp(min, max)` - Clamp a Money value between minimum and maximum bounds.
- `Money.toDecimalString()` - Returns raw decimal string without locale formatting.
- `Money.reviver` - Static JSON reviver function for deserializing Money objects.

#### Extended Currency Support

- **60+ ISO 4217 currencies** now included out of the box:
  - Major: USD, EUR, GBP, JPY, CHF, CAD, AUD, NZD, CNY, HKD, SGD, KRW, INR
  - European: SEK, NOK, DKK, PLN, CZK, HUF, RON, BGN, HRK, TRY, RUB, UAH, ILS
  - Americas: MXN, BRL, ARS, CLP, COP, PEN
  - Africa: ZAR, NGN, KES, EGP, MAD, GHS, TZS, UGX
  - Asia-Pacific: THB, MYR, IDR, PHP, VND, TWD, PKR, BDT, LKR
  - Middle East: AED, SAR, QAR, KWD, BHD, OMR, JOD
  - Special: ISK, MRU
- Currencies with non-standard decimals properly configured (KWD, BHD, OMR, JOD with 3 decimals; JPY, KRW, VND, CLP, ISK, UGX with 0 decimals)

#### Rounding

- `RoundingMode.TRUNCATE` - Truncate towards zero (removes fractional part).

#### Formatting

- Accounting format support via `{ accounting: true }` option - displays negatives in parentheses.
- Locale-aware parsing with `parseLocaleString()` and `parseLocaleToMinor()` functions.

#### Error Handling

- Error codes on all error classes (`MonetraErrorCode` enum) for programmatic handling.
- Extended error properties (e.g., `expected` and `received` on `CurrencyMismatchError`).

#### Financial Math

- `Rate` class - Type-safe abstraction for interest rates and percentages.
  - `Rate.percent(5)` and `Rate.decimal(0.05)` constructors.
  - `compoundFactor()`, `periodic()`, `toNominal()`, `toEffective()` methods.
  - Arithmetic: `add`, `subtract`, `multiply`, `divide`.

#### Converter Enhancements

- Historical exchange rate support via `addHistoricalRate()`.
- `getRate(currency, date?)` for date-based rate lookups.
- `setRate(currency, rate)` for updating current rates.
- `ConvertOptions` with `date` and `rounding` parameters.

#### Ledger Improvements

- Versioned snapshot format (`version: 2` in `LedgerSnapshot`).
- Browser-compatible crypto using `SubtleCrypto` fallback.
- Async methods for browser support: `recordAsync`, `verifyAsync`, `snapshotAsync`, `fromSnapshotAsync`.
- `setHashFunction()` for injecting custom hash implementations.

#### Testing

- Property-based tests using fast-check for arithmetic operations.
- Tests for commutativity, associativity, identity elements, and serialization round-trips.

### Changed

- **BREAKING**: Ledger `snapshot()` now includes a `version` field.
- **BREAKING**: `MonetraError` constructor now requires an error code parameter.
- Ledger verification methods are now async by default in browsers (sync versions still available for Node.js).

### Deprecated

- None

### Removed

- None

### Fixed

- Documentation for financial functions (`pmt`, `futureValue`, `presentValue`) now correctly reflects the implementation signatures using options objects.
- Removed references to unimplemented functions (`ipmt`, `ppmt`, `addHistoricalRate`) from documentation.
- Corrected `amortizationSchedule` to `loan` in Cookbook examples.
- Corrected `wallet.totalIn()` to `wallet.total()` in Cookbook examples.
- Error message for `RoundingRequiredError` now includes `TRUNCATE` in available modes.

### Security

- Browser-compatible SHA-256 hashing via `SubtleCrypto` API.

---

## [1.2.0] - 2026-01-02

### Added

#### Ledger System (`monetra/ledger`)

- `Ledger` class for recording immutable, cryptographically verifiable transactions.
- SHA-256 hash chain verification to detect tampering.
- `record(money, metadata)` method for recording transactions.
- `getBalance()` method to retrieve current ledger balance.
- `getHistory()` method for full transaction history.
- `query(filter)` method for filtering transactions by type, date, reference, or amount.
- `verify()` method to validate the integrity of the hash chain.
- `snapshot()` method for exporting ledger state for backup/audit.
- `Ledger.fromSnapshot()` static method for restoring from a snapshot.

#### Financial Math (`monetra/financial`)

- **Loan Amortization**:
  - `pmt(rate, periods, presentValue)` - Calculate loan payment amount.
  - `ipmt(rate, period, periods, presentValue)` - Calculate interest portion of a payment.
  - `ppmt(rate, period, periods, presentValue)` - Calculate principal portion of a payment.
- **Time Value of Money**:
  - `fv(rate, periods, presentValue)` - Calculate future value.
  - `pv(rate, periods, futureValue)` - Calculate present value.
- **Investment Analysis**:
  - `npv(rate, cashFlows)` - Calculate Net Present Value.
  - `irr(cashFlows)` - Calculate Internal Rate of Return using Newton-Raphson method.

#### Tokens & Crypto (`monetra/tokens`)

- `defineToken(definition)` factory function for creating custom currencies and tokens.
- High-precision support up to 18 decimals for cryptocurrencies.
- Built-in token presets: `ETH` (18 decimals), `BTC` (8 decimals), `USDC` (6 decimals), `USDT` (6 decimals).
- Custom symbol support in formatting (e.g., `Ξ` for ETH, `₿` for BTC).
- Token metadata: `chainId`, `contractAddress`, `standard`, `coingeckoId`.

### Changed

- Reorganized documentation into logical reading order: Core Concepts → Ledger → Financial → Tokens → API Reference.
- Updated `package.json` exports to expose new subpaths: `./ledger`, `./financial`, `./tokens`.

### Fixed

- Fixed non-breaking space handling in custom token formatting.

## [1.1.0] - 2026-01-02

### Added

#### Money Class Enhancements

- `divide(divisor, options?)` - Divide by a scalar with explicit rounding.
- `abs()` - Return the absolute value.
- `negate()` - Return the negated value.
- `Money.min(...values)` - Static method to get minimum of multiple Money values.
- `Money.max(...values)` - Static method to get maximum of multiple Money values.
- `greaterThanOrEqual(other)` - Comparison method.
- `lessThanOrEqual(other)` - Comparison method.
- `compare(other)` - Returns `-1`, `0`, or `1` for sorting.
- `isPositive()` - Check if amount is greater than zero.
- `Money.fromFloat(amount, currency, options?)` - Create Money from floating-point numbers (with precision warning).

#### Enhanced Error Messages

- `CurrencyMismatchError` now includes actionable tips showing how to use a `Converter`.
- `RoundingRequiredError` now includes available rounding modes and usage examples.

### Changed

- Improved type definitions for `Money` arithmetic operations to accept `number | string | bigint`.

## [1.0.1] - 2026-01-02

### Fixed

- Included missing `package-lock.json` and backward compatibility fixes for `iso4217.ts` that were omitted in v1.0.0.

## [1.0.0] - 2026-01-02

### Changed

- **Stable Release**: Promoted version 0.0.3 to 1.0.0.
- This release marks the first stable version of Monetra, including all features from 0.0.3 (Smart Syntax, MoneyBag, Converter, etc.).

## [0.0.3] - 2026-01-02

### Added

- **Smart Syntax**: `money()` helper function for easier instantiation.
- **Smart Arithmetic**: `add`, `subtract`, `equals`, `greaterThan`, `lessThan` now accept numbers (minor units) and strings (major units) directly.
- **Financial Helpers**: `percentage`, `addPercent`, `subtractPercent`, and `split` methods for common financial operations.
- **Currency Registry**: Global registry for looking up currencies by string code (e.g., 'USD').
- **Currency Conversion**: `Converter` class for handling exchange rates and conversions.
- **Multi-Currency Wallet**: `MoneyBag` class for managing portfolios of multiple currencies.
- **Serialization**: `toJSON()` method for JSON compatibility.
- **Enhanced Formatting**: Support for currency codes and names in `format()` (e.g., "USD 10.00").

### Fixed

- Restored `CURRENCIES` export in `iso4217` (deprecated) to maintain backward compatibility.
- Resolved export conflict between `iso4217` and `registry` for `getCurrency`.

## [0.0.2] - 2026-01-02

### Added

- Security policy (SECURITY.md) with vulnerability reporting guidelines.
- Code of Conduct (CODE_OF_CONDUCT.md) based on Contributor Covenant.
- GitHub Funding configuration for sponsorship support.

### Changed

- Added repository, bugs, and homepage links to package.json.
- Removed SPEC.md from package.json files list.

## [0.0.1] - 2026-01-02

### Added

- Initial release of Monetra.
- Core `Money` class with BigInt support.
- `Currency` metadata and ISO 4217 support.
- Arithmetic operations: `add`, `subtract`, `multiply`.
- Deterministic `allocate` method for splitting funds.
- Explicit rounding strategies (`HALF_UP`, `HALF_DOWN`, `HALF_EVEN`, `FLOOR`, `CEIL`).
- Locale-aware formatting via `Intl.NumberFormat`.
- Strict string parsing to prevent floating-point errors.
- Comprehensive test suite with 100% coverage of core logic.
- Documentation in `docs/`.
