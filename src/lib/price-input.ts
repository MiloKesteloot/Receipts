/**
 * Cents-first price entry (US 4.6 Task 1), like Zelle or Venmo: digits fill
 * in from the right, so typing 1, 2, 0, 0 shows $0.01, $0.12, $1.20, $12.00.
 *
 * Prices are still stored as "12.50" text, so drafts, scans, totals, and
 * saving (`parseCents`) work unchanged. Only integer math is used, so there is
 * no floating-point rounding.
 */

import { formatCents, parseCents } from "@/lib/receipt-form";

/** Largest price a field accepts, in cents ($99,999.99). */
export const MAX_PRICE_CENTS = 9_999_999;

/** Most digits a price can have once leading zeros are dropped. */
const MAX_DIGITS = String(MAX_PRICE_CENTS).length;

/**
 * Keeps only the digits of some text, without leading zeros.
 * @param text Any text
 * @returns Digit string such as "1250", or "" when there are none (or only zeros)
 */
function digitsOf(text: string): string {
  return text.replace(/\D/g, "").replace(/^0+/, "");
}

/**
 * Reads the digits of some text as a whole number of cents.
 *
 * Examples: "1200" → 1200, "$12.50" → 1250, "" → 0, "10000000" → null (over the cap).
 * @param text Text such as "1200" or "$12.50"; non-digits are ignored
 * @returns Cents (0 when there are no digits), or null when over MAX_PRICE_CENTS
 */
export function digitsToCents(text: string): number | null {
  const digits = digitsOf(text);
  if (digits === "") return 0;
  // Check the length first so a huge paste never reaches Number().
  if (digits.length > MAX_DIGITS) return null;
  const cents = Number(digits);
  return cents > MAX_PRICE_CENTS ? null : cents;
}

/**
 * Writes cents as stored draft text.
 * @param cents Whole, non-negative cents
 * @returns Text such as "12.00", or "" for zero
 */
function centsToText(cents: number): string {
  if (cents === 0) return "";
  const dollars = Math.floor(cents / 100);
  return `${dollars}.${String(cents % 100).padStart(2, "0")}`;
}

/**
 * The formatted amount a price field shows for a stored draft value.
 *
 * Examples: "12.5" → "$12.50", "" → "", "-2.00" → "-2.00" (not a valid amount,
 * so it is shown as is and the form's warning stays visible).
 * @param stored Stored draft value, such as "12.5" or ""
 * @returns "$12.50" for a valid amount, "" when empty, or the text as is when it is not a valid amount
 */
export function priceDisplay(stored: string): string {
  if (stored.trim() === "") return "";
  const cents = parseCents(stored);
  return cents === null ? stored : formatCents(cents);
}

/**
 * The raw digits a price field's hidden input holds for a stored draft value.
 *
 * Examples: "12.50" → "1250", "0.05" → "5", "" → "".
 * @param stored Stored draft value, such as "12.50" or ""
 * @returns Digits such as "1250", or "" when empty or zero
 */
export function priceDigits(stored: string): string {
  return digitsOf(priceDisplay(stored));
}

/**
 * The new stored value after the user edits a price field that was showing
 * `priceDisplay(prev)`. One typed digit is added on the right wherever it was
 * inserted; a paste (several characters at once) replaces the amount with its
 * digits; removing characters removes that many digits from the right.
 *
 * Examples: ("12.50", "$12.505") → "125.05", ("12.50", "$12.5") → "1.25",
 * ("5.00", "$5.00$12.50") → "12.50".
 * @param prev Stored draft value before the edit
 * @param typed The field's text after the edit
 * @returns The new stored value: "D.CC" text, "" for zero, or prev when the edit is ignored
 */
export function nextPriceText(prev: string, typed: string): string {
  return applyEdit(prev, priceDisplay(prev), typed);
}

/**
 * Same as `nextPriceText`, for a field whose hidden input holds
 * `priceDigits(prev)` (the overlay pattern used by the receipt form).
 *
 * Examples: ("12.50", "12505") → "125.05", ("12.50", "125") → "1.25",
 * ("5.00", "500$12.50") → "12.50".
 * @param prev Stored draft value before the edit
 * @param typed The input's text after the edit
 * @returns The new stored value: "D.CC" text, "" for zero, or prev when the edit is ignored
 */
export function nextPriceTextFromDigits(prev: string, typed: string): string {
  return applyEdit(prev, priceDigits(prev), typed);
}

/**
 * Finds what one edit changed, by trimming the text both versions share at
 * the start and end. Works for an insertion anywhere, not just at the end.
 * @param before The field's text before the edit
 * @param after The field's text after the edit
 * @returns The inserted text and how many characters were removed
 */
function findChange(
  before: string,
  after: string
): { inserted: string; removedCount: number } {
  const shortest = Math.min(before.length, after.length);
  let samePrefix = 0;
  while (samePrefix < shortest && before[samePrefix] === after[samePrefix]) {
    samePrefix += 1;
  }
  let sameSuffix = 0;
  while (
    sameSuffix < shortest - samePrefix &&
    before[before.length - 1 - sameSuffix] === after[after.length - 1 - sameSuffix]
  ) {
    sameSuffix += 1;
  }
  return {
    inserted: after.slice(samePrefix, after.length - sameSuffix),
    removedCount: before.length - samePrefix - sameSuffix,
  };
}

/**
 * The digits of a paste. Pasting next to the old amount keeps the old text in
 * the field, so it is dropped; pasting over it already replaced it.
 * @param before The field's text before the paste
 * @param after The field's text after the paste
 * @returns The pasted digits, or "" when the paste had none
 */
function pastedDigits(before: string, after: string): string {
  const keptOld = before !== "" && after.includes(before);
  return digitsOf(keptOld ? after.replace(before, "") : after);
}

/**
 * Applies one edit of a field's text to a stored price: a paste replaces the
 * amount, typing appends one digit, and deleting drops digits from the right.
 * @param prev Stored draft value before the edit
 * @param before The field's text before the edit
 * @param after The field's text after the edit
 * @returns The new stored value, or prev when the edit is ignored
 */
function applyEdit(prev: string, before: string, after: string): string {
  const { inserted, removedCount } = findChange(before, after);

  let digits: string;
  if (inserted.length > 1) {
    digits = pastedDigits(before, after);
    if (digits === "") return prev;
  } else {
    digits = digitsOf(before);
    if (removedCount > 0) {
      digits = digits.slice(0, Math.max(0, digits.length - removedCount));
    }
    if (/^\d$/.test(inserted)) digits += inserted;
  }

  const cents = digitsToCents(digits);
  return cents === null ? prev : centsToText(cents);
}
