import { Cases, numbers } from "./compare";

const MODES = [
  "HALF_EVEN",
  "HALF_UP",
  "HALF_DOWN",
  "FLOOR",
  "CEIL",
  "TRUNCATE",
];

/** Loans, interest, investments, ratios, depreciation and recognition. */
export function financialCases(lib: any): Cases {
  const { Money, Rate } = lib;
  const usd = (minor: number | bigint) => Money.fromMinor(minor, "USD");
  const cases: Cases = {};
  const pick = numbers(2);

  for (let i = 0; i < 150; i++) {
    const rounding = MODES[i % MODES.length];
    const minor = pick(1000, 100000000);
    const annualRate = pick(1, 1500) / 10000;
    const periods = pick(1, 60);
    const periodsPerYear = [12, 4, 1, 52][i % 4];
    const terms = { annualRate, periods, periodsPerYear, rounding };
    const name = `${minor} ${JSON.stringify(terms)}`;
    const options = () => ({ principal: usd(minor), ...terms });
    cases[`loan ${name}`] = () => lib.loan(options());
    cases[`pmt ${name}`] = () => lib.pmt(options());
    cases[`totalInterest ${name}`] = () => lib.totalInterest(options());
    cases[`totalInterestFromSchedule ${name}`] = () =>
      lib.totalInterestFromSchedule(lib.loan(options()));
    cases[`interestOnlyPayment ${name}`] = () =>
      lib.interestOnlyPayment(options());
    cases[`remainingBalance ${name}`] = () =>
      lib.remainingBalance({
        ...options(),
        totalPeriods: periods,
        paymentsMade: Math.floor(periods / 2),
      });

    const growth = {
      rate: pick(-500, 1500) / 10000,
      years: pick(1, 400) / 10,
      compoundingPerYear: [12, 1, 4, 365][i % 4],
      rounding,
    };
    for (const call of [
      "futureValue",
      "presentValue",
      "compound",
      "discount",
    ]) {
      cases[`${call} ${minor} ${JSON.stringify(growth)}`] = () =>
        lib[call](usd(minor), growth);
    }
    const percent = pick(0, 3000) / 100;
    const simple = { years: growth.years, rounding };
    for (const call of ["simpleInterest", "simpleInterestTotal"]) {
      cases[`${call} ${minor} at ${percent}% ${JSON.stringify(simple)}`] = () =>
        lib[call](usd(minor), { rate: Rate.percent(percent), ...simple });
    }

    const flows = Array.from({ length: pick(2, 8) }, (_, j) =>
      j ? pick(-100000, 900000) : -pick(100000, 2000000),
    );
    cases[`npv ${annualRate} ${flows}`] = () =>
      lib.npv(annualRate, flows.map(usd));
    cases[`irr ${flows}`] = () => lib.irr(flows.map(usd));
    cases[`paybackPeriodUneven ${flows}`] = () =>
      lib.paybackPeriodUneven(usd(-flows[0]), flows.slice(1).map(usd));

    const salvage = Math.floor((minor * pick(0, 50)) / 100);
    const usefulLife = pick(1, 20);
    const asset = () => ({
      cost: usd(minor),
      salvageValue: usd(salvage),
      usefulLife,
      rounding,
    });
    const assetName = `${minor} to ${salvage} in ${usefulLife} ${rounding}`;
    cases[`straightLineDepreciation ${assetName}`] = () =>
      lib.straightLineDepreciation(asset()).schedule();
    cases[`sumOfYearsDigitsDepreciation ${assetName}`] = () =>
      lib.sumOfYearsDigitsDepreciation(asset());
    cases[`decliningBalanceDepreciation ${assetName}`] = () =>
      lib.decliningBalanceDepreciation({ ...asset(), factor: [2, 1.5][i % 2] });
    cases[`unitsOfProductionDepreciation ${assetName}`] = () =>
      lib.unitsOfProductionDepreciation({
        ...asset(),
        totalUnits: 1000,
        unitsPerPeriod: [100, 333, 567],
      });

    const [a, b, c, d, e] = Array.from({ length: 5 }, () =>
      pick(-10000, 999999),
    );
    const two = `${a} ${b}`;
    for (const call of [
      "roi",
      "currentYield",
      "paybackPeriod",
      "debtToEquity",
      "debtToAssets",
      "interestCoverage",
      "equityMultiplier",
      "currentRatio",
      "cashRatio",
      "grossMargin",
      "operatingMargin",
      "netMargin",
      "returnOnEquity",
      "returnOnAssets",
    ]) {
      cases[`${call} ${two}`] = () => lib[call](usd(a), usd(b));
    }
    cases[`quickRatio ${two} ${c}`] = () =>
      lib.quickRatio(usd(a), usd(b), usd(c));
    cases[`holdingPeriodReturn ${two} ${c}`] = () =>
      lib.holdingPeriodReturn({
        beginningValue: usd(a),
        endingValue: usd(b),
        income: usd(c),
      });
    cases[`leverageRatios ${two} ${c} ${d} ${e}`] = () =>
      lib.leverageRatios({
        totalDebt: usd(a),
        totalEquity: usd(b),
        totalAssets: usd(c),
        ebit: usd(d),
        interestExpense: usd(e),
      });
    cases[`liquidityRatios ${two} ${c} ${d}`] = () =>
      lib.liquidityRatios({
        currentAssets: usd(a),
        currentLiabilities: usd(b),
        inventory: usd(c),
        cash: usd(d),
      });
    cases[`profitabilityRatios ${two} ${c} ${d} ${e}`] = () =>
      lib.profitabilityRatios(
        {
          revenue: usd(a),
          cogs: usd(b),
          operatingIncome: usd(c),
          netIncome: usd(d),
        },
        { totalAssets: usd(e), shareholdersEquity: usd(b) },
      );
    const type = i % 2 ? "call" : "put";
    cases[`options ${type} ${two} ${c}`] = () => [
      lib.optionPayoff(type, usd(a), usd(b)),
      lib.optionProfit(type, usd(a), usd(b), usd(c)),
      lib.optionBreakeven(type, usd(b), usd(c)),
    ];
    const prices = [pick(1, 99999), pick(1, 99999), pick(1, 99999)];
    cases[`allocateTransactionPrice ${minor} ${prices}`] = () =>
      lib.allocateTransactionPrice(
        usd(minor),
        prices.map((price, j) => ({
          id: `o${j}`,
          standalonePrice: usd(price),
        })),
      );
  }

  const day = (text: string) => new Date(`${text}T00:00:00Z`);
  for (const [start, end] of [
    ["2024-01-15", "2025-01-14"],
    ["2024-02-29", "2024-02-29"],
    ["2024-05-01", "2024-04-01"],
  ]) {
    cases[`recognitionSchedule ${start} ${end}`] = () =>
      lib.recognitionSchedule({
        amount: usd(120000),
        serviceStart: day(start),
        serviceEnd: day(end),
      });
  }
  for (const scenarios of [
    [
      { probability: 0.25, return: 0.1 },
      { probability: 0.75, return: -0.05 },
    ],
    [{ probability: 0.5, return: 0.1 }],
    [],
  ]) {
    cases[`expectedReturn ${JSON.stringify(scenarios)}`] = () =>
      lib.expectedReturn(scenarios);
    cases[`validateScenarios ${JSON.stringify(scenarios)}`] = () =>
      lib.validateScenarios(scenarios);
  }

  const rates = [
    0,
    5,
    7.25,
    -1.5,
    "7.25",
    "7.25%",
    "7,25",
    "5 or 6",
    "abc",
    "",
    NaN,
  ];
  for (const value of rates) {
    const name = JSON.stringify(value);
    cases[`Rate.percent(${name})`] = () => {
      const rate = Rate.percent(value);
      return [
        rate.toPercent(),
        rate.toDecimal(),
        rate.toString(),
        rate.isZero(),
        rate.isNegative(),
        rate.toJSON(),
      ];
    };
    cases[`Rate.decimal(${name})`] = () => Rate.decimal(value).toString();
  }
  for (const [a, b] of [
    [5, 2],
    [7.25, 3],
    [-1, 12],
    [5, 0],
    [5, NaN],
  ]) {
    cases[`Rate ${a} and ${b}`] = () => {
      const [x, y] = [Rate.percent(a), Rate.percent(b)];
      return [
        x.add(y),
        x.subtract(y),
        x.equals(y),
        x.greaterThan(y),
        x.lessThan(y),
      ].map(String);
    };
    for (const call of [
      "multiply",
      "divide",
      "periodic",
      "toNominal",
      "toEffective",
      "compoundFactor",
    ]) {
      cases[`Rate.percent(${a}).${call}(${b})`] = () =>
        String(Rate.percent(a)[call](b));
    }
  }

  // Options that are left out
  const plain = { principal: usd(123456789), annualRate: 0.0725 };
  for (const call of ["loan", "pmt", "totalInterest"]) {
    cases[`${call} with defaults`] = () => lib[call]({ ...plain, periods: 36 });
  }
  cases["interestOnlyPayment with defaults"] = () =>
    lib.interestOnlyPayment(plain);
  cases["remainingBalance with defaults"] = () =>
    lib.remainingBalance({ ...plain, totalPeriods: 36, paymentsMade: 12 });
  for (const call of ["futureValue", "presentValue"]) {
    cases[`${call} with defaults`] = () =>
      lib[call](usd(123456789), { rate: 0.0725, years: 10 });
  }
  const halves = { cost: usd(125), salvageValue: usd(0) };
  cases["simpleInterest with defaults"] = () =>
    [50, 150, 250].map((minor) =>
      lib.simpleInterest(usd(minor), { rate: Rate.percent(1), years: 1 }),
    );
  cases["straightLineDepreciation with defaults"] = () =>
    lib.straightLineDepreciation({ ...halves, usefulLife: 2 }).schedule();
  for (const call of [
    "sumOfYearsDigitsDepreciation",
    "decliningBalanceDepreciation",
  ]) {
    cases[`${call} with defaults`] = () =>
      lib[call]({ ...halves, usefulLife: 4 });
  }
  cases["unitsOfProductionDepreciation with defaults"] = () =>
    lib.unitsOfProductionDepreciation({
      ...halves,
      totalUnits: 2,
      unitsPerPeriod: [1, 1],
    });
  cases["holdingPeriodReturn with defaults"] = () =>
    lib.holdingPeriodReturn({
      beginningValue: usd(100),
      endingValue: usd(150),
    });

  // Input that makes no sense
  const bad = { principal: usd(100000), annualRate: 0.05, periods: 12 };
  for (const change of [
    { periods: 0 },
    { periods: -1 },
    { periods: 1.5 },
    { annualRate: NaN },
    { annualRate: 0 },
    { principal: usd(0) },
  ]) {
    const name = Object.entries(change).map(([k, v]) => `${k} ${v}`);
    cases[`loan with ${name}`] = () => lib.loan({ ...bad, ...change });
    cases[`pmt with ${name}`] = () => lib.pmt({ ...bad, ...change });
  }
  for (const change of [
    { rate: -1 },
    { rate: NaN },
    { rate: 0 },
    { years: 0 },
    { years: -5 },
    { compoundingPerYear: 0 },
  ]) {
    cases[`futureValue with ${JSON.stringify(change)}`] = () =>
      lib.futureValue(usd(100000), { rate: 0.05, years: 10, ...change });
  }
  cases["irr without a loss"] = () => lib.irr([usd(100), usd(100)]);
  cases["npv of mixed currencies"] = () =>
    lib.npv(0.05, [usd(100), Money.fromMinor(100, "EUR")]);
  cases["grossMargin of zero revenue"] = () => lib.grossMargin(usd(0), usd(1));
  return cases;
}
