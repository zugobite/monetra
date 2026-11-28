import { describe, it, expect } from "vitest";
import {
  expectedReturn,
  validateScenarios,
  type Scenario,
} from "../../src/financial/expectedReturn";
import { InvalidArgumentError } from "../../src/errors/InvalidArgumentError";

describe("Financial - Expected Return", () => {
  describe("expectedReturn", () => {
    it("should calculate the issue example (60% of +10% and 40% of -5%)", () => {
      const scenarios: Scenario[] = [
        { probability: 0.6, return: 0.1 },
        { probability: 0.4, return: -0.05 },
      ];

      // 0.60 × 0.10 + 0.40 × (-0.05) = 0.04
      expect(expectedReturn(scenarios)).toBeCloseTo(0.04, 10);
    });

    it("should calculate a three-state distribution", () => {
      // Boom / normal / recession
      // 0.30 × 0.15 + 0.50 × 0.08 + 0.20 × (-0.12) = 0.061
      const scenarios: Scenario[] = [
        { probability: 0.3, return: 0.15 },
        { probability: 0.5, return: 0.08 },
        { probability: 0.2, return: -0.12 },
      ];

      expect(expectedReturn(scenarios)).toBeCloseTo(0.061, 10);
    });

    it("should calculate an equal-weight distribution", () => {
      // 0.25 × 0.20 + 0.25 × 0.10 + 0.25 × 0 + 0.25 × (-0.10) = 0.05
      const scenarios: Scenario[] = [
        { probability: 0.25, return: 0.2 },
        { probability: 0.25, return: 0.1 },
        { probability: 0.25, return: 0 },
        { probability: 0.25, return: -0.1 },
      ];

      expect(expectedReturn(scenarios)).toBeCloseTo(0.05, 10);
    });

    it("should return the certain outcome when probability is 1", () => {
      expect(expectedReturn([{ probability: 1, return: 0.08 }])).toBe(0.08);
    });

    it("should support a certain negative return", () => {
      expect(expectedReturn([{ probability: 1, return: -0.07 }])).toBe(-0.07);
    });

    it("should support a certain zero return", () => {
      expect(expectedReturn([{ probability: 1, return: 0 }])).toBe(0);
    });

    it("should support returns greater than 100%", () => {
      // 0.7 × 2.5 + 0.3 × (-0.4) = 1.75 - 0.12 = 1.63
      const scenarios: Scenario[] = [
        { probability: 0.7, return: 2.5 },
        { probability: 0.3, return: -0.4 },
      ];

      expect(expectedReturn(scenarios)).toBeCloseTo(1.63, 10);
    });

    it("should ignore a zero-probability scenario", () => {
      const scenarios: Scenario[] = [
        { probability: 0, return: 5 },
        { probability: 0.5, return: 0.2 },
        { probability: 0.5, return: -0.1 },
      ];

      // 0.5 × 0.2 + 0.5 × (-0.1) = 0.05
      expect(expectedReturn(scenarios)).toBeCloseTo(0.05, 10);
    });

    it("should accept probabilities that sum to 1 within tolerance", () => {
      const third = 1 / 3;
      const scenarios: Scenario[] = [
        { probability: third, return: 0.09 },
        { probability: third, return: 0.03 },
        { probability: third, return: -0.06 },
      ];

      // (0.09 + 0.03 - 0.06) / 3 = 0.02
      expect(validateScenarios(scenarios)).toBe(true);
      expect(expectedReturn(scenarios)).toBeCloseTo(0.02, 10);
    });

    it("should accept ten 0.1 probabilities", () => {
      const scenarios: Scenario[] = Array.from({ length: 10 }, (_, index) => ({
        probability: 0.1,
        return: index === 0 ? -0.2 : 0.04,
      }));

      // 0.1 × -0.2 + 9 × 0.1 × 0.04 = -0.02 + 0.036 = 0.016
      expect(expectedReturn(scenarios)).toBeCloseTo(0.016, 10);
    });

    it("should throw when a probability is negative", () => {
      const scenarios: Scenario[] = [
        { probability: -0.1, return: 0.2 },
        { probability: 1.1, return: 0.05 },
      ];

      expect(() => expectedReturn(scenarios)).toThrow(InvalidArgumentError);
      expect(() => expectedReturn(scenarios)).toThrow(
        /Scenario probability must be between 0 and 1/,
      );
    });

    it("should throw when a probability is greater than 1", () => {
      expect(() =>
        expectedReturn([{ probability: 1.0000001, return: 0.05 }]),
      ).toThrow(/Scenario probability must be between 0 and 1/);
    });

    it("should throw when probabilities sum to less than 1", () => {
      const scenarios: Scenario[] = [
        { probability: 0.6, return: 0.1 },
        { probability: 0.3, return: -0.05 },
      ];

      expect(() => expectedReturn(scenarios)).toThrow(InvalidArgumentError);
      expect(() => expectedReturn(scenarios)).toThrow(
        /Scenario probabilities must sum to 1/,
      );
    });

    it("should throw when probabilities sum to more than 1", () => {
      const scenarios: Scenario[] = [
        { probability: 0.6, return: 0.1 },
        { probability: 0.5, return: -0.05 },
      ];

      expect(() => expectedReturn(scenarios)).toThrow(
        /Scenario probabilities must sum to 1/,
      );
    });

    it("should throw when no scenarios are provided", () => {
      expect(() => expectedReturn([])).toThrow(InvalidArgumentError);
      expect(() => expectedReturn([])).toThrow(
        /At least one scenario is required/,
      );
    });

    it("should throw when probability is not finite", () => {
      expect(() =>
        expectedReturn([{ probability: Number.NaN, return: 0.1 }]),
      ).toThrow(/Scenario probability must be between 0 and 1/);
      expect(() =>
        expectedReturn([
          { probability: Number.POSITIVE_INFINITY, return: 0.1 },
        ]),
      ).toThrow(/Scenario probability must be between 0 and 1/);
    });

    it("should throw when return is not finite", () => {
      expect(() =>
        expectedReturn([{ probability: 1, return: Number.NaN }]),
      ).toThrow(InvalidArgumentError);
      expect(() =>
        expectedReturn([{ probability: 1, return: Number.NEGATIVE_INFINITY }]),
      ).toThrow(/Scenario return must be a finite number/);
    });

    it("should throw when scenarios is not an array", () => {
      expect(() => expectedReturn(null as unknown as Scenario[])).toThrow(
        /At least one scenario is required/,
      );
    });
  });

  describe("validateScenarios", () => {
    it("should accept a distribution that sums to 1", () => {
      expect(
        validateScenarios([
          { probability: 0.6, return: 0.1 },
          { probability: 0.4, return: -0.05 },
        ]),
      ).toBe(true);
    });

    it("should accept probability boundaries of 0 and 1", () => {
      expect(validateScenarios([{ probability: 1, return: -0.2 }])).toBe(true);
      expect(
        validateScenarios([
          { probability: 0, return: 1.5 },
          { probability: 1, return: -0.25 },
        ]),
      ).toBe(true);
    });

    it("should reject a negative probability without throwing", () => {
      expect(
        validateScenarios([
          { probability: -0.01, return: 0.1 },
          { probability: 1.01, return: 0.1 },
        ]),
      ).toBe(false);
    });

    it("should reject a probability greater than 1 without throwing", () => {
      expect(validateScenarios([{ probability: 1.01, return: 0.1 }])).toBe(
        false,
      );
    });

    it("should reject probabilities that do not sum to 1", () => {
      expect(
        validateScenarios([
          { probability: 0.2, return: 0.1 },
          { probability: 0.2, return: 0.1 },
        ]),
      ).toBe(false);
      expect(
        validateScenarios([
          { probability: 0.8, return: 0.1 },
          { probability: 0.8, return: -0.1 },
        ]),
      ).toBe(false);
    });

    it("should reject an empty list", () => {
      expect(validateScenarios([])).toBe(false);
    });

    it("should reject a non-finite return", () => {
      expect(validateScenarios([{ probability: 1, return: Number.NaN }])).toBe(
        false,
      );
    });

    it("should reject a null scenario", () => {
      expect(validateScenarios([null as unknown as Scenario])).toBe(false);
    });

    it("should reject a missing scenario and a non-object entry", () => {
      expect(validateScenarios([undefined as unknown as Scenario])).toBe(false);
      expect(validateScenarios([0.5 as unknown as Scenario])).toBe(false);
    });
  });
});
