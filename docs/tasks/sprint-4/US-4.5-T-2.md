---
id: US-4.5-T-2
story: US-4.5
sprint: 4
assignee: Alex Kirkman
estimate_hours: 2
---

# Add a fair-share card to the Stats page

## Description
Serves User Story 4.5 (Member Spending and Balances): "As a member, I want to see each group member's spending and financial contributions, so that I can ensure expenses are shared fairly." The Stats tab (`src/app/(app)/stats.tsx`) loads one shared fetch of the chosen group's data (`loadGroupStats` in `src/lib/group-stats.ts`), and `US-4.5-T-1` added a "Member balances" card with `buildMemberSpending` and `buildMemberBalances` in `src/lib/member-balances.ts`. This task adds a "Fair share" card with a bar graph that compares, for each member, the percentage of the group's expenses they consumed with the percentage they paid. The y-axis is labeled "group members" and the x-axis is labeled "percent 0-100". The card grows with the size of the group. The math lives in `src/lib/fair-share.ts` and reuses the existing data and split logic, with no new fetch.

## Specs
- Only finalized receipts that `computeFinalSplit` splits successfully count. These are the same receipts `buildMemberBalances` uses for what's owed. Submitted receipts are left out because their items may not all be claimed yet. Both bars use this one set of receipts.
- The group total is the sum of each counted receipt's split total (items plus tax and tip).
- `buildFairShare(stats)` returns one entry per current group member, sorted by name, with:
  - `consumedPercent`: the member's split shares (items plus their share of tax and tip) on the counted receipts, as a percentage of the group total.
  - `paidPercent`: the split totals of the counted receipts the member uploaded, as a percentage of the group total. This comes from `buildMemberSpending`.
  - Both are 0 when the group total is 0.
- Guests and people who have left the group get no entry, but their shares and uploaded receipts still count toward the group total, so the members' percentages can add up to less than 100.
- The `"Fair share"` card shows a horizontal bar graph drawn with `react-native-svg`. The y-axis is titled `"group members"` and lists each member's name. The x-axis is titled `"percent 0-100"` with ticks at 0, 25, 50, 75, and 100. Each member has two bars, one labeled `"consumed"` and one labeled `"paid"`, each with its whole-number percentage. The graph's height grows with the number of members.
  - With no posted receipts, the card shows `"No receipts yet."` instead of the graph. With posted receipts but none finalized, it shows `"No finalized receipts yet."`.
  - While the group's data loads, or if it fails, the card area shows the Stats page's existing spinner or error with a `"Try again"` button.
- The card updates when another group is selected and when the Stats tab comes back into focus.

## Requirements
- Reuse the shared `loadGroupStats` fetch and `buildMemberSpending`. Do not add a second fetch for this card.
- Keep the fair-share math in `src/lib/fair-share.ts` as pure functions. Share the per-receipt split with `buildMemberBalances` instead of writing new split math.
- Keep the card presentational, in its own file outside `src/app/`, built on the existing `StatsCard`. Draw the graph with `react-native-svg`, with no new chart library.
- Use the app palette (`src/lib/palette.ts`).
- No backend or database changes.
- Must pass `npx expo lint`, `npx tsc --noEmit`, and `npm test` (both `test:unit` and `test:ui`) with zero errors.

## Acceptance criteria
1. `buildFairShare` returns one entry per group member with the percentage of the group's finalized-receipt total they consumed (including tax and tip) and the percentage they paid, both out of the same total, and gives 0 for both when there are no finalized receipts.
2. Guests and former members get no entry, but their shares and receipts still count toward the group total.
3. The Stats page shows a "Fair share" card with a bar graph whose y-axis is labeled "group members" and x-axis "percent 0-100", with a "consumed" bar and a "paid" bar for each member of the selected group, and the graph grows taller as the group gets bigger.
4. A group with no receipts shows "No receipts yet." on the card, and a group with only submitted receipts shows "No finalized receipts yet."
