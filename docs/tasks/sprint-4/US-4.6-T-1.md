---
id: US-4.6-T-1
story: US-4.6
sprint: 4
assignee: Alex Kirkman
estimate_hours: 3
---

# Remove placeholder tabs and add cents-first price entry

## Description
Serves User Story 4.6 (Release Polish): "As a member, I want the app to show only screens that work and to enter prices the way banking apps do, so that the app feels finished and prices are quick to type correctly." Right now the tab bar has two placeholder tabs, Payments (`src/app/(app)/payments.tsx`) and Settings (`src/app/(app)/settings.tsx`). Both only render `PlaceholderScreen`. Nothing in the app navigates to them: the Pay me push handler opens the receipt screen, not a tab. This task removes both tabs, their screens, and the now-unused `PlaceholderScreen`. It also changes the receipt form's manual price fields (item price, Tax, Tip in `src/components/add-receipt-modal.tsx`) to fill in from the cents, like Zelle or Venmo. The digits-to-cents logic lives in a new pure module, `src/lib/price-input.ts`. Drafts keep storing prices as `"12.50"` text, so `parseCents`, `computeTotals`, the validators, saved drafts, scan prefill, and `saveReceipt`'s `amount_cents` all work unchanged. The receipt-level payments feature (`PaymentsCard`, `src/lib/payments.ts`) is out of scope and unchanged.

## Specs
- The signed-in tab bar shows exactly three tabs, in this order: Home, Stats, Account.
  - `src/app/(app)/payments.tsx`, `src/app/(app)/settings.tsx`, and `src/components/placeholder-screen.tsx` are deleted. Their `Tabs.Screen` entries in `src/app/(app)/_layout.tsx` and their `TAB_ITEMS` entries in `src/components/bottom-tab-bar.tsx` are removed.
  - The deep links `receipts://payments` and `receipts://settings` now open Expo Router's unmatched-route screen. Nothing in the app creates these links.
- `src/lib/price-input.ts` exports:
  - `MAX_PRICE_CENTS = 9_999_999` ($99,999.99).
  - `digitsToCents(text)`: ignores every non-digit character and reads the rest as a whole number of cents. Returns `null` when the number is above `MAX_PRICE_CENTS`. `""` → `0`, `"1"` → `1`, `"12"` → `12`, `"1200"` → `1200`, `"$12.50"` → `1250`, `"0012"` → `12`.
  - `priceDisplay(text)`: the text a price field shows for a stored draft value. `""` → `""`, so the `$0.00` placeholder shows. A valid amount is shown with `formatCents`, e.g. `"12.5"` → `"$12.50"`. Text that isn't a valid amount (such as a scanned negative discount) is shown as is.
  - `nextPriceText(prev, typed)`: the new stored value after the user changes a field that was showing `priceDisplay(prev)`.
    - Typing (one character added): a typed digit is appended to the right end of the amount, wherever it was inserted. A typed non-digit is ignored.
    - Pasting (more than one character added at once): the digits in the pasted text replace the current amount, ignoring non-digit characters. Pasting `"$12.50"` into a field showing `$5.00` gives `"12.50"`. A paste with no digits is ignored and `prev` is returned.
    - Removing characters removes that many digits from the right end.
    - A change that would go over `MAX_PRICE_CENTS` is ignored and `prev` is returned.
    - An amount of zero returns `""`.
    - Otherwise it returns the amount as `"D.CC"` text (e.g. `"12.00"`), built with integer math only.
- The item price, Tax, and Tip fields in the receipt form:
  - use `keyboardType="number-pad"` and the placeholder `"$0.00"`
  - show their value with `priceDisplay` and update through `nextPriceTextFromDigits`, so typing `1`, `2`, `0`, `0` shows `$0.01`, `$0.12`, `$1.20`, `$12.00`, and backspace removes the last digit
  - keep the cursor at the end of the text, even if the user taps into the middle of the number
- Opening a saved draft or a scanned receipt shows each price as `$x.xx`, and typing keeps filling in from the right (e.g. `$5.00` then `1` → `$50.01`).
- Submitting or saving a draft sends the same `"D.CC"` text, so the stored `amount_cents` matches the amount on screen.

## Requirements
- Keep the digits-to-cents logic in `src/lib/price-input.ts` as pure functions with no floating-point math, and reuse `formatCents` from `src/lib/receipt-form.ts` for display.
- Don't change the draft model, `parseCents`, `computeTotals`, the validators, or the receipt save path.
- Update the tab bar test in `tests/unit/demo-ux-updates.test.tsx` for three tabs, and remove the `PlaceholderScreen` test.
- Update the existing receipt-form tests whose typed values now mean cents.
- No backend or database changes, and no new dependencies.
- Must pass `npx expo lint`, `npx tsc --noEmit`, and `npm test` (both `test:unit` and `test:ui`) with zero errors.

## Acceptance criteria
1. The tab bar shows only Home, Stats, and Account, and the Payments and Settings screens and the placeholder screen component no longer exist.
2. `digitsToCents` and `nextPriceText` fill amounts in from the cents ("" → $0.00, "1" → $0.01, "12" → $0.12, "1200" → $12.00), remove the last digit on backspace, append typed digits on the right even when they are inserted mid-number, replace the current amount with the digits of pasted text (pasting "$12.50" over $5.00 → $12.50), and ignore input past $99,999.99.
3. The receipt form's item price, Tax, and Tip fields use a number pad, keep the cursor at the end, show amounts as `$x.xx`, and fill in from the cents as the user types.
4. Submitting a receipt typed this way sends the amount shown on screen. A saved draft opens showing its current amounts, and typing keeps filling in from the right.
