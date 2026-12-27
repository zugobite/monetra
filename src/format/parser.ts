import { Currency } from "../currency/Currency";
import { InvalidPrecisionError } from "../errors";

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
    throw new Error("Invalid characters in amount");
  }
  return result;
}

/** Number of characters after the last digit. */
function reversedSearch(text: string): number {
  for (let i = text.length - 1; i >= 0; i--) {
    if (text[i] >= "0" && text[i] <= "9") return text.length - 1 - i;
  }
  return text.length;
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
    throw new Error("Invalid characters in amount");
  }

  const groups = integer.split(" ");
  if (groups.some((part) => !/^\d*$/.test(part))) {
    throw new Error("Invalid characters in amount");
  }
  const validGroups =
    groups.length === 1 ||
    (groups[0].length <= 3 &&
      groups[groups.length - 1].length === 3 &&
      // Indian and similar formats group by two: 12,34,567
      groups.slice(1).every((part) => part.length === 2 || part.length === 3));
  if (!validGroups) {
    throw new Error("Invalid digit grouping in amount");
  }
}

/**
 * Parses a locale-formatted string into a normalized decimal string.
 *
 * Handles locale-specific decimal separators (e.g., comma in German "1.234,56")
 * and grouping separators (e.g., period in German "1.234"), the locale's own
 * digits, and negatives written with a minus sign on either side, a Unicode
 * minus (as Swedish does), or accounting parentheses.
 *
 * @param amount - The locale-formatted amount string (e.g., "1,234.56" or "1.234,56").
 * @param options - The locale options.
 * @returns A normalized decimal string (e.g., "1234.56").
 * @throws {Error} If the text is not one amount, as in "1e5", "12-34" or "$5 or $9", or if the
 * digit groups do not fit, as in "12,34" for en-US.
 * @example
 * parseLocaleString("1.234,56", { locale: "de-DE" }); // "1234.56"
 * parseLocaleString("1,234.56", { locale: "en-US" }); // "1234.56"
 */
export function parseLocaleString(
  amount: string,
  options: LocaleParseOptions,
): string {
  // Use Intl.NumberFormat to determine the locale's separators
  const parts = new Intl.NumberFormat(options.locale, {
    style: "decimal",
    minimumFractionDigits: 1,
    useGrouping: true,
  }).formatToParts(1234.5);

  let decimalSeparator = ".";
  let groupSeparator = ",";

  for (const part of parts) {
    if (part.type === "decimal") {
      decimalSeparator = part.value;
    } else if (part.type === "group") {
      groupSeparator = part.value;
    }
  }

  // Handle the case where group and decimal separators are the same
  // (shouldn't happen, but be defensive)
  if (groupSeparator === decimalSeparator) {
    throw new Error(
      `Invalid locale configuration: group and decimal separators are the same for locale ${options.locale}`,
    );
  }

  let normalized = asciiDigits(amount, options.locale).replace(
    /[\u2212\uFE63\uFF0D]/g,
    "-",
  );

  // "1e5" or "12-34" is not one amount. Dropping the middle would invent one.
  if (/\d[eE][+-]?\d/.test(normalized)) {
    throw new Error("Scientific notation not supported");
  }
  if (/\d(?:\p{L}|-)+\d/u.test(normalized)) {
    throw new Error("Invalid characters in amount");
  }

  const first = normalized.search(/\d/);
  const last = normalized.length - reversedSearch(normalized);
  const isNegative =
    normalized.slice(0, first === -1 ? undefined : first).includes("-") ||
    normalized.slice(last).includes("-") ||
    normalized.includes("(");
  assertOneAmount(
    normalized.slice(first, last),
    groupSeparator,
    decimalSeparator,
  );

  // A dot after a letter belongs to a symbol such as "Rs." or "kr."
  normalized = normalized.replace(/(\p{L})\./gu, "$1");

  // Separators go first. Some, like the Arabic ones, are neither dot nor comma.
  normalized = normalized.split(groupSeparator).join("");
  normalized = normalized.split(decimalSeparator).join(".");

  // Whatever is left besides digits and separators is a symbol or whitespace
  normalized = normalized.replace(/[^\d.,]/g, "");

  return isNegative ? `-${normalized}` : normalized;
}

/**
 * Parses a locale-formatted amount string and converts it to Money minor units.
 *
 * This is a convenience function that combines locale parsing with currency validation.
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
  const normalized = parseLocaleString(amount, options);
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
 * @throws {Error} If the format is invalid (scientific notation, non-numeric chars).
 * @throws {InvalidPrecisionError} If the precision exceeds the currency's decimals.
 */
export function parseToMinor(amount: string, currency: Currency): bigint {
  // Validate format
  if (/[eE]/.test(amount)) {
    throw new Error("Scientific notation not supported");
  }

  // Reject ambiguous separators (commas, spaces, etc.)
  if (/[^0-9.-]/.test(amount)) {
    throw new Error("Invalid characters in amount");
  }

  // Reject inputs with no digits (e.g. "-" or "")
  if (!/[0-9]/.test(amount)) {
    throw new Error("Invalid format");
  }

  const parts = amount.split(".");
  if (parts.length > 2) {
    throw new Error("Invalid format: multiple decimal points");
  }

  const integerPart = parts[0];
  const fractionalPart = parts[1] || "";

  // A minus sign can only come first. BigInt() would accept ".-5" as -5
  if (!/^-?\d*$/.test(integerPart) || !/^\d*$/.test(fractionalPart)) {
    throw new Error("Invalid format: misplaced minus sign");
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
