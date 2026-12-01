---
id: US-4.1-T-2
story: US-4.1
sprint: 4
assignee: Daniel Klos
estimate_hours: 4
---

# Add the spending-trends and most-purchased cards to the Stats tab

## Description
Serves User Story 4.1 (Group Spending Analytics): "As a member, I want to see where my group's money goes, so that I can track spending and identify purchasing trends." `US-4.1-T-1` added the Stats tab, its group selector and card layout, and the shared `loadGroupStats` fetch. This task adds two cards that read from that same fetch: a "Spending trends" bar graph of money spent per week, month, or year, and a "Most purchased" list of every item the group has bought, ranked by total money spent. A receipt's date is its `created_at`, as in `US-4.1-T-1`. The category and store cards (`US-4.1-T-3`) are out of scope.

## Specs
- `buildSpendingByPeriod(receipts, period, now)` in `src/lib/spending-trends.ts` adds up receipt totals per local calendar period, where `period` is `"week"` (weeks start on Monday), `"month"`, or `"year"`. It returns one bar per period, oldest first, with periods that have no receipts included as `$0`.
  - Week and month show the last 12 periods, ending with the period that contains `now`. Year shows every year from the first receipt's year to the current year.
  - Each bar has a short axis label (`"Nov 23"` for a week, `"Nov '26"` for a month, `"2026"` for a year) and a full label for the readout (`"Week of Nov 23, 2026"`, `"November 2026"`, `"2026"`).
- `buildMostPurchased(items)` in `src/lib/most-purchased.ts` groups items by name, ignoring case and extra spaces, and returns each item's name (the first spelling seen), how many times it was bought, and its total spent, sorted by total spent (highest first, ties by name). Items with a blank name are skipped.
- The `"Spending trends"` card shows a `Week` / `Month` / `Year` switch (Month is selected at first) and a bar graph drawn with `react-native-svg`. The y-axis is labeled `"money spent"` and the x-axis is labeled `"week"`, `"month"`, or `"year"` to match the switch. Tapping a bar shows its full label and amount above the graph; at first, the latest period is shown.
  - With no posted receipts, the card shows `"No receipts yet."` instead of the switch and graph. When the selected range has no spending, it shows `"No spending in this range."` instead of the graph.
- The `"Most purchased"` card lists every item from `buildMostPurchased` with its rank, name, `"Bought N times"` (`"Bought once"` for one), total spent, and a thin bar sized relative to the top item. It shows the top 10 at first, and a `"Show all N items"` button reveals the rest (`"Show fewer"` hides them again).
  - With no items, the card shows `"No items yet."`.
- Both cards appear on the Stats tab right after the "Spending over time" card and follow the selected group, loading, and error states from `US-4.1-T-1`.

## Requirements
- Read from the existing `loadGroupStats` result; do not add new Supabase queries.
- Keep the period and ranking math in `src/lib/`, as pure functions that can be unit tested without React or Supabase. Pass `now` in so the tests do not depend on today's date.
- Keep the chart and card components presentational and outside `src/app/`, and reuse `StatsCard` and the axis helpers in `src/lib/chart-scale.ts`.
- Do not add a charting dependency.
- Must pass `npx eslint .`, `npx tsc --noEmit`, and `npm test` (both `test:unit` and `test:ui`) with zero errors.

## Acceptance criteria
1. `buildSpendingByPeriod` adds receipt totals into the correct week, month, and year, includes empty periods as `$0`, and returns the bars oldest first.
2. The Spending trends card shows a bar graph with the y-axis labeled "money spent" and an x-axis labeled "week", "month", or "year"; pressing `Week`, `Month`, or `Year` switches the bars and the x-axis label.
3. `buildMostPurchased` combines items with the same name, ignoring case and extra spaces, and sorts them by total money spent, highest first.
4. The Most purchased card lists every item in the group's purchase history, highest total first, with how many times each was bought; items past the top 10 appear after pressing "Show all N items".
5. A group with no receipts shows "No receipts yet." on the Spending trends card and "No items yet." on the Most purchased card.
