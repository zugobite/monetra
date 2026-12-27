import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { PostingControlError, StatementSection } from "../../src";

// Runs the example printed in docs/guides/compliance.md.
describe("docs/guides/compliance.md", () => {
  const page = readFileSync(
    resolve(__dirname, "../../docs/guides/compliance.md"),
    "utf8",
  );
  let dir: string;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  let example: any;

  beforeAll(async () => {
    const code = /```typescript\n(\/\/ fiscalYear\.ts\n[\s\S]*?)```/.exec(
      page,
    )![1];
    dir = mkdtempSync(join(__dirname, ".fiscal-"));
    const file = join(dir, "fiscalYear.ts");
    writeFileSync(file, code.replace('from "monetra"', 'from "../../../src"'));
    example = await import(/* @vite-ignore */ file);
  });

  afterAll(() => rmSync(dir, { recursive: true, force: true }));

  it("produces the figures in the text", () => {
    const { ledger, income, balance, equity, cash } = example;
    const lines = ({ lines }: StatementSection) =>
      Object.fromEntries(lines.map((l) => [l.accountId, l.amount.format()]));

    expect(lines(income.revenue)).toEqual({
      setup: "$240.00",
      subscriptions: "$483.95",
    });
    expect(income.netIncome.format()).toBe("$723.95");
    expect(balance.assets.total.format()).toBe("$1,200.00");
    expect(lines(balance.liabilities)).toEqual({ deferred: "$476.05" });
    expect(lines(balance.equity)).toEqual({ retained: "$723.95" });
    expect(balance.isBalanced).toBe(true);
    expect(lines(balance.currentLiabilities)).toEqual({ deferred: "$476.05" });
    expect(balance.workingCapital.format()).toBe("$723.95");
    expect(lines(cash.reconciliation.workingCapital)).toEqual({
      deferred: "$476.05",
    });
    expect(cash.reconciliation.total.format()).toBe("$1,200.00");
    expect(equity.closing.format()).toBe("$723.95");
    expect(cash.operating.total.format()).toBe("$1,200.00");
    expect(cash.closingCash.format()).toBe("$1,200.00");
    expect(ledger.verify()).toBe(true);
    for (const figure of ["$723.95", "$240.00", "$960.00", "$476.05"]) {
      expect(page).toContain(figure);
    }
  });

  it("keeps its controls and its lock", () => {
    const { ledger, year } = example;
    expect(ledger.getClosedThrough()).toEqual(year.to);
    expect(() => ledger.reopenPeriod("x", { createdBy: "ann" })).toThrow(
      PostingControlError,
    );
  });
});
