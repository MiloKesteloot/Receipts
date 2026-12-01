---
id: US-4.1-T-3
story: US-4.1
sprint: 4
assignee: Daniel Klos
estimate_hours: 4
---

# Add receipt categories and the category and store breakdown cards to the Stats tab

## Description
Serves User Story 4.1 (Group Spending Analytics): "As a member, I want to see where my group's money goes, so that I can track spending and identify purchasing trends." `US-4.1-T-1` added the Stats tab and the shared `loadGroupStats` fetch. This task adds a "Spending by category" pie chart and a "Spending by store" chart. Receipts had no category, so this task also adds a `category` column to `receipts` (Groceries, Dining, Transportation, or Miscellaneous) and a category picker to the add-receipt form. A receipt's store is its `title`. Guessing a category from the store name or from scanned receipts is out of scope, and so are the spending-trends and most-purchased cards (`US-4.1-T-2`).

## Specs
- A new migration (`supabase/migrations/20261201_receipt_category.sql`, mirrored in `supabase/setup.sql`) adds `receipts.category text not null default 'miscellaneous'`, limited to `groceries`, `dining`, `transportation`, and `miscellaneous`. Existing receipts become Miscellaneous.
- `src/lib/receipt-category.ts` lists the four categories in a fixed order with their labels, and `toReceiptCategory` turns any missing or unknown value into Miscellaneous.
- The add-receipt form shows a "Category" picker under Store with the four categories; Miscellaneous is selected for a new receipt, and an edited draft shows the category it was saved with. `saveReceipt` stores the chosen category on insert and update, and drafts keep it in `draft_data`.
- `loadGroupStats` also reads each receipt's `category`.
- `buildCategoryBreakdown(receipts)` in `src/lib/spending-breakdown.ts` adds up receipt totals per category and returns all four categories in the fixed order with their total and a whole-number percent; the percents add up to exactly 100 when anything was spent.
- `buildStoreBreakdown(receipts)` adds up receipt totals per store, combining names that differ only in case or spacing (keeping the first spelling), and sorts by total spent, highest first (ties by name). Each store also has its receipt count.
- The `"Spending by category"` card shows a pie (donut) chart drawn with `react-native-svg`, with one fixed color per category and a legend row for every category showing its label, percent, and amount. The middle of the chart shows the total; tapping a slice or a legend row shows that category's percent and name there instead.
- The `"Spending by store"` card shows a ranked bar for each store with its name, `"N receipts"` (`"1 receipt"`), and total spent. It shows the top 8 at first, and a `"Show all N stores"` button shows the rest (`"Show fewer"` hides them again).
- With no posted receipts, both cards show `"No receipts yet."`.
- Both cards appear on the Stats tab right after the "Spending over time" card and follow the selected group, loading, and error states from `US-4.1-T-1`.

## Requirements
- Run the migration on the Supabase project before deploying: the app sends and reads `category`, so saving receipts and the Stats tab fail until the column exists.
- Read the Stats data from the existing `loadGroupStats` fetch; do not add a new query.
- Keep the category list and the breakdown math in `src/lib/`, as pure functions that can be unit tested without React or Supabase.
- Keep the chart and card components presentational and outside `src/app/`, and reuse `StatsCard`.
- Use category colors that stay distinguishable for color-blind users, and never show a category by color alone.
- Do not add a charting dependency.
- Must pass `npx eslint .`, `npx tsc --noEmit`, and `npm test` (both `test:unit` and `test:ui`) with zero errors.

## Acceptance criteria
1. The add-receipt form lets the user pick Groceries, Dining, Transportation, or Miscellaneous (Miscellaneous by default), and the chosen category is saved with the receipt and kept on drafts.
2. `buildCategoryBreakdown` returns all four categories with their totals and whole-number percents that add up to 100, counting receipts without a category as Miscellaneous.
3. The Spending by category card shows a pie chart and a legend with every category's percent and amount, and tapping a category shows its percent in the middle of the chart.
4. `buildStoreBreakdown` combines receipts from the same store and sorts stores by total money spent, highest first.
5. The Spending by store card lists every store with its total money spent, highest first; stores past the top 8 appear after pressing "Show all N stores".
6. A group with no receipts shows "No receipts yet." on both cards.
