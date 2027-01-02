import { Currency } from "../currency/Currency";
import { InvalidPrecisionError } from "../errors";
import { isCurrencyCode, isCurrencyText } from "./currencyText";
import { amountStyle } from "./separators";
import { InvalidArgumentError } from "../errors/InvalidArgumentError";

/**
 * Options for locale-aware parsing.
 */
export interface LocaleParseOptions {
  /**
   * The locale to use for parsing (e.g., "en-US", "de-DE").
   * Used to detect decimal and grouping separators.
   */
  locale: string;
}

/**
 * Replaces the locale's digits (Arabic-Indic, Bengali, ...) with 0-9.
 */
function asciiDigits(amount: string, locale: string): string {
  const foreignDigit = /[^\d\P{Nd}]/u;
  if (!foreignDigit.test(amount)) return amount;
  const formatter = new Intl.NumberFormat(locale, { useGrouping: false });
  let result = amount;
  for (let digit = 0; digit <= 9; digit++) {
    result = result.split(formatter.format(digit)).join(String(digit));
  }
  // Leaving a digit of some other script would drop it from the amount later
  if (foreignDigit.test(result)) {
    throw new InvalidArgumentError("Invalid characters in amount");
  }
  return result;
}

/** Position of the last digit. */
function lastDigit(text: string): number {
  let i = text.length - 1;
  while (text[i] < "0" || text[i] > "9") i--;
  return i;
}

/**
 * Checks the text between the first and the last digit. Anything unexpected in
 * there would otherwise be dropped, turning "$5 or $9" into 59 and an en-US
 * "12,34" into 1234.
 */
function assertOneAmount(text: string, group: string, decimal: string): void {
  // People also group with spaces and apostrophes, whatever the locale says
  const [integer, ...fractions] = text
    .split(group)
    .join(" ")
    .replace(/[\s'\u2019]/g, " ")
    .split(decimal);
  if (fractions.length > 1 || fractions.some((part) => !/^\d*$/.test(part))) {
    throw new InvalidArgumentError("Invalid characters in amount");
  }

  const groups = integer.split(" ");
  if (groups.some((part) => !/^\d*$/.test(part))) {
    throw new InvalidArgumentError("Invalid characters in amount");
  }
  const validGroups =
    groups.length === 1 ||
    (groups[0].length <= 3 &&
      groups[groups.length - 1].length === 3 &&
      // Indian and similar formats group by two: 12,34,567
      groups.slice(1).every((part) => part.length === 2 || part.length === 3));
  if (!validGroups) {
    throw new InvalidArgumentError("Invalid digit grouping in amount");
  }
}

/**
 * Reads the sign from the text around the digits, and checks that the rest of
 * it only names a currency.
 */
function readSign(
  before: string,
  after: string,
  locale: string,
  currency?: Currency,
): boolean {
  // "5.-" and "100/-" are prices without cents, not negative amounts
  if (/^\s*[.,/]\s*-/.test(after)) {
    throw new InvalidArgumentError("Invalid characters in amount");
  }

  // Brackets around something else, as in "$5 (USD)", say nothing about a sign
  const unwrap = (text: string) =>
    text
      .replace(/\uFF08/g, "(")
      .replace(/\uFF09/g, ")")
      .replace(/\(([^()]*)\)/g, " $1 ")
      .replace(/\[([^[\]]*)\]/g, " $1 ")
      // The hyphen in "US-Dollar" or "St.-Helena-Pfund" is not a minus
      .replace(/([\p{L}\p{M}.])\s*\p{Pd}\s*(?=\p{L})/gu, "$1 ");
  let prefix = unwrap(before);
  let suffix = unwrap(after);
  const inBrackets = prefix.includes("(") && suffix.includes(")");
  if (inBrackets) {
    prefix = prefix.replace("(", " ");
    suffix = suffix.replace(")", " ");
  }

  const signs = `${prefix}${suffix}`.match(/[+-]/g) ?? [];
  if (signs.length > 1) {
    throw new InvalidArgumentError(
      "Invalid characters in amount: more than one sign",
    );
  }

  for (const [signed, side] of [
    [prefix, "before"],
    [suffix, "after"],
  ] as const) {
    const text = signed.replace(/[+-]/, " ");
    if (!isCurrencyText(text, locale, side, currency)) {
      throw new InvalidArgumentError(
        `Invalid characters in amount: "${text.trim().slice(0, 40)}" is not a currency`,
      );
    }
  }
  return inBrackets || signs[0] === "-";
}

/**
 * Parses a locale-formatted string into a normalized decimal string.
 *
 * Handles locale-specific decimal separators (e.g., comma in German "1.234,56")
 * and grouping separators (e.g., period in German "1.234"), the locale's own
 * digits, and negatives written with a minus sign on either side, a Unicode
 * minus (as Swedish does), or accounting parentheses.
 *
 * Around the amount, only currency symbols, codes and names are accepted. Other
 * text can change the amount, as in "5k" or "1.5 million".
 *
 * @param amount - The locale-formatted amount string (e.g., "1,234.56" or "1.234,56").
 * @param options - The locale options.
 * @returns A normalized decimal string (e.g., "1234.56").
 * @throws {InvalidArgumentError} If the text is not one amount, as in "1e5", "5k", "12-34" or "$5 or $9", or if
 * the digit groups do not fit, as in "12,34" or ",50" for en-US.
 * @example
 * parseLocaleString("1.234,56", { locale: "de-DE" }); // "1234.56"
 * parseLocaleString("1,234.56", { locale: "en-US" }); // "1234.56"
 */
export function parseLocaleString(
  amount: string,
  options: LocaleParseOptions,
): string {
  return normalizeAmount(amount, options);
}

function normalizeAmount(
  amount: string,
  options: LocaleParseOptions,
  currency?: Currency,
): string {
  const style = amountStyle(options.locale);
  const groupSeparator = style.group;
  let decimalSeparator = style.decimal;

  // Handle the case where group and decimal separators are the same
  // (shouldn't happen, but be defensive)
  if (groupSeparator === decimalSeparator) {
    throw new InvalidArgumentError(
      `Invalid locale configuration: group and decimal separators are the same for locale ${options.locale}`,
    );
  }

  const normalized = asciiDigits(amount, options.locale).replace(
    /[\u2212\uFE63\uFF0D]/g,
    "-",
  );
  if (!/\d/.test(normalized)) {
    throw new InvalidArgumentError("Invalid format: no digits in amount");
  }

  // "1e5" or "12-34" is not one amount. Dropping the middle would invent one.
  if (/\d[eE][+-]?\d/.test(normalized)) {
    throw new InvalidArgumentError("Scientific notation not supported");
  }
  if (/\d(?:\p{L}|-)+\d/u.test(normalized)) {
    throw new InvalidArgumentError("Invalid characters in amount");
  }

  const first = normalized.search(/\d/);
  const last = lastDigit(normalized) + 1;
  const digits = normalized.slice(first, last);
  // Arabic and Hebrew amounts have invisible direction marks around the sign
  let before = normalized.slice(0, first).replace(/\p{Cf}/gu, "");
  const after = normalized.slice(last).replace(/\p{Cf}/gu, "");
  // Someone in fr-CH may type 12,50, although amounts are written as 12.50
  const { otherDecimal } = style;
  if (
    otherDecimal !== undefined &&
    (digits.includes(otherDecimal) || before.endsWith(otherDecimal)) &&
    !digits.includes(decimalSeparator)
  ) {
    decimalSeparator = otherDecimal;
  }
  assertOneAmount(digits, groupSeparator, decimalSeparator);

  // ".50" has no digit before its separator. In "Rs.50" the dot belongs to the
  // symbol, but nobody writes a code such as "USD." with one.
  const separator = before.slice(-1);
  let startsWithDecimal = false;
  if ([".", ",", groupSeparator, decimalSeparator].includes(separator)) {
    const word = /\p{L}+(?=\.$)/u.exec(before)?.[0];
    const endsSymbol = word !== undefined && !isCurrencyCode(word);
    // A separator for groups cannot come first: ",50" in en-US is not 50
    if (!endsSymbol && !/\s/.test(separator)) {
      if (separator !== decimalSeparator || !/^\d+$/.test(digits)) {
        throw new InvalidArgumentError("Invalid digit grouping in amount");
      }
      startsWithDecimal = true;
      before = before.slice(0, -1);
    }
  }

  const isNegative = readSign(
    before,
    // "1,234." is an amount that someone is still typing
    after.replace(/^[.,](?![.,])(?!\s*-)/, ""),
    options.locale,
    currency,
  );

  const number = digits
    .split(groupSeparator)
    .join("")
    .split(decimalSeparator)
    .join(".")
    .replace(/[^\d.]/g, "");
  return `${isNegative ? "-" : ""}${startsWithDecimal ? "." : ""}${number}`;
}

/**
 * Parses a locale-formatted amount string and converts it to Money minor units.
 *
 * This is a convenience function that combines locale parsing with currency validation.
 * Knowing the currency, it also reads a symbol that looks like a short number word, such as the
 * "K" of the Myanmar kyat after an amount.
 *
 * @param amount - The locale-formatted amount string.
 * @param currency - The currency to validate against.
 * @param options - The locale options.
 * @returns The amount in minor units as a BigInt.
 * @throws {InvalidPrecisionError} If the precision exceeds the currency's decimals.
 * @example
 * parseLocaleToMinor("1.234,56", EUR, { locale: "de-DE" }); // 123456n
 */
export function parseLocaleToMinor(
  amount: string,
  currency: Currency,
  options: LocaleParseOptions,
): bigint {
  const normalized = normalizeAmount(amount, options, currency);
  return parseToMinor(normalized, currency);
}

/**
 * Parses a string representation of a major unit amount into minor units.
 *
 * Validates the input format to ensure it is a valid decimal number without
 * scientific notation or ambiguous characters. Checks that the precision
 * does not exceed the currency's allowed decimals.
 *
 * @param amount - The amount string (e.g., "10.50").
 * @param currency - The currency to validate against.
 * @returns The amount in minor units as a BigInt.
 * @throws {InvalidArgumentError} If the format is invalid (scientific notation, non-numeric chars).
 * @throws {InvalidPrecisionError} If the precision exceeds the currency's decimals.
 */
export function parseToMinor(amount: string, currency: Currency): bigint {
  // Validate format
  if (/[eE]/.test(amount)) {
    throw new InvalidArgumentError("Scientific notation not supported");
  }

  // Reject ambiguous separators (commas, spaces, etc.)
  if (/[^0-9.-]/.test(amount)) {
    throw new InvalidArgumentError("Invalid characters in amount");
  }

  // Reject inputs with no digits (e.g. "-" or "")
  if (!/[0-9]/.test(amount)) {
    throw new InvalidArgumentError("Invalid format");
  }

  const parts = amount.split(".");
  if (parts.length > 2) {
    throw new InvalidArgumentError("Invalid format: multiple decimal points");
  }

  const integerPart = parts[0];
  const fractionalPart = parts[1] || "";

  // A minus sign can only come first. BigInt() would accept ".-5" as -5
  if (!/^-?\d*$/.test(integerPart) || !/^\d*$/.test(fractionalPart)) {
    throw new InvalidArgumentError("Invalid format: misplaced minus sign");
  }

  if (fractionalPart.length > currency.decimals) {
    throw new InvalidPrecisionError(
      `Precision ${fractionalPart.length} exceeds currency decimals ${currency.decimals}`,
    );
  }

  // Pad fractional part
  const paddedFractional = fractionalPart.padEnd(currency.decimals, "0");

  const combined = integerPart + paddedFractional;

  return BigInt(combined);
}
