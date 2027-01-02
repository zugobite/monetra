"""Compares the results from cases.mjs with the exact answers.

Python on purpose. An answer that the package calculates itself, or that uses
the same language and the same tricks, can have the same mistake.
"""

import json
import sys
from collections import Counter

import financial
import money

ANSWERS = {**money.ANSWERS, **financial.ANSWERS}


def main():
    cases, wrong = Counter(), Counter()
    expected_total = None
    for line in sys.stdin:
        call, args, result = json.loads(line)
        if call == "end":
            expected_total = args
            continue
        cases[call] += 1
        answer = ANSWERS[call](args, result)
        if answer != result:
            wrong[call] += 1
            if wrong[call] <= 3:
                print(f"{call}({json.dumps(args)})")
                print(f"  package: {str(result)[:300]}")
                print(f"  exact:   {str(answer)[:300]}")

    for call in ANSWERS:
        print(f"{call:30} {cases[call]:7} checked {wrong[call]:5} wrong")
    total = cases.total()
    print(f"{'total':30} {total:7} checked {wrong.total():5} wrong")

    missing = [call for call in ANSWERS if not cases[call]]
    if missing:
        sys.exit(f"No cases for {', '.join(missing)}")
    if total != expected_total:
        sys.exit("The cases are not complete")
    if wrong:
        sys.exit("Some results are not exact")


if __name__ == "__main__":
    main()
