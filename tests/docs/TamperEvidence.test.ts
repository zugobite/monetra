import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { DoubleEntryLedger, LedgerSealError, money } from "../../src";

// Runs the code printed in docs/guides/tamper-evidence.md.
describe("docs/guides/tamper-evidence.md", () => {
  const key = "test-key-with-at-least-32-bytes!!";
  let dir: string;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  let sealed: any;

  beforeAll(async () => {
    const page = readFileSync(
      resolve(__dirname, "../../docs/guides/tamper-evidence.md"),
      "utf8",
    );
    const code = /```typescript\n(\/\/ sealedLedger\.ts\n[\s\S]*?)```/.exec(
      page,
    )![1];
    dir = mkdtempSync(join(__dirname, ".sealed-"));
    const file = join(dir, "sealedLedger.ts");
    writeFileSync(file, code.replace('from "monetra"', 'from "../../../src"'));
    sealed = await import(/* @vite-ignore */ file);
  });

  afterAll(() => rmSync(dir, { recursive: true, force: true }));

  function books() {
    const ledger = new DoubleEntryLedger("USD");
    for (const id of ["cash", "sales"]) {
      const type = id === "cash" ? "asset" : "revenue";
      ledger.createAccount({ id, name: id, type, currency: "USD" });
    }
    const sell = (amount: string) =>
      ledger.post({
        lines: [
          { accountId: "cash", amount: money(amount, "USD"), type: "debit" },
          { accountId: "sales", amount: money(amount, "USD"), type: "credit" },
        ],
        metadata: { description: "Sale" },
      });
    return { ledger, sell };
  }

  it("loads what it saved", () => {
    const { ledger, sell } = books();
    sell("5.00");
    const stored = JSON.parse(JSON.stringify(sealed.save(ledger, key)));
    const cash = sealed.load(stored, key).getAccount("cash");
    expect(cash.getBalance().format()).toBe("$5.00");
  });

  it("rejects a changed account name, which the hash chain does not cover", () => {
    const { ledger, sell } = books();
    sell("5.00");
    const stored = sealed.save(ledger, key);
    const { snapshot } = stored.sealed;
    const renamed = snapshot.replace('"name":"cash"', '"name":"cost"');
    expect(renamed).not.toBe(snapshot);
    stored.sealed = { ...stored.sealed, snapshot: renamed };
    expect(() => sealed.load(stored, key)).toThrow(LedgerSealError);
  });

  it("rejects an older snapshot, which has a valid signature", () => {
    const { ledger, sell } = books();
    sell("5.00");
    const old = sealed.save(ledger, key);
    sell("7.00");
    const now = sealed.save(ledger, key);
    expect(() => sealed.load({ ...now, sealed: old.sealed }, key)).toThrow(
      LedgerSealError,
    );
  });
});
