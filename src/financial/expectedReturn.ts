import { InvalidArgumentError } from "../errors/InvalidArgumentError";

/**
 * Absolute tolerance used when checking that scenario probabilities sum to 1.
 * Decimal probabilities such as 0.1 and 1/3 do not add to 1 in binary floating point.
 */
const PROBABILITY_SUM_TOLERANCE = 1e-9;

/**
 * One possible outcome in an expected-return calculation.
 *
 * `probability` is a weight from 0 to 1 inclusive.
 * `return` is a decimal return, so 0.1 means 10% and -0.05 means -5%.
 */
export interface Scenario {
  probability: number;
  return: number;
}

/**
 * Returns an error message when scenarios are not a valid probability distribution.
 * Returns null when every probability is in [0, 1] and the probabilities sum to 1.
 */
function scenarioValidationError(scenarios: Scenario[]): string | null {
  if (!Array.isArray(scenarios) || scenarios.length === 0) {
    return "At least one scenario is required";
  }

  let probabilitySum = 0;

  for (const scenario of scenarios) {
    if (
      scenario === null ||
      scenario === undefined ||
      typeof scenario !== "object" ||
      !Number.isFinite(scenario.probability) ||
      scenario.probability < 0 ||
      scenario.probability > 1
    ) {
      return "Scenario probability must be between 0 and 1";
    }

    if (!Number.isFinite(scenario.return)) {
      return "Scenario return must be a finite number";
    }

    probabilitySum += scenario.probability;
  }

  if (Math.abs(probabilitySum - 1) > PROBABILITY_SUM_TOLERANCE) {
    return "Scenario probabilities must sum to 1";
  }

  return null;
}

/**
 * Checks that scenario probabilities are each between 0 and 1
 * and that they sum to 1 within a small tolerance.
 *
 * Negative returns are allowed. This function does not throw.
 *
 * @param scenarios - Outcomes with a probability and a decimal return.
 * @returns `true` when the scenarios are a valid distribution.
 */
export function validateScenarios(scenarios: Scenario[]): boolean {
  return scenarioValidationError(scenarios) === null;
}

/**
 * Calculates the expected return of a set of scenarios.
 *
 * E(R) = Σ (Pᵢ × Rᵢ)
 *
 * @param scenarios - Outcomes with a probability and a decimal return.
 * @returns The probability-weighted return as a decimal (for example, 0.04 for 4%).
 * @throws {InvalidArgumentError} If a probability is outside 0..1, a return is not finite,
 * or the probabilities do not sum to 1.
 *
 * @example
 * ```typescript
 * const result = expectedReturn([
 *   { probability: 0.6, return: 0.1 },
 *   { probability: 0.4, return: -0.05 },
 * ]);
 * // 0.04
 * ```
 */
export function expectedReturn(scenarios: Scenario[]): number {
  const error = scenarioValidationError(scenarios);
  if (error !== null) {
    throw new InvalidArgumentError(error);
  }

  let weightedReturn = 0;
  for (const scenario of scenarios) {
    weightedReturn += scenario.probability * scenario.return;
  }
  return weightedReturn;
}
