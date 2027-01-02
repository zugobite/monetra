# Financial API Reference

Monetra provides financial calculation functions for compound interest, loan amortization, investment analysis, and option payoff using integer-based arithmetic.

Monetra provides financial calculation functions for compound interest, loan amortization, investment analysis, and financial ratios using integer-based arithmetic.

---

## Table of Contents

- [Compound Interest](#compound)
  - [futureValue()](#futurevalue)
  - [presentValue()](#presentvalue)
- [Simple Interest](#simple)
  - [simpleInterest()](#simpleinterest)
  - [simpleInterestTotal()](#simpleinteresttotal)
- [Loan Calculations](#loans)
  - [pmt()](#pmt)
  - [loan()](#loan)
  - [remainingBalance()](#remainingbalance)
- [Investment Analysis](#investment)
  - [roi()](#roi)
  - [holdingPeriodReturn()](#holdingperiodreturn)
  - [currentYield()](#currentyield)
  - [npv()](#npv)
  - [irr()](#irr)
  - [expectedReturn()](#expectedreturn)
  - [validateScenarios()](#validatescenarios)
  - [paybackPeriod()](#paybackperiod)
  - [paybackPeriodUneven()](#paybackperioduneven)
- [Asset Management](#asset-management)
  - [straightLineDepreciation()](#straightlinedepreciation)
  - [Other depreciation methods](#other-depreciation)
- [Revenue Recognition](../guides/compliance.md#revenue-recognition)
- [Options](#options)
  - [optionPayoff()](#optionpayoff)
  - [optionProfit()](#optionprofit)
  - [optionBreakeven()](#optionbreakeven)
- [Financial Ratios](#ratios)
  - [debtToEquity()](#debttoequity)
  - [debtToAssets()](#debttoassets)
  - [interestCoverage()](#interestcoverage)
  - [equityMultiplier()](#equitymultiplier)
  - [leverageRatios()](#leverageratios)
  - [grossMargin()](#grossmargin)
  - [operatingMargin()](#operatingmargin)
  - [netMargin()](#netmargin)
  - [returnOnEquity()](#returnonequity)
  - [returnOnAssets()](#returnonassets)
  - [profitabilityRatios()](#profitabilityratios)
  - [Interpreting profitability ratios](#interpreting-profitability)

  - [currentRatio()](#currentratio)
  - [quickRatio()](#quickratio)
  - [cashRatio()](#cashratio)
  - [liquidityRatios()](#liquidityratios)
- [Rate Utilities](#rates)

---

## Compound Interest {#compound}

### futureValue() {#futurevalue}

Calculates the future value of an investment with compound interest.

**Formula:** $FV = PV \times (1 + \frac{r}{n})^{n \times t}$

```typescript
function futureValue(
  presentValue: Money,
  options: {
    rate: number; // Annual interest rate (e.g., 0.07 for 7%)
    years: number; // Investment period
    compoundingPerYear?: number; // Compounding frequency (default: 12)
    rounding?: RoundingMode; // Rounding strategy (default: HALF_EVEN)
  }
): Money;
```

**Alias:** `compound()`

**Parameters:**

- `presentValue` - Initial investment amount
- `options.rate` - Annual interest rate as decimal
- `options.years` - Investment duration in years
- `options.compoundingPerYear` - How often interest compounds (default: 12). Must be a finite number greater than zero. Zero is rejected because `n = 0` would make the compound factor `1` and return the original amount.
- `options.rounding` - Rounding mode for calculations

**Returns:** Future value as `Money`

The result is exact and rounded once. If the term ends within a compounding period, the factor is irrational, and is calculated with more digits than the amount has.

**Examples:**

<details open>
<summary><strong>TypeScript</strong></summary>

```typescript
import { money, futureValue, RoundingMode } from "monetra";

const principal = money("10000.00", "USD");

// 7% annual interest, compounded monthly, for 10 years
const future = futureValue(principal, {
  rate: 0.07,
  years: 10,
  compoundingPerYear: 12,
});
console.log(future.format()); // "$20,096.61"

// Compare compounding frequencies
const yearly = futureValue(principal, {
  rate: 0.07,
  years: 10,
  compoundingPerYear: 1,
});
const quarterly = futureValue(principal, {
  rate: 0.07,
  years: 10,
  compoundingPerYear: 4,
});
const monthly = futureValue(principal, {
  rate: 0.07,
  years: 10,
  compoundingPerYear: 12,
});
const daily = futureValue(principal, {
  rate: 0.07,
  years: 10,
  compoundingPerYear: 365,
});

console.log("Yearly:   ", yearly.format()); // "$19,671.51"
console.log("Quarterly:", quarterly.format()); // "$20,015.97"
console.log("Monthly:  ", monthly.format()); // "$20,096.61"
console.log("Daily:    ", daily.format()); // "$20,136.18"
```

</details>

<details>
<summary><strong>JavaScript (ESM)</strong></summary>

```javascript
import { money, futureValue } from "monetra";

const principal = money("5000.00", "USD");

// How much will $5,000 grow to in 5 years at 5% interest?
const result = futureValue(principal, {
  rate: 0.05,
  years: 5,
});
console.log(`$5,000 becomes ${result.format()} after 5 years`);
// "$5,000 becomes $6,416.79 after 5 years"
```

</details>

<details>
<summary><strong>React.js</strong></summary>

```tsx
import React, { useState, useMemo } from "react";
import { money, futureValue, Money } from "monetra";

function InvestmentCalculator() {
  const [principal, setPrincipal] = useState("10000");
  const [rate, setRate] = useState("7");
  const [years, setYears] = useState("10");

  const result = useMemo(() => {
    try {
      const pv = money(principal, "USD");
      return futureValue(pv, {
        rate: parseFloat(rate) / 100,
        years: parseInt(years),
      });
    } catch {
      return null;
    }
  }, [principal, rate, years]);

  return (
    <div className="calculator">
      <h2>Investment Growth Calculator</h2>

      <label>
        Principal: $
        <input
          type="number"
          value={principal}
          onChange={(e) => setPrincipal(e.target.value)}
        />
      </label>

      <label>
        Annual Rate:
        <input
          type="number"
          value={rate}
          onChange={(e) => setRate(e.target.value)}
        />
        %
      </label>

      <label>
        Years:
        <input
          type="number"
          value={years}
          onChange={(e) => setYears(e.target.value)}
        />
      </label>

      {result && (
        <div className="result">
          <strong>Future Value: {result.format()}</strong>
        </div>
      )}
    </div>
  );
}
```

</details>

<details>
<summary><strong>Vue.js</strong></summary>

```vue
<script setup lang="ts">
import { ref, computed } from "vue";
import { money, futureValue } from "monetra";

const principal = ref("10000");
const rate = ref("7");
const years = ref("10");

const result = computed(() => {
  try {
    const pv = money(principal.value, "USD");
    return futureValue(pv, {
      rate: parseFloat(rate.value) / 100,
      years: parseInt(years.value),
    });
  } catch {
    return null;
  }
});
</script>

<template>
  <div class="calculator">
    <h2>Investment Calculator</h2>
    <div>
      <label>Principal: $<input v-model="principal" type="number" /></label>
    </div>
    <div>
      <label>Rate: <input v-model="rate" type="number" />%</label>
    </div>
    <div>
      <label>Years: <input v-model="years" type="number" /></label>
    </div>
    <div v-if="result">
      <strong>Future Value: {{ result.format() }}</strong>
    </div>
  </div>
</template>
```

</details>

<details>
<summary><strong>Node.js</strong></summary>

```javascript
import { money, futureValue } from "monetra";

// Retirement planning endpoint
app.get("/api/retirement/projection", (req, res) => {
  const {
    currentSavings,
    annualContribution,
    yearsToRetirement,
    expectedReturn,
  } = req.query;

  const current = money(currentSavings, "USD");
  const rate = parseFloat(expectedReturn) / 100;
  const years = parseInt(yearsToRetirement);

  // Project growth of current savings
  const currentGrowth = futureValue(current, { rate, years });

  // Calculate future value of annual contributions (annuity)
  // For simplicity, we'll sum yearly contributions with their growth
  let contributionsGrowth = Money.zero("USD");
  const annualAmount = money(annualContribution, "USD");

  for (let y = 0; y < years; y++) {
    const yearsToGrow = years - y;
    contributionsGrowth = contributionsGrowth.add(
      futureValue(annualAmount, { rate, years: yearsToGrow })
    );
  }

  const totalProjected = currentGrowth.add(contributionsGrowth);

  res.json({
    currentSavingsGrowth: currentGrowth.format(),
    contributionsGrowth: contributionsGrowth.format(),
    totalProjected: totalProjected.format(),
  });
});
```

</details>

---

### presentValue() {#presentvalue}

Calculates the present value of a future amount (discounting).

**Formula:** $PV = \frac{FV}{(1 + \frac{r}{n})^{n \times t}}$

```typescript
function presentValue(
  futureValue: Money,
  options: {
    rate: number;
    years: number;
    compoundingPerYear?: number;
    rounding?: RoundingMode;
  }
): Money;
```

**Alias:** `discount()`

**Parameters:**

- `futureValue` - Target future amount
- `options` - Same as `futureValue()`

**Returns:** Present value as `Money`

**Examples:**

```typescript
import { money, presentValue } from "monetra";

// How much do I need to invest today to have $100,000 in 20 years?
const target = money("100000.00", "USD");
const needed = presentValue(target, {
  rate: 0.06, // 6% expected return
  years: 20,
});
console.log(needed.format()); // "$30,209.61"

// If you want $1,000,000 at retirement in 30 years...
const million = money("1000000.00", "USD");
const todayNeed = presentValue(million, {
  rate: 0.07,
  years: 30,
});
console.log(`Invest ${todayNeed.format()} today to become a millionaire`);
// "Invest $131,367.12 today to become a millionaire"
```

---

## Simple Interest {#simple}

Simple interest calculations for short-term loans and basic interest computations.

### simpleInterest() {#simpleinterest}

Calculates the simple interest earned on a principal amount.

**Formula:** $Interest = P \times r \times t$

```typescript
function simpleInterest(
  principal: Money,
  options: {
    rate: Rate; // Annual interest rate
    years: number; // Time period in years
    rounding?: RoundingMode; // Rounding strategy (default: HALF_EVEN)
  }
): Money;
```

**Parameters:**

- `principal` - The principal amount as Money
- `options.rate` - Annual interest rate as Rate object
- `options.years` - Time period in years (can be fractional)
- `options.rounding` - Rounding mode for calculations

**Returns:** Interest amount as `Money`

**Examples:**

<details open>
<summary><strong>TypeScript</strong></summary>

```typescript
import { Money, Rate, simpleInterest } from "monetra";

const principal = Money.fromMajor("1000.00", "USD");
const rate = Rate.percent(5); // 5% annual rate

// Calculate interest for 2 years
const interest = simpleInterest(principal, { rate, years: 2 });
console.log(interest.format()); // "$100.00"

// Short-term loan: 6 months at 8% annual rate
const shortTerm = simpleInterest(principal, {
  rate: Rate.percent(8),
  years: 0.5, // 6 months
});
console.log(shortTerm.format()); // "$40.00"

// Bond accrued interest between coupon payments
const bondPrincipal = Money.fromMajor("10000.00", "USD");
const accruedInterest = simpleInterest(bondPrincipal, {
  rate: Rate.percent(4.5),
  years: 91 / 365, // 91 days between payments
});
console.log(accruedInterest.format()); // "$112.19"
```

</details>

### simpleInterestTotal() {#simpleinteresttotal}

Calculates the total amount (principal + simple interest).

**Formula:** $Total = P \times (1 + r \times t)$

```typescript
function simpleInterestTotal(
  principal: Money,
  options: {
    rate: Rate; // Annual interest rate
    years: number; // Time period in years
    rounding?: RoundingMode; // Rounding strategy (default: HALF_EVEN)
  }
): Money;
```

**Parameters:**

- `principal` - The principal amount as Money
- `options.rate` - Annual interest rate as Rate object
- `options.years` - Time period in years (can be fractional)
- `options.rounding` - Rounding mode for calculations

**Returns:** Total amount (principal + interest) as `Money`

**Examples:**

<details open>
<summary><strong>TypeScript</strong></summary>

```typescript
import {
  futureValue,
  Money,
  Rate,
  simpleInterest,
  simpleInterestTotal,
} from "monetra";

const principal = Money.fromMajor("1000.00", "USD");
const rate = Rate.percent(5);

// Total amount after 2 years
const total = simpleInterestTotal(principal, { rate, years: 2 });
console.log(total.format()); // "$1,100.00"

// Compare simple vs compound interest
const simpleTotal = simpleInterestTotal(principal, {
  rate: Rate.percent(7),
  years: 10,
});
const compoundTotal = futureValue(principal, {
  rate: 0.07,
  years: 10,
  compoundingPerYear: 1,
});

console.log("Simple:  ", simpleTotal.format()); // "$1,700.00"
console.log("Compound:", compoundTotal.format()); // "$1,967.15"

// Relationship verification
const interest = simpleInterest(principal, { rate, years: 2 });
const totalCheck = principal.add(interest);
const directTotal = simpleInterestTotal(principal, { rate, years: 2 });

console.log(totalCheck.equals(directTotal)); // true
```

</details>

---

## Loan Calculations {#loans}

### pmt() {#pmt}

Calculates the periodic payment amount for a loan.

**Formula:** $PMT = P \times \frac{r(1+r)^n}{(1+r)^n - 1}$

```typescript
function pmt(options: {
  principal: Money; // Loan amount
  annualRate: number; // Annual interest rate (e.g., 0.05 for 5%)
  periods: number; // Total number of payments
  periodsPerYear?: number; // Payments per year (default: 12)
  rounding?: RoundingMode; // Rounding strategy
}): Money;
```

**Parameters:**

- `principal` - Loan amount
- `annualRate` - Annual interest rate as decimal
- `periods` - Total number of payment periods
- `periodsPerYear` - Payments per year (12 = monthly, 52 = weekly)
- `rounding` - Rounding mode

**Returns:** Payment amount as `Money`

**Examples:**

<details open>
<summary><strong>TypeScript</strong></summary>

```typescript
import { money, pmt, RoundingMode } from "monetra";

// Mortgage: $250,000 at 6.5% for 30 years
const mortgage = pmt({
  principal: money("250000.00", "USD"),
  annualRate: 0.065,
  periods: 360, // 30 years * 12 months
  periodsPerYear: 12,
});
console.log(`Monthly mortgage payment: ${mortgage.format()}`);
// "Monthly mortgage payment: $1,580.17"

// Car loan: $35,000 at 7% for 5 years
const carPayment = pmt({
  principal: money("35000.00", "USD"),
  annualRate: 0.07,
  periods: 60, // 5 years * 12 months
});
console.log(`Monthly car payment: ${carPayment.format()}`);
// "Monthly car payment: $693.02"

// Interest-free financing
const zeroInterest = pmt({
  principal: money("1200.00", "USD"),
  annualRate: 0,
  periods: 12,
});
console.log(`Monthly (0% APR): ${zeroInterest.format()}`);
// "Monthly (0% APR): $100.00"
```

</details>

<details>
<summary><strong>React.js</strong></summary>

```tsx
import React, { useState, useMemo } from "react";
import { money, pmt } from "monetra";

function MortgageCalculator() {
  const [loanAmount, setLoanAmount] = useState("250000");
  const [interestRate, setInterestRate] = useState("6.5");
  const [loanTermYears, setLoanTermYears] = useState("30");

  const monthlyPayment = useMemo(() => {
    try {
      return pmt({
        principal: money(loanAmount, "USD"),
        annualRate: parseFloat(interestRate) / 100,
        periods: parseInt(loanTermYears) * 12,
      });
    } catch {
      return null;
    }
  }, [loanAmount, interestRate, loanTermYears]);

  const totalCost = monthlyPayment
    ? monthlyPayment.multiply(parseInt(loanTermYears) * 12)
    : null;

  const totalInterest =
    totalCost && loanAmount
      ? totalCost.subtract(money(loanAmount, "USD"))
      : null;

  return (
    <div className="mortgage-calc">
      <h2>Mortgage Calculator</h2>

      <div className="inputs">
        <label>
          Loan Amount: $
          <input
            type="number"
            value={loanAmount}
            onChange={(e) => setLoanAmount(e.target.value)}
          />
        </label>

        <label>
          Interest Rate:
          <input
            type="number"
            step="0.1"
            value={interestRate}
            onChange={(e) => setInterestRate(e.target.value)}
          />
          %
        </label>

        <label>
          Term:
          <select
            value={loanTermYears}
            onChange={(e) => setLoanTermYears(e.target.value)}
          >
            <option value="15">15 years</option>
            <option value="20">20 years</option>
            <option value="30">30 years</option>
          </select>
        </label>
      </div>

      {monthlyPayment && (
        <div className="results">
          <div className="monthly">
            <span>Monthly Payment</span>
            <strong>{monthlyPayment.format()}</strong>
          </div>
          <div className="total-interest">
            <span>Total Interest</span>
            <strong>{totalInterest?.format()}</strong>
          </div>
          <div className="total-cost">
            <span>Total Cost</span>
            <strong>{totalCost?.format()}</strong>
          </div>
        </div>
      )}
    </div>
  );
}
```

</details>

---

### loan() {#loan}

Generates a complete loan amortization schedule.

```typescript
function loan(options: {
  principal: Money;
  annualRate: number;
  periods: number;
  periodsPerYear?: number;
  rounding?: RoundingMode;
}): LoanScheduleEntry[];
```

**Returns:** Array of `LoanScheduleEntry` objects

```typescript
interface LoanScheduleEntry {
  period: number; // Payment number (1, 2, 3, ...)
  payment: Money; // Total payment amount
  principal: Money; // Principal portion of payment
  interest: Money; // Interest portion of payment
  balance: Money; // Remaining balance after payment
}
```

**Examples:**

<details open>
<summary><strong>TypeScript</strong></summary>

```typescript
import { loan, money, Money } from "monetra";

// Generate amortization schedule for $10,000 loan at 5% for 12 months
const schedule = loan({
  principal: money("10000.00", "USD"),
  annualRate: 0.05,
  periods: 12,
});

// Print schedule
console.log("Period | Payment   | Principal | Interest | Balance");
console.log("-------|-----------|-----------|----------|----------");

schedule.forEach((entry) => {
  console.log(
    `${String(entry.period).padStart(6)} | ` +
      `${entry.payment.format().padStart(9)} | ` +
      `${entry.principal.format().padStart(9)} | ` +
      `${entry.interest.format().padStart(8)} | ` +
      `${entry.balance.format().padStart(9)}`
  );
});

/*
Period | Payment   | Principal | Interest | Balance
-------|-----------|-----------|----------|----------
     1 |   $856.07 |   $814.40 |   $41.67 | $9,185.60
     2 |   $856.07 |   $817.80 |   $38.27 | $8,367.80
     3 |   $856.07 |   $821.21 |   $34.87 | $7,546.59
   ...
    12 |   $856.07 |   $852.52 |    $3.55 |     $0.00
*/

// Summary statistics
const totalPayments = schedule.reduce(
  (sum, e) => sum.add(e.payment),
  Money.zero("USD")
);
const totalInterest = schedule.reduce(
  (sum, e) => sum.add(e.interest),
  Money.zero("USD")
);

console.log(`Total Payments: ${totalPayments.format()}`);
console.log(`Total Interest: ${totalInterest.format()}`);
```

</details>

<details>
<summary><strong>Node.js</strong></summary>

```javascript
import { money, loan, Money } from "monetra";
import express from "express";

const app = express();

app.get("/api/loan/amortization", (req, res) => {
  const { principal, rate, months } = req.query;

  const schedule = loan({
    principal: money(principal, "USD"),
    annualRate: parseFloat(rate) / 100,
    periods: parseInt(months),
  });

  // Calculate summary
  const totalPrincipal = money(principal, "USD");
  const totalInterest = schedule.reduce(
    (sum, e) => sum.add(e.interest),
    Money.zero("USD")
  );
  const totalCost = totalPrincipal.add(totalInterest);

  res.json({
    monthlyPayment: schedule[0].payment.format(),
    summary: {
      principal: totalPrincipal.format(),
      totalInterest: totalInterest.format(),
      totalCost: totalCost.format(),
      numberOfPayments: schedule.length,
    },
    schedule: schedule.map((entry) => ({
      period: entry.period,
      payment: entry.payment.format(),
      principal: entry.principal.format(),
      interest: entry.interest.format(),
      balance: entry.balance.format(),
    })),
  });
});
```

</details>

<details>
<summary><strong>Vue.js</strong></summary>

```vue
<script setup lang="ts">
import { ref, computed } from "vue";
import { money, loan, Money } from "monetra";

const principal = ref("10000");
const rate = ref("5");
const months = ref("12");

const schedule = computed(() => {
  try {
    return loan({
      principal: money(principal.value, "USD"),
      annualRate: parseFloat(rate.value) / 100,
      periods: parseInt(months.value),
    });
  } catch {
    return [];
  }
});

const totalInterest = computed(() =>
  schedule.value.reduce((sum, e) => sum.add(e.interest), Money.zero("USD"))
);
</script>

<template>
  <div class="amortization">
    <h2>Loan Amortization</h2>

    <div class="inputs">
      <input v-model="principal" placeholder="Principal" type="number" />
      <input v-model="rate" placeholder="Rate %" type="number" step="0.1" />
      <input v-model="months" placeholder="Months" type="number" />
    </div>

    <div v-if="schedule.length" class="summary">
      <p>Monthly Payment: {{ schedule[0].payment.format() }}</p>
      <p>Total Interest: {{ totalInterest.format() }}</p>
    </div>

    <table v-if="schedule.length">
      <thead>
        <tr>
          <th>#</th>
          <th>Payment</th>
          <th>Principal</th>
          <th>Interest</th>
          <th>Balance</th>
        </tr>
      </thead>
      <tbody>
        <tr v-for="entry in schedule" :key="entry.period">
          <td>{{ entry.period }}</td>
          <td>{{ entry.payment.format() }}</td>
          <td>{{ entry.principal.format() }}</td>
          <td>{{ entry.interest.format() }}</td>
          <td>{{ entry.balance.format() }}</td>
        </tr>
      </tbody>
    </table>
  </div>
</template>
```

</details>

---

### remainingBalance() {#remainingbalance}

Remaining principal after a given number of payments on a fully amortizing loan.

The textbook formula is the unrounded outstanding balance:

$$\text{Balance} = P \times \frac{(1 + r)^n - (1 + r)^p}{(1 + r)^n - 1}$$

When the periodic rate is zero this reduces to $P \times (n - p) / n$.

`loan()` does not use that formula. It rounds the level payment to the currency's minor units, rounds interest on the running balance each period (`HALF_EVEN` by default), and adjusts the final payment so the balance is exactly zero. Those steps diverge from the closed form, so `remainingBalance()` walks the same amortization and returns the balance `loan()` publishes at that period.

Two cases where the rounded closed form and the schedule disagree:

- Zero interest, $100.01 over 2 payments. Half of $100.01 rounds to $50.00, but the schedule balance after the first payment is $50.01. The leftover cent stays on the principal until the last payment.
- $10,000 at 5% for 12 months. After the first payment the closed form rounds to $9,185.59 and the schedule balance is $9,185.60.

`paymentsMade: 0` returns the original principal. The final payment returns zero.

```typescript
function remainingBalance(options: {
  principal: Money;
  annualRate: number; // e.g., 0.05 for 5%
  totalPeriods: number; // Total number of payments
  paymentsMade: number; // Payments already made
  periodsPerYear?: number; // Default: 12 (monthly)
  rounding?: RoundingMode; // Default: HALF_EVEN, same as loan()
}): Money;
```

**Returns:** Remaining principal as `Money`

**Throws:** `InvalidArgumentError` if `totalPeriods` is not a positive integer, `paymentsMade` is not an integer from 0 through `totalPeriods`, `periodsPerYear` is not positive, or `annualRate` is not finite.

**Examples:**

<details open>
<summary><strong>TypeScript</strong></summary>

```typescript
import { money, loan, remainingBalance } from "monetra";

const principal = money("10000.00", "USD");

// Payoff quote after the first monthly payment
const balance = remainingBalance({
  principal,
  annualRate: 0.05,
  totalPeriods: 12,
  paymentsMade: 1,
});
console.log(balance.format()); // "$9,185.60"

// Same figure as the amortization schedule
const schedule = loan({
  principal,
  annualRate: 0.05,
  periods: 12,
});
console.log(schedule[0].balance.format()); // "$9,185.60"
```

</details>

---

### totalInterest() {#totalinterest}

Calculates the total interest paid over the life of a loan using the payment formula.

**Formula:** $\text{Total Interest} = (PMT \times n) - P$

```typescript
function totalInterest(options: {
  principal: Money; // Loan amount
  annualRate: number; // Annual interest rate (e.g., 0.05 for 5%)
  periods: number; // Total number of payments
  periodsPerYear?: number; // Payments per year (default: 12)
  rounding?: RoundingMode; // Rounding strategy
}): Money;
```

**Parameters:**

- `principal` - Loan amount
- `annualRate` - Annual interest rate as decimal
- `periods` - Total number of payment periods
- `periodsPerYear` - Payments per year (12 = monthly, 52 = weekly)
- `rounding` - Rounding mode

**Returns:** Total interest as `Money`

**Examples:**

<details open>
<summary><strong>TypeScript</strong></summary>

```typescript
import { money, totalInterest } from "monetra";

// Calculate total interest on a $10,000 loan at 5% for 12 months
const interest = totalInterest({
  principal: money("10000.00", "USD"),
  annualRate: 0.05,
  periods: 12,
});
console.log(`Total interest: ${interest.format()}`); // "Total interest: $272.84"

// Compare loan offers
const offer1 = totalInterest({
  principal: money("25000.00", "USD"),
  annualRate: 0.049, // 4.9%
  periods: 60,
});
const offer2 = totalInterest({
  principal: money("25000.00", "USD"),
  annualRate: 0.059, // 5.9%
  periods: 48,
});

console.log(`Offer 1 (4.9% / 60 mo): ${offer1.format()}`);
console.log(`Offer 2 (5.9% / 48 mo): ${offer2.format()}`);
// Compare to find the cheaper option
```

</details>

<details>
<summary><strong>JavaScript (ESM)</strong></summary>

```javascript
import { money, totalInterest } from "monetra";

// Zero-interest loan returns zero
const zeroInterest = totalInterest({
  principal: money("5000.00", "USD"),
  annualRate: 0,
  periods: 24,
});
console.log(`Interest on 0% loan: ${zeroInterest.format()}`); // "$0.00"
```

</details>

---

### totalInterestFromSchedule() {#totalinterestfromschedule}

Sums the interest column from an existing loan amortization schedule.

```typescript
function totalInterestFromSchedule(schedule: LoanScheduleEntry[]): Money;
```

**Parameters:**

- `schedule` - Array of `LoanScheduleEntry` objects from `loan()`

**Returns:** Total interest as `Money`

**Throws:** `InvalidArgumentError` if schedule is empty

**Examples:**

<details open>
<summary><strong>TypeScript</strong></summary>

```typescript
import { money, loan, totalInterestFromSchedule } from "monetra";

// Generate schedule then calculate total interest
const schedule = loan({
  principal: money("10000.00", "USD"),
  annualRate: 0.05,
  periods: 12,
});

const interest = totalInterestFromSchedule(schedule);
console.log(`Total interest from schedule: ${interest.format()}`);
// "Total interest from schedule: $272.84"
```

</details>

::: tip When to use which?

- Use `totalInterest()` for a quick calculation without generating a full schedule
- Use `totalInterestFromSchedule()` when you already have a schedule and need the interest total
  :::

---

### interestOnlyPayment() {#interestonlypayment}

Calculates the periodic payment for an interest-only loan.

**Formula:** $Payment = Principal \times \frac{Annual Rate}{Periods Per Year}$

```typescript
function interestOnlyPayment(options: {
  principal: Money;
  annualRate: number; // e.g., 0.05 for 5%
  periodsPerYear?: number; // Default: 12 (monthly)
  rounding?: RoundingMode;
}): Money;
```

**Parameters:**

- `principal` - Loan amount
- `annualRate` - Annual interest rate as decimal
- `periodsPerYear` - Payments per year (default: 12)
- `rounding` - Rounding mode

**Returns:** Periodic interest payment as `Money`

**Examples:**

```typescript
import { money, interestOnlyPayment } from "monetra";

const principal = money("100000.00", "USD");

// Monthly interest payment at 6% annual rate
const payment = interestOnlyPayment({
  principal,
  annualRate: 0.06,
  periodsPerYear: 12,
});
console.log(payment.format()); // "$500.00"
```

---

## Investment Analysis {#investment}

### roi() {#roi}

Calculates the Return on Investment (ROI).

**Formula:** $ROI = \frac{Final Value - Initial Value}{Initial Value}$

```typescript
function roi(initialValue: Money, finalValue: Money): number;
```

**Parameters:**

- `initialValue` - The initial investment cost
- `finalValue` - The final value of the investment

**Returns:** ROI as a decimal (e.g., 0.15 for 15%)

**Examples:**

```typescript
import { money, roi } from "monetra";

const initial = money("1000.00", "USD");
const final = money("1150.00", "USD");

const result = roi(initial, final);
console.log(`ROI: ${(result * 100).toFixed(2)}%`); // "ROI: 15.00%"
```

### holdingPeriodReturn() {#holdingperiodreturn}

Calculates the holding period return (HPR), the total return on an investment over the time it was held. The result includes price change and income such as dividends or interest.

**This return is not annualized.** `0.12` means 12% over the whole holding period, whether that period was a month or several years. It is not a yearly rate.

**Formula:** $HPR = \frac{Ending\ Value - Beginning\ Value + Income}{Beginning\ Value}$

```typescript
interface HoldingPeriodOptions {
  beginningValue: Money;
  endingValue: Money;
  income?: Money; // Dividends, interest, etc. Defaults to 0.
}

function holdingPeriodReturn(options: HoldingPeriodOptions): number;
```

**Parameters:**

- `beginningValue` - Value of the position when it was acquired. Must be positive.
- `endingValue` - Value of the position at the end of the holding period.
- `income` - Cash income received while the position was held. Defaults to zero in the same currency as `beginningValue`.

All `Money` inputs must use the same currency.

**Returns:** Holding period return as a decimal (e.g., 0.12 for a 12% total return). Not an annualized rate.

**Throws:**

- `CurrencyMismatchError` if the inputs do not share a currency
- `InvalidArgumentError` if `beginningValue` is zero or negative

**Examples:**

```typescript
import { money, holdingPeriodReturn } from "monetra";

// Bought at $1,000, sold at $1,100, and received $20 of dividends.
// (1100 - 1000 + 20) / 1000 = 0.12
const hpr = holdingPeriodReturn({
  beginningValue: money("1000.00", "USD"),
  endingValue: money("1100.00", "USD"),
  income: money("20.00", "USD"),
});
console.log(`Holding period return: ${(hpr * 100).toFixed(2)}%`);
// "Holding period return: 12.00%"
// 12% for the period held, not an annual rate.

// A price decline is a negative return.
const loss = holdingPeriodReturn({
  beginningValue: money("1000.00", "USD"),
  endingValue: money("800.00", "USD"),
});
console.log(loss); // -0.2
```

### currentYield() {#currentyield}

Calculates the Current Yield of a bond.

**Formula:** $Current Yield = \frac{Annual Coupon Payment}{Current Market Price}$

```typescript
function currentYield(annualCoupon: Money, currentPrice: Money): number;
```

**Parameters:**

- `annualCoupon` - The total annual coupon payment
- `currentPrice` - The current market price of the bond

**Returns:** Current yield as a decimal (e.g., 0.05 for 5%)

**Throws:**

- `CurrencyMismatchError` if currencies differ
- `InvalidArgumentError` if price is zero or negative

**Examples:**

```typescript
import { money, currentYield } from "monetra";

const coupon = money("50.00", "USD");
const price = money("980.00", "USD");

const bondYield = currentYield(coupon, price);
console.log(`Current Yield: ${(bondYield * 100).toFixed(2)}%`); // "Current Yield: 5.10%"
```

### npv() {#npv}

Calculates the Net Present Value of a series of cash flows.

**Formula:** $NPV = \sum_{t=0}^{n} \frac{CF_t}{(1+r)^t}$

```typescript
function npv(discountRate: number, cashFlows: Money[]): Money;
```

**Parameters:**

- `discountRate` - Discount rate as decimal (e.g., 0.10 for 10%)
- `cashFlows` - Array of cash flows (first is typically negative - initial investment)

**Returns:** Net Present Value as `Money`

**Examples:**

<details open>
<summary><strong>TypeScript</strong></summary>

```typescript
import { money, npv } from "monetra";

// Investment: -$100,000 initial, then $30,000/year for 5 years
const cashFlows = [
  money("-100000", "USD"), // Initial investment (Year 0)
  money("30000", "USD"), // Year 1
  money("30000", "USD"), // Year 2
  money("35000", "USD"), // Year 3
  money("35000", "USD"), // Year 4
  money("40000", "USD"), // Year 5
];

// NPV at 10% discount rate
const netPV = npv(0.1, cashFlows);
console.log(`NPV: ${netPV.format()}`); // "NPV: $27,104.46"

// If NPV > 0, the investment is expected to be profitable
if (netPV.isPositive()) {
  console.log("Investment is attractive!");
}

// Compare different discount rates
const npv8 = npv(0.08, cashFlows);
const npv12 = npv(0.12, cashFlows);
const npv15 = npv(0.15, cashFlows);

console.log(`NPV at 8%:  ${npv8.format()}`); // "$34,231.44"
console.log(`NPV at 12%: ${npv12.format()}`); // "$20,554.05"
console.log(`NPV at 15%: ${npv15.format()}`); // "$11,682.77"
```

</details>

<details>
<summary><strong>JavaScript (ESM)</strong></summary>

```javascript
import { money, npv } from "monetra";

// Real estate investment analysis
const initialCost = money("-500000", "USD");
const yearlyRent = money("60000", "USD");
const salePrice = money("650000", "USD");

// 10-year holding period
const cashFlows = [
  initialCost,
  ...Array(9).fill(yearlyRent),
  yearlyRent.add(salePrice), // Year 10: rent + sale
];

const investmentNPV = npv(0.08, cashFlows);
console.log(`Investment NPV: ${investmentNPV.format()}`);
```

</details>

<details>
<summary><strong>Node.js</strong></summary>

```javascript
import { money, npv, Money } from "monetra";

// API endpoint for investment analysis
app.post("/api/investments/analyze", (req, res) => {
  const { initialInvestment, projectedReturns, discountRate } = req.body;

  const cashFlows = [
    money(initialInvestment, "USD").negate(),
    ...projectedReturns.map((r) => money(r, "USD")),
  ];

  const result = npv(discountRate, cashFlows);

  res.json({
    npv: result.format(),
    isPositive: result.isPositive(),
    recommendation: result.isPositive()
      ? "Investment appears profitable"
      : "Investment may not meet return requirements",
  });
});
```

</details>

---

### irr() {#irr}

Calculates the Internal Rate of Return for a series of cash flows.

```typescript
function irr(cashFlows: Money[], guess?: number): number;
```

**Parameters:**

- `cashFlows` - Array of cash flows (must have at least one sign change)
- `guess` - Initial guess for IRR (default: 0.1)

**Returns:** IRR as a decimal (e.g., 0.15 for 15%)

**Throws:** Error if IRR doesn't converge (uncommon cash flow patterns)

**Examples:**

<details open>
<summary><strong>TypeScript</strong></summary>

```typescript
import { money, irr, npv } from "monetra";

// Same investment as NPV example
const cashFlows = [
  money("-100000", "USD"), // Initial investment
  money("30000", "USD"), // Year 1
  money("30000", "USD"), // Year 2
  money("35000", "USD"), // Year 3
  money("35000", "USD"), // Year 4
  money("40000", "USD"), // Year 5
];

const internalRate = irr(cashFlows);
console.log(`IRR: ${(internalRate * 100).toFixed(2)}%`); // "IRR: 19.59%"

// Verify: NPV at IRR should be approximately 0
const verification = npv(internalRate, cashFlows);
console.log(`NPV at IRR: ${verification.format()}`); // "$0.00" (or very close)

// Decision rule: If IRR > required rate of return, accept
const requiredReturn = 0.15;
if (internalRate > requiredReturn) {
  console.log("Investment exceeds required return!");
}
```

</details>

<details>
<summary><strong>React.js</strong></summary>

```tsx
import React, { useState, useMemo } from "react";
import { money, irr, npv } from "monetra";

function IRRCalculator() {
  const [initialInvestment, setInitialInvestment] = useState("100000");
  const [annualReturns, setAnnualReturns] = useState([
    "30000",
    "30000",
    "35000",
    "35000",
    "40000",
  ]);

  const result = useMemo(() => {
    try {
      const cashFlows = [
        money(initialInvestment, "USD").negate(),
        ...annualReturns.filter((r) => r).map((r) => money(r, "USD")),
      ];

      const rate = irr(cashFlows);
      const netPV = npv(0.1, cashFlows);

      return { irr: rate, npv: netPV };
    } catch (e) {
      return null;
    }
  }, [initialInvestment, annualReturns]);

  const updateReturn = (index: number, value: string) => {
    const updated = [...annualReturns];
    updated[index] = value;
    setAnnualReturns(updated);
  };

  const addYear = () => setAnnualReturns([...annualReturns, ""]);

  return (
    <div className="irr-calculator">
      <h2>IRR Calculator</h2>

      <label>
        Initial Investment: $
        <input
          type="number"
          value={initialInvestment}
          onChange={(e) => setInitialInvestment(e.target.value)}
        />
      </label>

      <h3>Projected Annual Returns</h3>
      {annualReturns.map((ret, i) => (
        <label key={i}>
          Year {i + 1}: $
          <input
            type="number"
            value={ret}
            onChange={(e) => updateReturn(i, e.target.value)}
          />
        </label>
      ))}
      <button onClick={addYear}>+ Add Year</button>

      {result && (
        <div className="results">
          <p>
            <strong>IRR: {(result.irr * 100).toFixed(2)}%</strong>
          </p>
          <p>NPV (at 10%): {result.npv.format()}</p>
        </div>
      )}
    </div>
  );
}
```

</details>

---

### expectedReturn() {#expectedreturn}

Calculates the expected return of a set of scenarios.

**Formula:** $E(R) = \sum_{i} (P_i \times R_i)$

```typescript
interface Scenario {
  probability: number; // 0 to 1
  return: number; // Decimal return, negative for a loss
}

function expectedReturn(scenarios: Scenario[]): number;
```

**Parameters:**

- `scenarios` - Possible outcomes. Each probability is between 0 and 1, and the probabilities sum to 1.

**Returns:** Expected return as a decimal (e.g., 0.04 for 4%)

**Throws:**

- `InvalidArgumentError` if a probability is less than 0 or greater than 1
- `InvalidArgumentError` if the probabilities do not sum to 1
- `InvalidArgumentError` if a return is not a finite number

**Examples:**

```typescript
import { expectedReturn } from "monetra";

// 60% chance of +10%, 40% chance of -5%
const result = expectedReturn([
  { probability: 0.6, return: 0.1 },
  { probability: 0.4, return: -0.05 },
]);

console.log(`E(R): ${(result * 100).toFixed(2)}%`); // "E(R): 4.00%"
```

### validateScenarios() {#validatescenarios}

Checks that scenario probabilities form a valid distribution.

```typescript
function validateScenarios(scenarios: Scenario[]): boolean;
```

**Parameters:**

- `scenarios` - Possible outcomes to check

**Returns:** `true` when every probability is between 0 and 1 inclusive and the probabilities sum to 1 within a small tolerance. Returns `false` otherwise. Does not throw.

**Examples:**

```typescript
import { validateScenarios, expectedReturn } from "monetra";

const scenarios = [
  { probability: 0.6, return: 0.1 },
  { probability: 0.4, return: -0.05 },
];

if (validateScenarios(scenarios)) {
  console.log(expectedReturn(scenarios).toFixed(2)); // "0.04"
}
```

---

### paybackPeriod() {#paybackperiod}

Payback period for a uniform cash flow: how many periods it takes to recover an initial investment when every period pays the same amount.

**Formula:** $\text{Payback Period} = \frac{\text{Initial Investment}}{\text{Periodic Cash Flow}}$

```typescript
function paybackPeriod(
  initialInvestment: Money,
  annualCashFlow: Money,
): number;
```

**Parameters:**

- `initialInvestment` - Positive amount to recover
- `annualCashFlow` - Constant positive cash flow each period

**Returns:** Periods required (typically years). May be fractional, for example `3.5`.

**Throws:**

- `CurrencyMismatchError` if the amounts use different currencies
- `InvalidArgumentError` if the investment is not positive
- `InvalidArgumentError` if the investment is never recovered (the periodic cash flow is zero or negative)

**Limitations:**

Payback period ignores the time value of money: a dollar received in a later period counts the same as a dollar received now. The uniform formula also has no project life, so it does not look at cash flows beyond the recovery point. For discounted analysis, use [`npv()`](#npv). Discounted payback period is not implemented.

**Examples:**

```typescript
import { money, paybackPeriod } from "monetra";

const investment = money("100000.00", "USD");
const annual = money("25000.00", "USD");

const years = paybackPeriod(investment, annual);
console.log(years); // 4
```

### paybackPeriodUneven() {#paybackperioduneven}

Payback period when cash flows differ by period. The function walks the series until the cumulative inflow recovers the investment, then interpolates inside the recovery period:

$\text{Payback} = A + \frac{B}{C}$

- $A$ — number of whole periods before the investment is recovered
- $B$ — amount still unrecovered at the start of the recovery period
- $C$ — cash flow during the recovery period

```typescript
function paybackPeriodUneven(
  initialInvestment: Money,
  cashFlows: Money[],
): number;
```

**Parameters:**

- `initialInvestment` - Positive amount to recover. Not included in `cashFlows`.
- `cashFlows` - Cash flow of each successive period, period 1 first

**Returns:** Periods required. `2.6` means the investment is recovered 0.6 of the way through the third period.

**Throws:**

- `CurrencyMismatchError` if any cash flow uses a different currency than the investment
- `InvalidArgumentError` if the investment is not positive
- `InvalidArgumentError` if the cumulative cash flows never recover the investment, including when `cashFlows` is empty

Zero or negative cash flows increase the unrecovered balance (or leave it unchanged). They are not used as the interpolation period.

**Limitations:**

Cash flows after the recovery period do not change the result. The metric also ignores the time value of money. For discounted analysis, use [`npv()`](#npv). Discounted payback period is not implemented.

**Examples:**

```typescript
import { money, paybackPeriodUneven } from "monetra";

// Cumulative inflow is 9,000 after three years.
// The remaining 1,000 is 0.2 of the fourth year's 5,000 → 3.2 years.
const years = paybackPeriodUneven(money("10000.00", "USD"), [
  money("2000.00", "USD"),
  money("3000.00", "USD"),
  money("4000.00", "USD"),
  money("5000.00", "USD"),
]);
console.log(years); // 3.2

// A later inflow is ignored once the investment has already been recovered.
const screened = paybackPeriodUneven(money("100.00", "USD"), [
  money("60.00", "USD"),
  money("40.00", "USD"),
  money("9999.00", "USD"),
]);
console.log(screened); // 2
```

---

## Asset Management {#asset-management}

### straightLineDepreciation() {#straightlinedepreciation}

Calculates straight-line depreciation for an asset.

**Formula:**
- Annual Depreciation = $\frac{Cost - Salvage Value}{Useful Life}$
- Book Value at Year N = $Cost - (Annual Depreciation \times N)$

The annual amount is rounded to the currency's minor unit, and the final year takes the remainder. The book value at the end of the useful life is always exactly the salvage value. For example, $100 over three years is $33.33, $33.33 and $33.34.

```typescript
function straightLineDepreciation(options: {
  cost: Money;
  salvageValue: Money;
  usefulLife: number; // in years
  rounding?: RoundingMode; // Default: HALF_EVEN
}): DepreciationResult;

interface DepreciationResult {
  annualDepreciation: Money;
  bookValueAtYear(year: number): Money;
  schedule(): { year: number; depreciation: Money; bookValue: Money }[];
}
```

**Parameters:**

- `options.cost` - Initial cost of the asset
- `options.salvageValue` - Estimated value at end of useful life
- `options.usefulLife` - Useful life in years
- `options.rounding` - Rounding mode for annual depreciation calculation

**Returns:** Object containing annual depreciation, book value calculator, and schedule generator.

**Throws:**

- `CurrencyMismatchError` if cost and salvage value currencies differ
- `InvalidArgumentError` if useful life is not positive or salvage value > cost

**Examples:**

```typescript
import { money, straightLineDepreciation } from "monetra";

const cost = money("10000.00", "USD");
const salvage = money("1000.00", "USD");
const life = 5;

const result = straightLineDepreciation({
  cost,
  salvageValue: salvage,
  usefulLife: life
});

console.log(`Annual Depreciation: ${result.annualDepreciation.format()}`);
// "Annual Depreciation: $1,800.00"

console.log(`Book Value Year 3: ${result.bookValueAtYear(3).format()}`);
// "Book Value Year 3: $4,600.00"

const schedule = result.schedule();
// [
//   { year: 1, depreciation: "$1,800.00", bookValue: "$8,200.00" },
//   ...
//   { year: 5, depreciation: "$1,800.00", bookValue: "$1,000.00" }
// ]
```

## Options {#options}

Long call and put values at expiration. Every `Money` argument must use the same currency. Payoff is floored at zero. Profit subtracts the premium paid, so it can be negative. The loss on a long option is limited to that premium.

```typescript
type OptionType = "call" | "put";

function optionPayoff(
  type: OptionType,
  spotPrice: Money,
  strikePrice: Money,
): Money;

function optionProfit(
  type: OptionType,
  spotPrice: Money,
  strikePrice: Money,
  premium: Money,
): Money;

function optionBreakeven(
  type: OptionType,
  strikePrice: Money,
  premium: Money,
): Money;
```

### optionPayoff() {#optionpayoff}

Intrinsic value at expiration.

**Formulas:**

- Call: $\max(S - K, 0)$
- Put: $\max(K - S, 0)$

**Returns:** Payoff as `Money`. Never negative. Out-of-the-money and at-the-money options return zero.

**Throws:**

- `CurrencyMismatchError` if spot and strike currencies differ
- `InvalidArgumentError` if `type` is not `call` or `put`

### optionProfit() {#optionprofit}

Payoff after the premium paid.

**Formula:** $\text{Profit} = \text{Payoff} - \text{Premium}$

**Returns:** Profit as `Money`. Negative when the payoff does not cover the premium, down to the premium paid.

**Throws:**

- `CurrencyMismatchError` if any Money inputs use different currencies
- `InvalidArgumentError` if `type` is not `call` or `put`

### optionBreakeven() {#optionbreakeven}

Spot price at which expiration profit is zero.

**Formulas:**

- Call: $K + \text{Premium}$
- Put: $K - \text{Premium}$

A long put whose premium is greater than the strike has no non-negative break-even price. The result is still strike minus premium, and it is negative.

**Throws:**

- `CurrencyMismatchError` if strike and premium currencies differ
- `InvalidArgumentError` if `type` is not `call` or `put`

**Examples:**

```typescript
import { money, optionBreakeven, optionPayoff, optionProfit } from "monetra";

const strike = money("100.00", "USD");
const premium = money("5.00", "USD");
const spot = money("110.00", "USD");

optionPayoff("call", spot, strike); // $10.00
optionProfit("call", spot, strike, premium); // $5.00
optionBreakeven("call", strike, premium); // $105.00

optionPayoff("put", spot, strike); // $0.00
optionProfit("put", spot, strike, premium); // -$5.00
optionBreakeven("put", strike, premium); // $95.00
```

## Financial Ratios {#ratios}

### debtToEquity() {#debttoequity}

Calculates the Debt-to-Equity (D/E) ratio.

**Formula:** $D/E = \frac{Total Debt}{Total Equity}$

```typescript
function debtToEquity(totalDebt: Money, totalEquity: Money): number;
```

**Returns:** Ratio as a number (e.g., 2.0 for 2:1)

### debtToAssets() {#debttoassets}

Calculates the Debt-to-Assets ratio.

**Formula:** $D/A = \frac{Total Debt}{Total Assets}$

```typescript
function debtToAssets(totalDebt: Money, totalAssets: Money): number;
```

**Returns:** Ratio as a number

### interestCoverage() {#interestcoverage}

Calculates the Interest Coverage ratio.

**Formula:** $ICR = \frac{EBIT}{Interest Expense}$

```typescript
function interestCoverage(ebit: Money, interestExpense: Money): number;
```

**Returns:** Ratio as a number (Infinity if interest expense is zero)

### equityMultiplier() {#equitymultiplier}

Calculates the Equity Multiplier.

**Formula:** $EM = \frac{Total Assets}{Total Equity}$

```typescript
function equityMultiplier(totalAssets: Money, totalEquity: Money): number;
```

**Returns:** Ratio as a number

### leverageRatios() {#leverageratios}

Calculates all leverage ratios at once.

```typescript
function leverageRatios(inputs: {
  totalDebt: Money;
  totalEquity: Money;
  totalAssets: Money;
  ebit: Money;
  interestExpense: Money;
}): LeverageResult;

interface LeverageResult {
  debtToEquity: number;
  debtToAssets: number;
  interestCoverage: number;
  equityMultiplier: number;
}
```

### grossMargin() {#grossmargin}

Share of revenue left after cost of goods sold.

**Formula:** $\text{Gross Margin} = \frac{\text{Revenue} - \text{COGS}}{\text{Revenue}}$

```typescript
function grossMargin(revenue: Money, cogs: Money): number;
```

**Returns:** Decimal (`0.38` for 38%). COGS is a positive cost. A negative result means goods were sold below cost.

**Throws:** `CurrencyMismatchError` when the currencies differ. `InvalidArgumentError` when revenue is zero.

### operatingMargin() {#operatingmargin}

Profit from core operations, before interest and tax, per dollar of revenue.

**Formula:** $\text{Operating Margin} = \frac{\text{Operating Income}}{\text{Revenue}}$

```typescript
function operatingMargin(revenue: Money, operatingIncome: Money): number;
```

**Returns:** Decimal. Negative operating income produces a negative margin.

**Throws:** `CurrencyMismatchError` when the currencies differ. `InvalidArgumentError` when revenue is zero.

### netMargin() {#netmargin}

Bottom-line profit after interest and tax, per dollar of revenue.

**Formula:** $\text{Net Margin} = \frac{\text{Net Income}}{\text{Revenue}}$

```typescript
function netMargin(revenue: Money, netIncome: Money): number;
```

**Returns:** Decimal. A net loss produces a negative margin.

**Throws:** `CurrencyMismatchError` when the currencies differ. `InvalidArgumentError` when revenue is zero.

### returnOnEquity() {#returnonequity}

Profit per dollar of shareholders' equity (ROE).

**Formula:** $\text{ROE} = \frac{\text{Net Income}}{\text{Shareholders' Equity}}$

```typescript
function returnOnEquity(netIncome: Money, equity: Money): number;
```

**Returns:** Decimal. Negative equity is accepted and inverts the sign.

**Throws:** `CurrencyMismatchError` when the currencies differ. `InvalidArgumentError` when equity is zero.

### returnOnAssets() {#returnonassets}

Profit per dollar of assets (ROA), independent of financing.

**Formula:** $\text{ROA} = \frac{\text{Net Income}}{\text{Total Assets}}$

```typescript
function returnOnAssets(netIncome: Money, totalAssets: Money): number;
```

**Returns:** Decimal. A net loss produces a negative ROA.

**Throws:** `CurrencyMismatchError` when the currencies differ. `InvalidArgumentError` when total assets are zero.

### profitabilityRatios() {#profitabilityratios}

Calculates all five profitability ratios from the amounts they need.

```typescript
function profitabilityRatios(
  income: IncomeStatement,
  balance: BalanceSheet,
): ProfitabilityResult;

interface IncomeStatement {
  revenue: Money;
  cogs: Money;
  operatingIncome: Money;
  netIncome: Money;
}

interface BalanceSheet {
  totalAssets: Money;
  shareholdersEquity: Money;
}

interface ProfitabilityResult {
  grossMargin: number;
  operatingMargin: number;
  netMargin: number;
  roe: number;
  roa: number;
}
```

```typescript
import { money, profitabilityRatios } from "monetra";

const ratios = profitabilityRatios(
  {
    revenue: money("12500000.00", "USD"),
    cogs: money("7750000.00", "USD"),
    operatingIncome: money("1875000.00", "USD"),
    netIncome: money("1000000.00", "USD"),
  },
  {
    totalAssets: money("8000000.00", "USD"),
    shareholdersEquity: money("4000000.00", "USD"),
  },
);

ratios.grossMargin; // 0.38
ratios.operatingMargin; // 0.15
ratios.netMargin; // 0.08
ratios.roe; // 0.25
ratios.roa; // 0.125
```

Every amount must use the same currency. The function does not convert.

### Interpreting profitability ratios {#interpreting-profitability}

All five functions return **decimals, not percentages**. `0.15` is 15%. Multiply by 100 only when presenting a figure. A ratio of `1` is 100% (for example, gross margin when COGS is zero). A ratio above `1` means the numerator exceeded the denominator.

Compare peers that share an industry, a reporting period, and accounting policies. A grocery gross margin near `0.25` and a software gross margin near `0.80` are both ordinary. They are not evidence that one firm is better run.

| Ratio | What a higher value usually means | What a negative value means |
| ----- | --------------------------------- | --------------------------- |
| Gross margin | More of each sales dollar survives the direct cost of goods | Goods were sold for less than their direct cost |
| Operating margin | Core operations keep more of each sales dollar after operating expenses, and before interest and tax | Operating expenses exceeded gross profit |
| Net margin | More of each sales dollar remains after interest, tax, and other non-operating items | The period was a net loss. A healthy gross margin can still end here when overhead, interest, or tax absorbs it |
| ROE | More profit per dollar of book equity. Strength can come from margins, from asset turnover, or from leverage | A net loss, **or** positive profit divided by negative equity |
| ROA | More profit per dollar of assets, whatever the mix of debt and equity | A net loss relative to the asset base |

**ROE and leverage.** ROE rises when the firm finances assets with debt instead of equity (see [equityMultiplier()](#equitymultiplier)). Read ROE next to leverage, not on its own. ROA is the fairer comparison when capital structures differ. Asset-heavy businesses (utilities, banks, manufacturers) normally post lower ROAs than asset-light ones.

**Sign convention.** Revenue and income are positive when the firm earned them and negative for a loss. COGS is a positive cost. Passing COGS already signed as a negative expense double-counts the subtraction and overstates gross margin.

**Negative equity.** Accumulated losses can drive shareholders' equity below zero. The ratio is still calculated. Profit divided by negative equity is a negative ROE even though the period itself made money. Say that explicitly when you report it. Zero equity and zero assets are undefined and throw `InvalidArgumentError`.

**Point in time vs. average.** Equity and assets are the balances you pass. Period-end balances are what the formulas use. If you want the common refinement of average equity or average assets, average the opening and closing balances yourself and pass that figure.

**Currency and period.** Mixed currencies throw `CurrencyMismatchError`. Ratios are not meaningful across a revenue figure in one currency and an equity figure in another, and this module does not convert. Use amounts from the same reporting period.

### currentRatio() {#currentratio}

Calculates the current ratio.

**Formula:** $\text{Current Ratio} = \frac{\text{Current Assets}}{\text{Current Liabilities}}$

```typescript
function currentRatio(currentAssets: Money, currentLiabilities: Money): number;
```

**Returns:** A dimensionless number, not a percentage. `2` means current assets cover current liabilities twice (2:1), not 200%.

**Zero liabilities:** Returns `Infinity`. A balance sheet with no short-term obligations is not liquidity-constrained, so the ratio is unbounded rather than an error. This is the same choice `interestCoverage()` makes when interest expense is zero. `Infinity` is also returned when current assets are zero. Currency is checked first, so a mismatched currency still throws when liabilities are zero. Only an exact zero denominator uses this path; a negative liability amount is divided normally.

### quickRatio() {#quickratio}

Calculates the quick (acid-test) ratio. Inventory is excluded because it is usually the least liquid current asset.

**Formula:** $\text{Quick Ratio} = \frac{\text{Current Assets} - \text{Inventory}}{\text{Current Liabilities}}$

```typescript
function quickRatio(
  currentAssets: Money,
  inventory: Money,
  currentLiabilities: Money,
): number;
```

**Returns:** A dimensionless number, not a percentage. The ratio is negative when inventory exceeds current assets.

**Zero liabilities:** Returns `Infinity`, including when quick assets are also zero. All three amounts must share a currency.

### cashRatio() {#cashratio}

Calculates the cash ratio, the most conservative liquidity measure. Only cash and cash equivalents count as coverage.

**Formula:** $\text{Cash Ratio} = \frac{\text{Cash and Cash Equivalents}}{\text{Current Liabilities}}$

```typescript
function cashRatio(cash: Money, currentLiabilities: Money): number;
```

**Returns:** A dimensionless number, not a percentage.

**Zero liabilities:** Returns `Infinity`, including when cash is also zero.

### liquidityRatios() {#liquidityratios}

Calculates the current, quick, and cash ratios together. Every amount must share one currency.

```typescript
function liquidityRatios(inputs: {
  currentAssets: Money;
  currentLiabilities: Money;
  inventory: Money;
  cash: Money;
}): LiquidityResult;

interface LiquidityResult {
  currentRatio: number;
  quickRatio: number;
  cashRatio: number;
}
```

**Healthy ranges.** These are rules of thumb for general credit analysis. Acceptable levels vary by industry: retailers and grocers often operate with lower current ratios than software or services firms, and cash ratios depend on how quickly receivables convert. Compare a company with its own history and with peers before treating a miss as distress.

| Ratio   | Healthy range |
| ------- | ------------- |
| Current | > 1.5         |
| Quick   | > 1.0         |
| Cash    | > 0.2         |

`HEALTHY_LIQUIDITY_RANGES` exports those three minimums (`currentRatio: 1.5`, `quickRatio: 1.0`, `cashRatio: 0.2`).

**Example:**

```typescript
import { money, liquidityRatios } from "monetra";

const ratios = liquidityRatios({
  currentAssets: money("450000.00", "USD"),
  inventory: money("120000.00", "USD"),
  cash: money("90000.00", "USD"),
  currentLiabilities: money("200000.00", "USD"),
});

ratios.currentRatio; // 2.25
ratios.quickRatio; // 1.65
ratios.cashRatio; // 0.45
```
## Rate Utilities {#rates}

The `Rate` class provides type-safe handling of interest rates to avoid confusion between percentage (5%) and decimal (0.05) representations.

### Rate Class

```typescript
class Rate {
  static percent(value: number | string): Rate;
  static decimal(value: number | string): Rate;
  static zero(): Rate;

  toPercent(): number;
  toDecimal(): number;
  toString(): string; // e.g., "5.5%"

  add(other: Rate): Rate;
  subtract(other: Rate): Rate;
  multiply(scalar: number): Rate;
  divide(divisor: number): Rate;

  equals(other: Rate): boolean;
  greaterThan(other: Rate): boolean;
  lessThan(other: Rate): boolean;
  isZero(): boolean;
  isNegative(): boolean;

  compoundFactor(periods: number): number; // (1 + r)^n
  periodic(periodsPerYear: number): Rate; // r / n
  toNominal(periodsPerYear: number): Rate;
  toEffective(periodsPerYear: number): Rate;
}
```

**Examples:**

```typescript
import { Rate } from "monetra";

// Create rates safely
const r1 = Rate.percent(5);     // 5%
const r2 = Rate.decimal(0.05);  // 5%
console.log(r1.equals(r2));     // true

// Arithmetic
const total = r1.add(Rate.percent(2)); // 7%
console.log(total.toDecimal());        // 0.07

// Conversions
const monthly = Rate.percent(12).periodic(12);
console.log(monthly.toString());       // "1%"

// Compound factor
const factor = Rate.percent(10).compoundFactor(2);
console.log(factor.toFixed(4));        // "1.2100" (1.10^2)
```

`percent` and `decimal` accept text with a decimal point and an optional suffix, such as `"7.25%"`. They throw `InvalidArgumentError` for `"7,25"` and `"1,000"`, where part of the number would be lost.

### Other depreciation methods {#other-depreciation}

| Function | Method |
| --- | --- |
| `decliningBalanceDepreciation({ cost, salvageValue, usefulLife, factor, switchToStraightLine })` | A fixed share of the remaining book value. `factor` defaults to 2 (double-declining). Changes to straight-line once that is larger, unless `switchToStraightLine` is `false` |
| `sumOfYearsDigitsDepreciation({ cost, salvageValue, usefulLife })` | 5/15, 4/15, 3/15 and so on for a life of 5 years |
| `unitsOfProductionDepreciation({ cost, salvageValue, totalUnits, unitsPerPeriod })` | By use instead of time |

Each returns one `{ period, depreciation, bookValue }` per period. The book value never drops below the salvage value.

```typescript
import { decliningBalanceDepreciation, money } from "monetra";

const schedule = decliningBalanceDepreciation({
  cost: money("10000.00", "USD"),
  salvageValue: money("1000.00", "USD"),
  usefulLife: 5,
});

console.log(schedule.map((row) => row.depreciation.format()).join(", "));
// "$4,000.00, $2,400.00, $1,440.00, $864.00, $296.00"
```

---

## Best Practices

### Use Consistent Periods

```typescript
// Good: Matching periods
const monthly = pmt({
  principal: money("100000", "USD"),
  annualRate: 0.06,
  periods: 360, // 30 years * 12 months
  periodsPerYear: 12, // Monthly payments
});

// Bad: Mismatched periods
const wrong = pmt({
  principal: money("100000", "USD"),
  annualRate: 0.06,
  periods: 30, // Years, not months!
  periodsPerYear: 12, // Mismatch!
});
```

### Handle Negative NPV

```typescript
import { money, npv } from "monetra";

function evaluateInvestment(cashFlows: Money[], requiredReturn: number) {
  const netPV = npv(requiredReturn, cashFlows);

  return {
    npv: netPV.format(),
    decision: netPV.isPositive() ? "ACCEPT" : "REJECT",
    margin: netPV.isPositive()
      ? `Exceeds threshold by ${netPV.format()}`
      : `Falls short by ${netPV.abs().format()}`,
  };
}
```

### Validate Inputs

```typescript
function calculateMortgage(principalStr: string, rate: number, years: number) {
  // Validate rate is reasonable
  if (rate < 0 || rate > 1) {
    throw new Error("Rate should be decimal (e.g., 0.065 for 6.5%)");
  }

  // Validate term
  if (years <= 0 || years > 50) {
    throw new Error("Invalid loan term");
  }

  return pmt({
    principal: money(principalStr, "USD"),
    annualRate: rate,
    periods: years * 12,
  });
}
```

---

## Next Steps

- **[Currency & Tokens](../core/currency.md)** - Custom currencies and crypto
- **[Best Practices](../best-practices.md)** - Production patterns
- **[Allocation Guide](../guides/allocation.md)** - Splitting payments
