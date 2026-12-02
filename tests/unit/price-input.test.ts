import assert from "node:assert/strict";
import { describe, it } from "node:test";

import {
  digitsToCents,
  MAX_PRICE_CENTS,
  nextPriceText,
  nextPriceTextFromDigits,
  priceDigits,
  priceDisplay,
} from "@/lib/price-input";
import { parseCents } from "@/lib/receipt-form";

/**
 * Types digits one at a time into a field, the way a number pad does: each
 * keystroke adds one character to the end of what the field shows.
 * @param start Stored value before typing
 * @param keys Characters to type
 * @returns The field's shown text after each keystroke
 */
function typeKeys(start: string, keys: string): string[] {
  let stored = start;
  const shown: string[] = [];
  for (const key of keys) {
    stored = nextPriceText(stored, priceDisplay(stored) + key);
    shown.push(priceDisplay(stored));
  }
  return shown;
}

/**
 * Presses backspace once on a field.
 * @param stored Stored value before the keystroke
 * @returns Stored value after the keystroke
 */
function backspace(stored: string): string {
  return nextPriceText(stored, priceDisplay(stored).slice(0, -1));
}

describe("User Story 4.6 Task 1: cents-first price entry", () => {
  it("US-4.6-T-1: digitsToCents reads digits as cents and ignores everything else", () => {
    assert.equal(digitsToCents(""), 0);
    assert.equal(digitsToCents("1"), 1);
    assert.equal(digitsToCents("12"), 12);
    assert.equal(digitsToCents("1200"), 1200);
    assert.equal(digitsToCents("$12.50"), 1250);
    assert.equal(digitsToCents("0012"), 12);
    assert.equal(digitsToCents("abc"), 0);
    assert.equal(digitsToCents("1,234.56 USD"), 123456);
  });

  it("US-4.6-T-1: digitsToCents caps at $99,999.99", () => {
    assert.equal(MAX_PRICE_CENTS, 9_999_999);
    assert.equal(digitsToCents("9999999"), 9_999_999);
    assert.equal(digitsToCents("10000000"), null);
    assert.equal(digitsToCents("123456789012345678901234567890"), null);
    assert.equal(digitsToCents("0000009999999"), 9_999_999);
  });

  it("US-4.6-T-1: typing fills in from the cents", () => {
    assert.equal(priceDisplay(""), "");
    assert.deepEqual(typeKeys("", "1200"), ["$0.01", "$0.12", "$1.20", "$12.00"]);
  });

  it("US-4.6-T-1: backspace removes the last digit, back to empty", () => {
    let stored = "12.00";
    stored = backspace(stored);
    assert.equal(priceDisplay(stored), "$1.20");
    stored = backspace(stored);
    stored = backspace(stored);
    assert.equal(priceDisplay(stored), "$0.01");
    stored = backspace(stored);
    assert.equal(stored, "");
    assert.equal(backspace(stored), "");
  });

  it("US-4.6-T-1: typed non-digits and leading zeros are ignored", () => {
    assert.deepEqual(typeKeys("", "0.$1"), ["", "", "", "$0.01"]);
    assert.equal(nextPriceText("1.25", "$1.25-"), "1.25");
  });

  it("US-4.6-T-1: a digit typed in the middle of the number is still added on the right", () => {
    assert.equal(nextPriceText("12.50", "$132.50"), "125.03");
    assert.equal(nextPriceText("12.50", "9$12.50"), "125.09");
  });

  it("US-4.6-T-1: a paste replaces the amount with the pasted digits", () => {
    assert.equal(nextPriceText("", "$12.50"), "12.50");
    assert.equal(nextPriceText("5.00", "$5.00$12.50"), "12.50");
    assert.equal(nextPriceText("5.00", "$12.50"), "12.50");
    assert.equal(nextPriceText("5.00", "1200"), "12.00");
    assert.equal(nextPriceText("5.00", "$5.00abc"), "5.00");
  });

  it("US-4.6-T-1: input past $99,999.99 is ignored", () => {
    assert.equal(nextPriceText("99999.99", "$99999.991"), "99999.99");
    assert.equal(nextPriceText("5.00", "$5.0012345678"), "5.00");
    assert.deepEqual(typeKeys("", "123456789"), [
      "$0.01", "$0.12", "$1.23", "$12.34", "$123.45", "$1234.56", "$12345.67",
      "$12345.67", "$12345.67",
    ]);
  });

  it("US-4.6-T-1: stored text always reads back as the same whole cents", () => {
    for (const cents of [1, 9, 10, 99, 100, 101, 1999, 12345, 9_999_999]) {
      const stored = nextPriceText("", `$${cents}`);
      assert.match(stored, /^\d+\.\d{2}$/);
      assert.equal(parseCents(stored), cents);
    }
  });

  it("US-4.6-T-1: priceDisplay formats saved amounts and shows invalid text as is", () => {
    assert.equal(priceDisplay("5"), "$5.00");
    assert.equal(priceDisplay("0.50"), "$0.50");
    assert.equal(priceDisplay("12.5"), "$12.50");
    assert.equal(priceDisplay("-2.00"), "-2.00");
  });

  it("US-4.6-T-1: priceDigits gives the raw digits the hidden input holds", () => {
    assert.equal(priceDigits(""), "");
    assert.equal(priceDigits("0.05"), "5");
    assert.equal(priceDigits("5"), "500");
    assert.equal(priceDigits("12.50"), "1250");
    assert.equal(priceDigits("-2.00"), "200");
  });

  it("US-4.6-T-1: nextPriceTextFromDigits types, deletes, and pastes against the raw digits", () => {
    // Typing appends: "" -> 1 -> 12 -> 120 -> 1200.
    let stored = "";
    const shown: string[] = [];
    for (const key of "1200") {
      stored = nextPriceTextFromDigits(stored, priceDigits(stored) + key);
      shown.push(priceDisplay(stored));
    }
    assert.deepEqual(shown, ["$0.01", "$0.12", "$1.20", "$12.00"]);

    // Backspace removes the last digit, back to empty.
    assert.equal(nextPriceTextFromDigits("12.00", "120"), "1.20");
    assert.equal(nextPriceTextFromDigits("0.01", ""), "");

    // A digit inserted mid-number still goes on the right.
    assert.equal(nextPriceTextFromDigits("5.00", "5700"), "50.07");

    // Pastes replace the amount; no digits or over the cap are ignored.
    assert.equal(nextPriceTextFromDigits("", "$12.50"), "12.50");
    assert.equal(nextPriceTextFromDigits("5.00", "500$12.50"), "12.50");
    assert.equal(nextPriceTextFromDigits("5.00", "500abc"), "5.00");
    assert.equal(nextPriceTextFromDigits("5.00", "50012345678"), "5.00");
    assert.equal(nextPriceTextFromDigits("99999.99", "99999991"), "99999.99");

    // A typed non-digit or a leading zero changes nothing.
    assert.equal(nextPriceTextFromDigits("1.25", "125."), "1.25");
    assert.equal(nextPriceTextFromDigits("", "0"), "");
  });

  it("US-4.6-T-1: editing a saved amount keeps filling in from the right", () => {
    assert.deepEqual(typeKeys("5", "1"), ["$50.01"]);
    assert.equal(priceDisplay(backspace("5")), "$0.50");
  });
});
