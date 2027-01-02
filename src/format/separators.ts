/** How a locale writes an amount of money. */
export interface AmountStyle {
  group: string;
  decimal: string;
  /** Decimal separator of plain numbers, when it differs and is not ambiguous. */
  otherDecimal?: string;
  /** Writes a whole number with the separators and digits of the locale. */
  formatInteger(value: bigint): string;
}

const styles = new Map<string, AmountStyle>();
const MAX_STYLES = 50;

/**
 * Some locales write money differently from plain numbers: fr-CH has 1'234,5
 * but 1'234.50 CHF. Amounts use the separators for money.
 *
 * The exception is a locale where that would swap the meaning of a separator.
 * In en-DE, `Intl` writes 1.234,50 as a number and as dollars, but 1,234.50 as
 * euros, and it differs per version of Node.js. "1.234" would then be 1234 or
 * 1.234 depending on the currency, so these keep the separators of numbers.
 */
export function amountStyle(locale: string): AmountStyle {
  const cached = styles.get(locale);
  if (cached) return cached;

  const separators = (format: Intl.NumberFormat) => {
    const parts = format.formatToParts(1234567.5);
    const find = (type: string, fallback: string) =>
      parts.find((part) => part.type === type)?.value ?? fallback;
    return { group: find("group", ","), decimal: find("decimal", ".") };
  };
  const numbers = separators(
    new Intl.NumberFormat(locale, { minimumFractionDigits: 1 }),
  );
  // The separators can depend on the currency, and a parser does not always
  // know that, so one currency decides for all.
  const currency = { style: "currency", currency: "USD" } as const;
  const money = separators(new Intl.NumberFormat(locale, currency));
  const swapped =
    money.group === numbers.decimal || money.decimal === numbers.group;
  // The Cape Verdean escudo sign can be a decimal separator
  const useMoney = !swapped && /^[.,\u066B]$/.test(money.decimal);

  const integers = new Intl.NumberFormat(locale, {
    ...(useMoney ? currency : {}),
    useGrouping: true,
    minimumFractionDigits: 0,
    maximumFractionDigits: 0,
  });
  const style: AmountStyle = {
    ...(useMoney ? money : numbers),
    formatInteger: (value) =>
      integers
        .formatToParts(value)
        .filter((part) => part.type === "integer" || part.type === "group")
        .map((part) => part.value)
        .join(""),
  };
  if (style.decimal !== numbers.decimal) style.otherDecimal = numbers.decimal;

  // The locale can come from a request, so the cache has a limit
  if (styles.size >= MAX_STYLES) styles.clear();
  styles.set(locale, style);
  return style;
}
