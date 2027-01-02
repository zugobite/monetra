import { Currency } from "../currency/Currency";
import { getAllCurrencies, isCurrencyRegistered } from "../currency/registry";

/** Everyday spellings that neither the registry nor `Intl` has. */
const INFORMAL = "us$ fr sfr tl руб р грн 円 元 圓 원".split(" ");

/**
 * Letters that are a currency symbol but also shorten thousand, lakh, million,
 * billion or trillion. After an amount they are only read as a symbol when the
 * currency is known: "5 K" is 5 kyat or 5,000.
 */
const SHORT_SCALE = /^[klmbt]$/;

/** Longer than any currency name. Keeps hostile input cheap to refuse. */
const MAX_LENGTH = 200;

interface Vocabulary {
  symbols: Set<string>;
  names: Set<string>;
  words: Set<string>;
}

const vocabularies = new Map<string, Vocabulary>();
const MAX_VOCABULARIES = 50;

/** Plural forms differ per language, so each of these can give another name. */
const PLURAL_SAMPLES = [0, 1, 2, 3, 5, 11, 20, 100, 1.5, 1e6];

function wordsOf(text: string): string[] {
  return text.toLowerCase().match(/[\p{L}\p{M}]+/gu) ?? [];
}

/** How `Intl` writes the built-in currencies in a locale. */
function vocabularyOf(locale: string): Vocabulary {
  const cached = vocabularies.get(locale);
  if (cached) return cached;

  const symbols = new Set<string>();
  const names = new Set<string>();
  const words = new Set<string>();
  const codes = Object.keys(getAllCurrencies()).filter((code) =>
    /^[A-Z]{3}$/.test(code),
  );
  for (const currency of codes) {
    for (const currencyDisplay of ["symbol", "narrowSymbol", "name"] as const) {
      const isName = currencyDisplay === "name";
      const formatter = new Intl.NumberFormat(locale, {
        style: "currency",
        currency,
        currencyDisplay,
        // The name depends on the decimals: "1 dollar", but "1.00 dollars"
        minimumFractionDigits: 0,
        maximumFractionDigits: 2,
      });
      for (const sample of isName ? PLURAL_SAMPLES : [1]) {
        const text = formatter
          .formatToParts(sample)
          .filter((part) => part.type === "currency")
          .map((part) => part.value)
          .join(" ");
        if (!isName) {
          const symbol = tokenKey(text.replace(/\p{Cf}/gu, ""));
          if (!SHORT_SCALE.test(symbol)) symbols.add(symbol);
          continue;
        }
        const parts = wordsOf(text.replace(/\p{Cf}/gu, ""));
        names.add(parts.join(" "));
        // Shorter ones are words such as "de", or shorten a number
        parts
          .filter((word) => word.length >= 3)
          .forEach((word) => words.add(word));
      }
    }
  }

  // A few languages use one word for a country and for a number
  const compact = new Intl.NumberFormat(locale, {
    notation: "compact",
    compactDisplay: "long",
  });
  for (let size = 1e3; size < 1e15; size *= 10) {
    for (const part of compact.formatToParts(size)) {
      if (part.type === "compact") {
        wordsOf(part.value).forEach((word) => words.delete(word));
      }
    }
  }

  // The locale can come from a request, so the cache has a limit
  if (vocabularies.size >= MAX_VOCABULARIES) vocabularies.clear();
  const vocabulary = { symbols, names, words };
  vocabularies.set(locale, vocabulary);
  return vocabulary;
}

/** "Rs." and "kr." are written with and without the dot. */
function tokenKey(token: string): string {
  return token.toLowerCase().replace(/[.,:]+$/, "");
}

/** Codes and symbols of every registered currency. */
function registeredSymbols(): Set<string> {
  const known = new Set(INFORMAL);
  for (const { code, symbol } of Object.values(getAllCurrencies())) {
    known.add(tokenKey(code));
    known.add(tokenKey(symbol));
  }
  return known;
}

/**
 * Whether the text before or after an amount only says which currency it is in.
 *
 * Anything else may change the amount, such as the "k" of "5k" or the "million"
 * of "1.5 million", so it cannot be ignored.
 *
 * @param text - The text, without signs and brackets.
 * @param currency - The expected currency, when the caller knows it.
 */
export function isCurrencyText(
  text: string,
  locale: string,
  side: "before" | "after",
  currency?: Currency,
): boolean {
  const trimmed = text.trim();
  if (/^[\p{Sc}\s]*$/u.test(trimmed)) return true;
  if (trimmed.length > MAX_LENGTH) return false;

  const own = currency
    ? [tokenKey(currency.code), tokenKey(currency.symbol)]
    : [];
  if (own.includes(tokenKey(trimmed))) return true;

  let registered: Set<string> | undefined;
  const isSymbol = (token: string): boolean => {
    if (own.includes(token) || isCurrencyCode(token)) return true;
    if (side === "after" && SHORT_SCALE.test(token)) return false;
    registered ??= registeredSymbols();
    return registered.has(token);
  };

  const rest = trimmed
    .split(/\s+/)
    .filter((token) => !isSymbol(tokenKey(token)))
    .join(" ");
  if (/^[\p{Sc}\s]*$/u.test(rest)) return true;
  // Names have punctuation, as in "pa'angas". A dash or bracket that is still
  // here could mean a negative amount, and a percent sign another amount.
  if (
    !/^[\p{L}\p{M}\p{Sc}\p{P}\s]*$/u.test(rest) ||
    /[\p{Pd}\p{Ps}\p{Pe}%\u2030\u2031\u066A\u0609\u060A\uFE6A\uFF05#*@]/u.test(
      rest,
    )
  ) {
    return false;
  }
  const allWords = wordsOf(rest);
  if (allWords.length === 0) return false;
  const words = allWords.filter((word) => !isSymbol(word));
  if (words.length === 0) return true;

  const vocabulary = vocabularyOf(locale);
  return (
    vocabulary.symbols.has(tokenKey(rest)) ||
    vocabulary.names.has(wordsOf(trimmed).join(" ")) ||
    words.every((word) => vocabulary.words.has(word))
  );
}

/** Whether the word is the code of a registered currency, in any case. */
export function isCurrencyCode(word: string): boolean {
  return isCurrencyRegistered(word.toUpperCase());
}
