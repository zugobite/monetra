// Random financial calculations. financial.py has the exact answers.

const MODES = ["HALF_EVEN", "HALF_UP", "HALF_DOWN", "FLOOR", "CEIL"];

export function financialCases(lib, add, pick) {
  const { Money, Rate } = lib;
  const usd = (minor) => Money.fromMinor(minor, "USD");
  const minor = (money) => String(money.minor);
  const small = () => BigInt(pick(1000, 500000000));
  const large = () =>
    BigInt(pick(1, 999999)) * 10n ** BigInt(pick(6, 12)) +
    BigInt(pick(0, 999999));

  for (let i = 0; i < 2500; i++) {
    const principal = i % 5 ? small() : large();
    const annualRate = pick(1, 3000) / 10000;
    const periods = pick(1, 360);
    const periodsPerYear = [12, 12, 52, 26, 4, 1][i % 6];
    const rounding = MODES[i % MODES.length];
    const options = {
      principal: usd(principal),
      annualRate,
      periodsPerYear,
      rounding,
    };
    const args = [
      String(principal),
      String(annualRate),
      periods,
      periodsPerYear,
      rounding,
    ];

    add("loan", args, () =>
      lib
        .loan({ ...options, periods })
        .map((entry) =>
          [entry.payment, entry.interest, entry.principal, entry.balance].map(
            minor,
          ),
        ),
    );
    add("pmt", args, () => minor(lib.pmt({ ...options, periods })));
    const paymentsMade = pick(0, periods);
    add("remainingBalance", [...args, paymentsMade], () =>
      minor(
        lib.remainingBalance({
          ...options,
          totalPeriods: periods,
          paymentsMade,
        }),
      ),
    );
    add("interestOnlyPayment", args, () =>
      minor(lib.interestOnlyPayment(options)),
    );
  }

  for (let i = 0; i < 16000; i++) {
    const amount = i % 2 ? small() : large();
    const rate = pick(1, 3000) / 10000;
    const years = i % 3 ? pick(1, 40) : pick(1, 400) / 10;
    const compoundingPerYear = [12, 1, 365, 4, 2][i % 5];
    const rounding = MODES[pick(0, MODES.length - 1)];
    const options = { rate, years, compoundingPerYear, rounding };
    const args = [
      String(amount),
      String(rate),
      String(years),
      compoundingPerYear,
      rounding,
    ];
    add("futureValue", args, () =>
      minor(lib.futureValue(usd(amount), options)),
    );
    add("presentValue", args, () =>
      minor(lib.presentValue(usd(amount), options)),
    );

    const percent = pick(1, 3000) / 100;
    add(
      "simpleInterest",
      [String(amount), String(percent), String(years), rounding],
      () =>
        minor(
          lib.simpleInterest(usd(amount), {
            rate: Rate.percent(percent),
            years,
            rounding,
          }),
        ),
    );
  }

  for (let i = 0; i < 6000; i++) {
    const cost = BigInt(pick(100000, 900000000));
    const salvage = (cost * BigInt(pick(0, 60))) / 100n;
    const usefulLife = pick(1, 40);
    const rounding = MODES[i % MODES.length];
    const options = {
      cost: usd(cost),
      salvageValue: usd(salvage),
      usefulLife,
      rounding,
    };
    const args = [String(cost), String(salvage), usefulLife, rounding];
    const values = (schedule) =>
      schedule.map((entry) => minor(entry.bookValue));
    add("straightLineDepreciation", args, () =>
      values(lib.straightLineDepreciation(options).schedule()),
    );
    add("sumOfYearsDigitsDepreciation", args, () =>
      values(lib.sumOfYearsDigitsDepreciation(options)),
    );
    const factor = [2, 1.5, 1.25][i % 3];
    add("decliningBalanceDepreciation", [...args, String(factor)], () =>
      values(lib.decliningBalanceDepreciation({ ...options, factor })),
    );
  }

  for (let i = 0; i < 4000; i++) {
    const flows = Array.from({ length: pick(2, 15) }, (_, j) =>
      j ? pick(-3000000, 9000000) : -pick(100000, 20000000),
    );
    const rate = pick(-2000, 8000) / 10000;
    add("npv", [String(rate), flows], () =>
      minor(lib.npv(rate, flows.map(usd))),
    );
    add("irr", [flows], () => String(lib.irr(flows.map(usd))));
  }
}
