"""Exact answers for the calls in money.mjs, with fractions instead of floats."""

from fractions import Fraction

DECIMALS = {"USD": 2, "EUR": 2, "JPY": 0, "KWD": 3}


def rounded(value, mode):
    """Rounds to a whole number of minor units."""
    value = Fraction(value)
    floor = value.numerator // value.denominator
    rest = value - floor
    if rest == 0 or mode == "FLOOR":
        return floor
    if mode == "CEIL":
        return floor + 1
    negative = value < 0
    if mode == "TRUNCATE":
        return floor + 1 if negative else floor
    if rest != Fraction(1, 2):
        return floor + (rest > Fraction(1, 2))
    if mode == "HALF_EVEN":
        return floor + floor % 2
    away_from_zero = floor if negative else floor + 1
    towards_zero = floor + 1 if negative else floor
    return {"HALF_UP": away_from_zero, "HALF_DOWN": towards_zero}[mode]


def multiply(args, _):
    amount, factor, mode = args
    return str(rounded(int(amount) * Fraction(factor), mode))


def divide(args, _):
    amount, divisor, mode = args
    return str(rounded(int(amount) / Fraction(divisor), mode))


def percentage(args, _):
    amount, percent, mode = args
    return str(rounded(int(amount) * Fraction(percent) / 100, mode))


def from_float(args, _):
    value, currency, mode = args
    return str(rounded(Fraction(value) * 10 ** DECIMALS[currency], mode))


def shares(amount, ratios, result):
    """Who gets the last cent is a choice. Losing it, or more than one, is not."""
    parts = [int(part) for part in result]
    total = sum(ratios)
    exact = [amount * ratio / total for ratio in ratios]
    if len(parts) != len(ratios) or sum(parts) != amount:
        return f"parts that add up to {amount}"
    if any(abs(part - share) >= 1 for part, share in zip(parts, exact)):
        return "parts within one minor unit of " + ", ".join(map(str, exact))
    return result


def allocate(args, result):
    return shares(int(args[0]), [Fraction(ratio) for ratio in args[1]], result)


def split(args, result):
    return shares(int(args[0]), [Fraction(1)] * args[1], result)


def convert(args, _):
    amount, source, target, currency = args
    scale = Fraction(10) ** (DECIMALS[currency] - 2)
    value = int(amount) * Fraction(target) / Fraction(source) * scale
    return str(rounded(value, "HALF_EVEN"))


def convert_with_fees(args, _):
    amount, currency, rate, fee, spread, side = args
    scale = Fraction(10) ** (DECIMALS[currency] - 2)
    half = Fraction(spread) / 2
    quoted = Fraction(rate) + (half if side == "buy" else -half)
    gross = rounded(int(amount) * Fraction(rate) * scale, "HALF_EVEN")
    converted = rounded(int(amount) * quoted * scale, "HALF_EVEN")
    net = converted - rounded(converted * Fraction(fee), "HALF_EVEN")
    return [str(gross), str(gross - net), str(net)]


ANSWERS = {
    "multiply": multiply,
    "divide": divide,
    "percentage": percentage,
    "fromFloat": from_float,
    "allocate": allocate,
    "split": split,
    "convert": convert,
    "convertWithFees": convert_with_fees,
}
