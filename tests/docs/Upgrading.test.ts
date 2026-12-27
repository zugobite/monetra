import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import legacy from "../fixtures/snapshots-v2.3.0.json";

// Runs the code printed in docs/guides/upgrading-to-3.0.md.
describe("docs/guides/upgrading-to-3.0.md", () => {
  let dir: string;
  let checkSnapshot: (json: string) => string | undefined;

  beforeAll(async () => {
    const page = readFileSync(
      resolve(__dirname, "../../docs/guides/upgrading-to-3.0.md"),
      "utf8",
    );
    const code = /```typescript\n(\/\/ checkSnapshot\.ts\n[\s\S]*?)```/.exec(
      page,
    )![1];
    dir = mkdtempSync(join(__dirname, ".upgrading-"));
    const file = join(dir, "checkSnapshot.ts");
    writeFileSync(file, code.replace('from "monetra"', 'from "../../../src"'));
    ({ checkSnapshot } = await import(/* @vite-ignore */ file));
  });

  afterAll(() => rmSync(dir, { recursive: true, force: true }));

  it("accepts snapshots written by 2.3.0", () => {
    expect(checkSnapshot(JSON.stringify(legacy.ledger))).toBeUndefined();
    expect(checkSnapshot(JSON.stringify(legacy.doubleEntry))).toBeUndefined();
  });

  it("reports an account total that does not follow from the entries", () => {
    const changed = structuredClone(legacy.doubleEntry);
    const totals = JSON.parse(changed.accounts[0].debits);
    changed.accounts[0].debits = JSON.stringify({ ...totals, amount: "1" });
    expect(checkSnapshot(JSON.stringify(changed))).toMatch(/integrity check/);
  });

  it("reports a date that is not a full ISO string", () => {
    const changed = structuredClone(legacy.ledger);
    const metadata = changed.entries[0].metadata as Record<string, unknown>;
    metadata.timestamp = 1700000000000;
    expect(checkSnapshot(JSON.stringify(changed))).toMatch(/invalid date/);
  });
});
