import { readdirSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

// fast-check 5 reports a failed property through a promise. Without `await`,
// the test ends before the property is checked.
describe("property tests", () => {
  it("wait for the result of every fc.assert", () => {
    const files = readdirSync("tests", { recursive: true, encoding: "utf8" })
      .filter((name) => name.endsWith(".test.ts"))
      .map((name) => ({ name, text: readFileSync(`tests/${name}`, "utf8") }))
      .filter(({ text }) => text.includes('from "fast-check"'));
    expect(files.length).toBeGreaterThan(0);

    const missing = files
      .filter(({ text }) => /(?<!await )\bfc\.assert\(/.test(text))
      .map(({ name }) => name);
    expect(missing).toEqual([]);
  });
});
