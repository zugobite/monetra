# 🎯 Easy Financial Formulas - Quick Wins

This document contains all **easy-level** financial formulas that can be implemented quickly for maximum impact. These are foundational calculations with straightforward implementations.

---

## ✅ Already Implemented

### Rate Management

#### 1. Rate Class

- **Purpose**: Type-safe representation of interest rates
- **Formula**: Rate as decimal or percentage with precision
- **Operations**: Addition, subtraction, multiplication, division
- **Conversions**: `percent()`, `decimal()`, `periodic()`

#### 2. Periodic Rate Conversion

- **Purpose**: Convert annual rate to periodic rate
- **Formula**: `Periodic Rate = Annual Rate / Periods Per Year`
- **Example**: 12% annual → 1% monthly (12 periods/year)

### Time Value of Money

#### 3. Future Value with Compound Interest

- **Function**: `futureValue(presentValue, options)`
- **Formula**: `FV = PV × (1 + r/n)^(n×t)`
- **Example**: $1,000 at 7% for 5 years compounded monthly

#### 4. Present Value / Discounting

- **Function**: `presentValue(futureValue, options)`
- **Formula**: `PV = FV / (1 + r/n)^(n×t)`
- **Example**: What's $10,000 in 10 years worth today at 5%?

#### 5. Compound Factor

- **Method**: `Rate.compoundFactor(periods)`
- **Formula**: `(1 + r)^n`
- **Example**: Growth multiplier for compound interest

#### 6. Simple Interest

- **Functions**: `simpleInterest(principal, options)`, `simpleInterestTotal(principal, options)`
- **Formula**: `Interest = P × r × t`, `Total = P × (1 + r × t)`
- **Use**: Short-term loans, bonds between coupon payments
- **Implementation**: Direct multiplication with Rate class integration

#### 7. Total Interest Paid

- **Functions**: `totalInterest(options)`, `totalInterestFromSchedule(schedule)`
- **Formula**: `Total Interest = (PMT × n) - P`
- **Use**: Calculate total cost of borrowing, compare loan offers
- **Implementation**: Direct calculation from payment formula or sum of schedule interest column

#### 8. Interest-Only Loan Payment

- **Function**: `interestOnlyPayment(options)`
- **Formula**: `Payment = Principal × (Annual Rate / Periods Per Year)`
- **Use**: Commercial real estate, construction loans, HELOCs
- **Implementation**: Direct multiplication of principal and periodic rate

### Investment Analysis

#### 9. Return on Investment (ROI)

- **Function**: `roi(initialValue, finalValue)`
- **Formula**: `ROI = (Final Value - Initial Value) / Initial Value`
- **Use**: Simple profitability metric
- **Implementation**: Basic arithmetic with Money objects

#### 10. Current Yield

- **Function**: `currentYield(annualCoupon, currentPrice)`
- **Formula**: `Current Yield = Annual Coupon Payment / Current Market Price`
- **Use**: Bond income analysis
- **Implementation**: Division of Money objects

#### 11. Holding Period Return (HPR)

- **Function**: `holdingPeriodReturn({ beginningValue, endingValue, income? })`
- **Formula**: `HPR = (Ending Value - Beginning Value + Income) / Beginning Value`
- **Use**: Total return over the time a position was held, including dividends or interest
- **Result**: Decimal (0.12 for 12%). **Not annualized.** The figure is the return for the holding period itself, not a yearly rate.
- **Implementation**: Single calculation on same-currency `Money` inputs; income defaults to zero

#### 12. Expected Return

- **Functions**: `expectedReturn(scenarios)`, `validateScenarios(scenarios)`
- **Formula**: `E(R) = Σ (Pᵢ × Rᵢ)`
- **Use**: Probability-weighted average of scenario returns, including losses
- **Implementation**: Weighted sum after checking each probability is in [0, 1] and the probabilities sum to 1

### Financial Ratios

#### 13. Leverage Ratios

#### 11. Payback Period

- **Functions**: `paybackPeriod(initialInvestment, annualCashFlow)`, `paybackPeriodUneven(initialInvestment, cashFlows)`
- **Formula**: Uniform: `Initial Investment / Periodic Cash Flow`. Uneven: whole periods until the cumulative cash flow recovers the investment, plus `unrecovered / recovery-period cash flow`.
- **Use**: How long it takes to recover an investment. Ignores cash flows after payback and the time value of money. Use `npv()` when discounting matters.
- **Implementation**: Division for uniform flows. Cumulative sum with fractional interpolation for uneven flows. Throws if the investment is never recovered.

- **Functions**: `debtToEquity()`, `debtToAssets()`, `interestCoverage()`, `equityMultiplier()`, `leverageRatios()`
- **Formulas**:
  - D/E: `Total Debt / Total Equity`
  - D/A: `Total Debt / Total Assets`
  - Interest Coverage: `EBIT / Interest Expense`
  - Equity Multiplier: `Total Assets / Total Equity`
- **Use**: Risk assessment, capital structure analysis
- **Implementation**: Division operations with currency checks

#### 12. Profitability Ratios

- **Functions**: `grossMargin()`, `operatingMargin()`, `netMargin()`, `returnOnEquity()`, `returnOnAssets()`, `profitabilityRatios()`
- **Formulas** (decimal ratios, so `0.15` is 15%):
  - Gross margin: `(Revenue - COGS) / Revenue`
  - Operating margin: `Operating Income / Revenue`
  - Net margin: `Net Income / Revenue`
  - ROE: `Net Income / Shareholders' Equity`
  - ROA: `Net Income / Total Assets`
- **Use**: Company analysis and peer comparison. See [Interpreting profitability ratios](../logic/financial.md#interpreting-profitability)
- **Implementation**: Division of same-currency `Money` amounts. Negative income returns a negative ratio. Zero revenue, equity, or total assets throws

#### 12. Liquidity Ratios

- **Functions**: `currentRatio()`, `quickRatio()`, `cashRatio()`, `liquidityRatios()`
- **Formulas**:
  - Current: `Current Assets / Current Liabilities`
  - Quick: `(Current Assets - Inventory) / Current Liabilities`
  - Cash: `Cash & Cash Equivalents / Current Liabilities`
- **Use**: Credit analysis and short-term financial health
- **Returns**: Dimensionless numbers, not percentages. Zero current liabilities returns `Infinity`
- **Healthy ranges** (rules of thumb; they vary by industry): current > 1.5, quick > 1.0, cash > 0.2

### Asset Management

#### 14. Straight-Line Depreciation

- **Function**: `straightLineDepreciation(options)`
- **Formula**: `Annual Depreciation = (Cost - Salvage Value) / Useful Life`
- **Use**: Accounting, tax calculations
- **Implementation**: Division with rounding and schedule generation

### Derivatives & Options

#### 13. Option Payoffs

- **Functions**: `optionPayoff(type, spotPrice, strikePrice)`, `optionProfit(type, spotPrice, strikePrice, premium)`, `optionBreakeven(type, strikePrice, premium)`
- **Call Payoff**: `max(S - K, 0)`
- **Put Payoff**: `max(K - S, 0)`
  - S = Stock price at expiration
  - K = Strike price
- **Profit**: `Payoff - Premium` (negative when the premium is not recovered; loss limited to the premium paid)
- **Break-even**: `K + Premium` for calls, `K - Premium` for puts
- **Use Cases**: Options education, payoff diagrams, break-even analysis
- **Implementation**: Money subtraction floored at zero with `Money.max`

---

## 🔮 To Implement

### Investment Analysis

#### 7. Payback Period

- **Formula**: Time until `Σ CFt = Initial Investment`
- **Use**: How long to recover investment (ignores time value)
- **Implementation**: Cumulative sum until threshold reached

#### 9. Holding Period Return (HPR)

- **Formula**: `HPR = (Ending Value - Beginning Value + Income) / Beginning Value`
- **Use**: Total return over holding period
- **Implementation**: Single calculation

### Loan Calculations

#### 10. Remaining Balance

- **Formula**: `Balance = P × [(1 + r)^n - (1 + r)^p] / [(1 + r)^n - 1]`
- **Use**: Current loan payoff amount
- **Implementation**: Power and division operations



### Bond Valuation

#### 13. Current Yield

- **Formula**: `Current Yield = Annual Coupon / Current Price`
- **Use**: Quick income measure
- **Implementation**: Simple division

### Foreign Exchange

#### 15. Cross Rate

- **Formula**: `EUR/GBP = (EUR/USD) / (GBP/USD)`
- **Use**: Derive exchange rate between two currencies
- **Implementation**: `crossRate` (either leg may be an inverted pair)

#### 16. Currency Conversion with Fees

- **Formula**: `Amount Received = Amount × Quoted Rate × (1 - Fee Percent)`
- **Spread**: half-spread on the mid rate. Sell: `Quoted = Mid - Spread / 2`. Buy: `Quoted = Mid + Spread / 2`.
- **Flat fee**: source currency is deducted before conversion; target currency is deducted after.
- **Use**: Real-world currency exchange
- **Implementation**: `convertWithFees`

### Financial Ratios

#### 17. Profitability Ratios

- **Gross Margin**: `(Revenue - COGS) / Revenue`
- **Operating Margin**: `Operating Income / Revenue`
- **Net Margin**: `Net Income / Revenue`
- **ROE**: `Net Income / Equity`
- **ROA**: `Net Income / Assets`
- **Implementation**: Basic division operations

### Depreciation

#### 20. Straight-Line Depreciation

- **Formula**: `Annual Depreciation = (Cost - Salvage) / Useful Life`
- **Use**: Equal expense each year
- **Implementation**: Single division

---

## 🎯 Implementation Strategy

### Why Start with Easy Formulas?

1. **Quick Wins**: Fast implementation builds momentum
2. **Foundation**: These are building blocks for complex formulas
3. **User Value**: Immediate utility for common financial tasks
4. **Testing**: Simple formulas are easier to verify and test
5. **Documentation**: Clear examples for users to understand

### Estimated Implementation Time

- **Per Formula**: 30 minutes - 2 hours each
- **Total Easy Formulas**: ~15-40 hours
- **Includes**: Implementation, tests, documentation

### Order of Implementation

**Phase 1** (v2.2.0): Formulas 6-13 (8 formulas)
**Phase 2** (v2.3.0): Formulas 14-20 (7 formulas)

This creates a solid foundation for medium and hard formulas in subsequent releases.

- **Formula**: `Periodic Rate = Annual Rate / Periods Per Year`
- **Example**: 12% annual → 1% monthly (12 periods/year)

### Time Value of Money

#### 3. Future Value with Compound Interest

- **Function**: `futureValue(presentValue, options)`
- **Formula**: `FV = PV × (1 + r/n)^(n×t)`
- **Example**: $1,000 at 7% for 5 years compounded monthly

#### 4. Present Value / Discounting

- **Function**: `presentValue(futureValue, options)`
- **Formula**: `PV = FV / (1 + r/n)^(n×t)`
- **Example**: What's $10,000 in 10 years worth today at 5%?

#### 5. Compound Factor

- **Method**: `Rate.compoundFactor(periods)`
- **Formula**: `(1 + r)^n`
- **Example**: Growth multiplier for compound interest

---

## 🔮 To Implement (Quick Wins)

### Time Value of Money

#### 1. Simple Interest

- **Formula**: `Interest = P × r × t`
  - P = Principal amount
  - r = Annual interest rate (decimal)
  - t = Time in years
- **Total Amount**: `A = P × (1 + r × t)`
- **Use Cases**: Short-term loans, bonds between coupon payments, savings accounts
- **Complexity**: Very Low
- **Estimated Time**: 1-2 hours

---

### Investment Analysis

#### 3. Return on Investment (ROI)

- **Formula**: `ROI = (Gain - Cost) / Cost × 100%`
- **Alternative**: `ROI = (Final Value - Initial Value) / Initial Value × 100%`
- **Use Cases**: Investment comparison, marketing campaign effectiveness
- **Complexity**: Very Low
- **Estimated Time**: 1 hour

---

### Loan & Mortgage Calculations

#### 5. Remaining Balance

- **Formula**: `Balance = P × [(1 + r)^n - (1 + r)^p] / [(1 + r)^n - 1]`
  - P = Original principal
  - r = Periodic interest rate
  - n = Total number of payments
  - p = Payments already made
- **Use Cases**: Loan payoff quotes, refinancing decisions
- **Complexity**: Low
- **Estimated Time**: 2 hours

#### 6. Total Interest Paid

- **Formula**: `Total Interest = (PMT × n) - P`
  - PMT = Payment amount
  - n = Number of payments
  - P = Principal
- **Use Cases**: True cost of borrowing, loan comparison
- **Complexity**: Very Low
- **Estimated Time**: 1 hour

#### 7. Interest-Only Loan Payment

- **Formula**: `Payment = Principal × Periodic Rate`
- **Monthly**: `Payment = P × (Annual Rate / 12)`
- **Note**: Principal due at end or refinanced
- **Use Cases**: Commercial real estate, construction loans, HELOCs
- **Complexity**: Very Low
- **Estimated Time**: 1 hour

---

### Bond Valuation

#### 8. Current Yield

- **Formula**: `Current Yield = Annual Coupon / Current Price`
- **Example**: $50 coupon / $980 price = 5.10%
- **Use Cases**: Quick bond income comparison
- **Limitations**: Ignores capital gains/losses
- **Complexity**: Very Low
- **Estimated Time**: 1 hour

---

### Derivatives & Options

#### 9. Option Payoffs

- **Call Payoff**: `max(S - K, 0)`
- **Put Payoff**: `max(K - S, 0)`
  - S = Stock price at expiration
  - K = Strike price
- **Profit (Call)**: `max(S - K, 0) - Premium`
- **Profit (Put)**: `max(K - S, 0) - Premium`
- **Use Cases**: Options education, payoff diagrams, break-even analysis
- **Complexity**: Very Low
- **Estimated Time**: 1-2 hours

### Risk & Portfolio Analysis

#### 9. Expected Return

- **Formula**: `E(R) = Σ [Probability × Return]`
- **Example**:
  ```
  60% chance of 10% return
  40% chance of -5% return
  E(R) = 0.6 × 0.10 + 0.4 × (-0.05) = 4%
  ```
- **Use Cases**: Investment decision making, scenario analysis
- **Complexity**: Low
- **Estimated Time**: 2 hours

---

### Depreciation & Tax

#### 10. Straight-Line Depreciation

- **Formula**: `Annual Depreciation = (Cost - Salvage Value) / Useful Life`
- **Book Value**: `Book Value = Cost - (Depreciation × Years)`
- **Example**: $10,000 asset, $1,000 salvage, 5 years → $1,800/year
- **Use Cases**: Accounting, tax planning, asset management
- **Complexity**: Very Low
- **Estimated Time**: 1 hour

---

### Foreign Exchange & Currency

#### 11. Cross Rate

- **Formula**: `EUR/GBP = (EUR/USD) / (GBP/USD)`
- **General**: `A/C = (A/B) × (B/C)` or `A/C = (A/B) / (C/B)`
- **Use Cases**: Currency arbitrage detection, FX trading
- **Complexity**: Very Low
- **Estimated Time**: 1 hour

#### 12. Currency Conversion with Fees

- **Formula**: `Amount Received = Amount × Quoted Rate × (1 - Fee Percent)`
- **With Spread**: half-spread on the mid rate. Sell: `Quoted = Mid - Spread / 2`. Buy: `Quoted = Mid + Spread / 2`.
- **Flat fee**: source currency before conversion; target currency after conversion and after the percentage fee.
- **Use Cases**: Remittance calculations, travel money, FX cost analysis
- **Implementation**: `convertWithFees`

---

### Financial Ratios & Analysis

#### 13. Profitability Ratios

- **Gross Margin**: `(Revenue - COGS) / Revenue × 100%`
- **Operating Margin**: `Operating Income / Revenue × 100%`
- **Net Margin**: `Net Income / Revenue × 100%`
- **ROE**: `Net Income / Shareholders' Equity × 100%`
- **ROA**: `Net Income / Total Assets × 100%`
- **Use Cases**: Company analysis, peer comparison
- **Complexity**: Low
- **Estimated Time**: 2-3 hours (all ratios)

#### 14. Liquidity Ratios

#### 15. Liquidity Ratios

- **Current Ratio**: `Current Assets / Current Liabilities`
- **Quick Ratio**: `(Current Assets - Inventory) / Current Liabilities`
- **Cash Ratio**: `Cash & Equivalents / Current Liabilities`
- **Use Cases**: Credit analysis, financial health assessment
- **Complexity**: Low
- **Estimated Time**: 2 hours (all ratios)



---

## 📋 Implementation Priority

### Tier 1: Very Low Complexity (1 hour each)

1. Simple Interest
2. ROI
3. Total Interest Paid
4. Interest-Only Loan Payment
5. Current Yield
6. Straight-Line Depreciation
7. Cross Rate
8. Currency Conversion with Fees

### Tier 2: Low Complexity (2-3 hours each)

9. Payback Period
10. Remaining Balance
11. Option Payoffs
12. Profitability Ratios
13. Liquidity Ratios

9. Holding Period Return
10. Payback Period
11. Remaining Balance
12. Expected Return

9. Holding Period Return
10. Payback Period
11. Remaining Balance
12. Option Payoffs
13. Profitability Ratios
14. Liquidity Ratios

9. Holding Period Return
10. Payback Period
11. Remaining Balance
12. Option Payoffs
13. Expected Return
14. Profitability Ratios

---

## 🏁 Total Estimated Effort

- **Tier 1**: ~8 functions, ~8-10 hours
- **Tier 2**: ~8 functions, ~16-20 hours
- **Total**: ~16 functions, ~24-30 hours

These quick wins will significantly expand Monetra's capabilities with minimal development effort!
