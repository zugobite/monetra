import { readdirSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import {
  Converter,
  defineToken,
  Money,
  money,
  MonetraError,
  MonetraErrorCode,
  parseLocaleString,
} from "../../src";

const sources = readdirSync("src", { recursive: true, encoding: "utf8" })
  .filter((name) => name.endsWith(".ts"))
  .map((name) => ({ name: name.replace(/\\/g, "/"), text: readFileSync(`src/${name}`, "utf8") }));

describe("errors of the library", () => {
  it("never are a plain Error", () => {
    const plain = sources.flatMap(({ name, text }) =>
      (text.match(/throw (?:new )?(?:Error|TypeError|RangeError)\b|extends Error\b/g) ?? []).map(
        (found) => `${name}: ${found}`,
      ),
    );
    const expected = ["errors/BaseError.ts: extends Error"];
    // Changing a frozen date fails the way changing a frozen object does
    if (sources.some(({ name }) => name === "ledger/restore.ts")) {
      expected.push("ledger/restore.ts: throw new TypeError");
    }
    expect(plain.sort()).toEqual(expected.sort());
  });

  it("are all listed in the error handling guide", () => {
    const guide = readFileSync("docs/guides/error-handling.md", "utf8");
    for (const [name, code] of Object.entries(MonetraErrorCode)) {
      expect(guide).toContain(`| \`${code}\``);
      expect(guide).toContain(`\`MonetraErrorCode.${name}\``);
    }
  });

  it.each<[string, () => unknown, string]>([
    ["text that is no amount", () => Money.fromMajor("abc", "USD"), "Invalid characters in amount"],
    ["an unknown currency", () => money("1", "XXY"), "Currency 'XXY' not found in registry."],
    ["division by zero", () => money("1", "USD").divide(0), "Division by zero"],
    ["division by empty text", () => money("1", "USD").divide(""), "Division by zero"],
    ["a factor with an exponent", () => money("1", "USD").multiply("1e5"), "Scientific notation"],
    ["no ratios", () => money("1", "USD").allocate([]), "Cannot allocate to empty ratios"],
    ["ratios of zero", () => money("1", "USD").allocate([0]), "Total ratio must be greater"],
    ["nothing to compare", () => Money.min(), "At least one Money value required"],
    [
      "limits the wrong way around",
      () => money("1", "USD").clamp(money("2", "USD"), money("1", "USD")),
      "Clamp min cannot be greater than max",
    ],
    [
      "a missing rate",
      () => new Converter("USD", {}).convert(money("1", "USD"), "EUR"),
      "Exchange rate missing for conversion from USD to EUR",
    ],
    ["two amounts", () => parseLocaleString("$5 or $9", { locale: "en-US" }), "Invalid"],
    [
      "a token without a code",
      () => defineToken({ code: "", symbol: "x", decimals: 2 }),
      "Token definition requires a code",
    ],
  ])("have a code and the same message as before for %s", (_what, run, message) => {
    let error: unknown;
    try {
      run();
    } catch (caught) {
      error = caught;
    }
    expect(error).toBeInstanceOf(MonetraError);
    expect((error as MonetraError).message).toContain(message);
    expect((error as MonetraError).code).toBe(MonetraErrorCode.INVALID_ARGUMENT);
  });
});
