// Random calls on amounts. money.py has the exact answers.

const MODES = [
  "HALF_EVEN",
  "HALF_UP",
  "HALF_DOWN",
  "FLOOR",
  "CEIL",
  "TRUNCATE",
];
const TARGETS = ["EUR", "JPY", "KWD"];

export function moneyCases(lib, add, pick) {
  const { Money } = lib;
  const usd = (minor) => Money.fromMinor(minor, "USD");
  const minor = (money) => String(money.minor);
  const signed = () => BigInt(pick(-500000000, 500000000));
  const large = () =>
    BigInt(pick(-900000000, 900000000)) * 10n ** BigInt(pick(0, 15));

  for (let i = 0; i < 12000; i++) {
    const amount = i % 3 ? signed() : large();
    const rounding = MODES[i % MODES.length];
    const factor = pick(-9999999, 9999999) / 10 ** pick(0, 7);
    const divisor = (pick(1, 999999) * (i % 2 ? 1 : -1)) / 10 ** pick(0, 6);
    const percent = pick(-50000, 50000) / 1000;
    const args = [String(amount), String(factor), rounding];

    add("multiply", args, () =>
      minor(
        usd(amount).multiply(i % 2 ? factor : factor.toFixed(7), { rounding }),
      ),
    );
    add("divide", [String(amount), String(divisor), rounding], () =>
      minor(usd(amount).divide(divisor, { rounding })),
    );
    add("percentage", [String(amount), String(percent), rounding], () =>
      minor(usd(amount).percentage(percent, rounding)),
    );

    // At most 15 digits, which a number holds without loss
    const decimal = pick(-999999999, 999999999) / 10 ** pick(0, 6);
    const currency = ["USD", "JPY", "KWD"][i % 3];
    add("fromFloat", [String(decimal), currency, rounding], () =>
      minor(
        Money.fromFloat(decimal, currency, { rounding, suppressWarning: true }),
      ),
    );

    const ratios = Array.from({ length: pick(1, 9) }, () => pick(0, 1000) / 10);
    ratios[pick(0, ratios.length - 1)] = pick(1, 100);
    add("allocate", [String(amount), ratios.map(String)], () =>
      usd(amount).allocate(ratios).map(minor),
    );
    const parts = pick(1, 40);
    add("split", [String(amount), parts], () =>
      usd(amount).split(parts).map(minor),
    );
  }

  for (let i = 0; i < 10000; i++) {
    const amount = i % 2 ? signed() : large();
    const from = pick(1, 999999) / 10000;
    const to = pick(1, 999999) / 10000;
    const target = TARGETS[i % 3];
    add("convert", [String(amount), String(from), String(to), target], () =>
      minor(
        new lib.Converter("GBP", { USD: from, [target]: to }).convert(
          usd(amount),
          target,
        ),
      ),
    );

    const paid = BigInt(pick(100, 900000000));
    const rate = pick(1, 9999999) / 10000;
    const feePercent = pick(0, 500) / 10000;
    const spread = pick(0, Math.floor(rate * 100)) / 10000;
    const side = i % 5 ? "sell" : "buy";
    add(
      "convertWithFees",
      [
        String(paid),
        target,
        String(rate),
        String(feePercent),
        String(spread),
        side,
      ],
      () => {
        const result = lib.convertWithFees({
          amount: usd(paid),
          to: target,
          rate,
          feePercent,
          spread,
          side,
        });
        return [result.grossAmount, result.fees, result.netAmount].map(minor);
      },
    );
  }
}
