import { describe, it, expect } from "vitest";
import { allocate } from "../../src/money/allocation";
import { Money } from "../../src/money/Money";
import { USD } from "../../src/currency/iso4217";

describe("Allocation", () => {
  it("should allocate money", () => {
    const m = Money.fromMajor("100", USD);
    const shares = allocate(m.minor, [1, 1]); // Pass bigint, not Money object
    expect(shares[0]).toBe(5000n);
    expect(shares[1]).toBe(5000n);
  });

  it("should throw error for empty ratios array", () => {
    const m = Money.fromMajor("100", USD);
    expect(() => allocate(m.minor, [])).toThrow("Cannot allocate to empty ratios");
  });

  it("should throw error for zero total ratio", () => {
    const m = Money.fromMajor("100", USD);
    expect(() => allocate(m.minor, [0, 0])).toThrow("Total ratio must be greater than zero");
  });

  it("should handle decimal ratios correctly", () => {
    const m = Money.fromMajor("100", USD);
    const shares = allocate(m.minor, [0.5, 0.5]); // 50/50 split with decimals
    expect(shares[0]).toBe(5000n);
    expect(shares[1]).toBe(5000n);
  });

  function expectSum(amount: bigint, ratios: number[]) {
    const shares = allocate(amount, ratios);
    expect(shares.every((share) => share !== undefined)).toBe(true);
    expect(shares.reduce((sum, share) => sum + share, 0n)).toBe(amount);
    const viaMoney = Money.fromMinor(amount, USD).allocate(ratios);
    expect(viaMoney.reduce((sum, part) => sum.add(part), Money.zero(USD)).minor).toBe(
      amount,
    );
    const parts = Number(amount < 0n ? -amount : amount);
    if (ratios.length > 0 && ratios.every((ratio) => ratio === 1) && parts > 0) {
      const split = Money.fromMinor(amount < 0n ? -parts : parts, USD).split(ratios.length);
      expect(split.reduce((sum, part) => sum + part.minor, 0n)).toBe(
        amount < 0n ? -BigInt(parts) : BigInt(parts),
      );
    }
  }

  it("splits [1, 1] and [1, 2, 3] into parts that sum to the original", () => {
    expectSum(10000n, [1, 1]);
    expectSum(600n, [1, 2, 3]);
    expect(allocate(600n, [1, 2, 3])).toEqual([100n, 200n, 300n]);
  });

  it("splits one cent into three parts that still sum to one", () => {
    const shares = allocate(1n, [1, 1, 1]);
    expect(shares).toHaveLength(3);
    expect(shares.reduce((sum, share) => sum + share, 0n)).toBe(1n);
    expect(Money.fromMinor(1n, USD).split(3).reduce((sum, part) => sum + part.minor, 0n)).toBe(
      1n,
    );
  });

  it("keeps a negative amount and a negative ratio summing to the original", () => {
    expectSum(-100n, [1, 1]);
    expectSum(100n, [-1, 2]);
    expectSum(-50n, [1, -3, 4]);
  });

  it("rejects a ratio whose toString is scientific notation", () => {
    expect(() => allocate(100n, [1e21, 1])).toThrow(/Scientific notation not supported/);
    expect(() => allocate(100n, [1e-7, 1])).toThrow(/Scientific notation not supported/);
  });
});
