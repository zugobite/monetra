"""Exact answers for the calls in financial.mjs.

Uses fractions, and decimals with 80 digits where a power has no exact value.
"""

from decimal import Decimal, getcontext
from fractions import Fraction

from money import rounded

getcontext().prec = 80


def payment(principal, rate, periods, per_year, mode):
    periodic = Fraction(rate) / per_year
    interest = Decimal(periodic.numerator) / Decimal(periodic.denominator)
    exact = Decimal(principal) * interest / (1 - (1 + interest) ** -periods)
    return rounded(Fraction(exact), mode)


def schedule(principal, rate, periods, per_year, mode):
    """Payment, interest, principal and balance of every period."""
    periodic = Fraction(rate) / per_year
    fixed = payment(principal, rate, periods, per_year, mode)
    balance = int(principal)
    rows = []
    for period in range(1, periods + 1):
        interest = rounded(balance * periodic, mode)
        repaid = fixed - interest
        if repaid > balance or period == periods:
            repaid = balance
        balance -= repaid
        rows.append([str(x) for x in (interest + repaid, interest, repaid, balance)])
    return rows


def loan(args, _):
    return schedule(*args)


def pmt(args, _):
    return str(payment(*args))


def remaining_balance(args, _):
    *terms, made = args
    return str(int(terms[0])) if made == 0 else schedule(*terms)[made - 1][3]


def interest_only_payment(args, _):
    principal, rate, _, per_year, mode = args
    return str(rounded(int(principal) * Fraction(rate) / per_year, mode))


def growth(rate, years, per_year):
    exponent = Fraction(years) * per_year
    if exponent.denominator == 1:
        return (1 + Fraction(rate) / per_year) ** int(exponent)
    power = (1 + Decimal(rate) / per_year) ** (Decimal(years) * per_year)
    return Fraction(power)


def future_value(args, _):
    amount, rate, years, per_year, mode = args
    return str(rounded(int(amount) * growth(rate, years, per_year), mode))


def present_value(args, _):
    amount, rate, years, per_year, mode = args
    return str(rounded(int(amount) / growth(rate, years, per_year), mode))


def simple_interest(args, _):
    amount, percent, years, mode = args
    return str(
        rounded(int(amount) * Fraction(percent) / 100 * Fraction(years), mode)
    )


def straight_line(args, _):
    cost, salvage, life, mode = int(args[0]), int(args[1]), args[2], args[3]
    annual = rounded(Fraction(cost - salvage, life), mode)
    values = [max(salvage, cost - annual * year) for year in range(1, life)]
    return [str(value) for value in [*values, salvage]]


def sum_of_years_digits(args, _):
    cost, salvage, life, mode = int(args[0]), int(args[1]), args[2], args[3]
    digits = life * (life + 1) // 2
    used = 0
    values = []
    for year in range(life):
        used += life - year
        written_off = rounded(Fraction((cost - salvage) * used, digits), mode)
        values.append(str(cost - written_off))
    return values


def declining_balance(args, _):
    """Switches to straight-line once that writes off more."""
    cost, salvage, life, mode = int(args[0]), int(args[1]), args[2], args[3]
    factor = Fraction(args[4])
    value = cost
    values = []
    for year in range(life):
        declining = rounded(value * factor / life, mode)
        straight = rounded(Fraction(value - salvage, life - year), mode)
        value -= min(max(declining, straight), value - salvage)
        values.append(str(value))
    return values


def net_value(rate, flows):
    return sum(Fraction(flow) / (1 + rate) ** i for i, flow in enumerate(flows))


def npv(args, _):
    return str(rounded(net_value(Fraction(args[0]), args[1]), "HALF_EVEN"))


def irr(args, result):
    """The net present value changes sign at the rate."""
    flows = args[0]
    if result.startswith("throws"):
        signs = [net_value(Fraction(i, 100), flows) > 0 for i in range(-99, 2000)]
        return "a rate" if len(set(signs)) > 1 else result
    rate = Fraction(result)
    margin = (abs(rate) + 1) / 10**9
    below = net_value(rate - margin, flows) > 0
    above = net_value(rate + margin, flows) > 0
    return result if below != above else "a rate where the value is zero"


ANSWERS = {
    "loan": loan,
    "pmt": pmt,
    "remainingBalance": remaining_balance,
    "interestOnlyPayment": interest_only_payment,
    "futureValue": future_value,
    "presentValue": present_value,
    "simpleInterest": simple_interest,
    "straightLineDepreciation": straight_line,
    "sumOfYearsDigitsDepreciation": sum_of_years_digits,
    "decliningBalanceDepreciation": declining_balance,
    "npv": npv,
    "irr": irr,
}
