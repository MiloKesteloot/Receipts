---
id: US-4.5-T-1
story: US-4.5
sprint: 4
assignee: Alex Kirkman
estimate_hours: 2
---

# Add a member balances card to the Stats page

## Description
Serves User Story 4.5 (Member Spending and Balances): "As a member, I want to see each group member's spending and financial contributions, so that I can ensure expenses are shared fairly." The Stats tab (`src/app/(app)/stats.tsx`, `US-4.1-T-1`) has a group selector, a card layout, and one shared fetch of the chosen group's receipt data (`loadGroupStats` in `src/lib/group-stats.ts`). This task extends that fetch with the group's members, item claims, and payments, and adds a "Member balances" card with one row per member: what they paid, what they still owe, and who they owe. The per-member math lives in `src/lib/member-balances.ts` and reuses the existing split and settlement logic (`computeFinalSplit`, `computeSettlement`). The fair-share card (`US-4.5-T-2`) is out of scope, but it will reuse `buildMemberSpending` from this task.

## Specs
- `loadGroupStats(groupId, { client })` also returns the group's members (`group_members.user_id` with `profiles.display_name`), the `item_claims` on its receipts' items (`item_id, user_id, guest_name`), and the `receipt_payments` on its finalized receipts (`receipt_id, payer_key, state`). Each receipt also carries its uploader (`created_by`). If any of these reads fail, it returns `{ status: "error", message }`.
- `buildMemberSpending(stats)` returns one entry per current group member, sorted by name, with `paidCents`: the sum of `total_cents` of the submitted and finalized receipts that member uploaded. A member with no profile name is shown as `"Member"`.
- `buildMemberBalances(stats)` returns one entry per current group member with `paidCents`, `owesCents`, and `owesTo` (one `{ userId, name, cents }` per person they owe, largest first).
  - Only finalized receipts count toward what someone owes. Each one is split with `computeFinalSplit` (items plus tax and tip) and run through `computeSettlement` with its payments and its uploader. Every share that is still outstanding (`unpaid`, `paid`, or `not_received`) is owed to the uploader; `confirmed` shares are left out.
  - Debts are netted per pair: if Alice owes Bob $10 and Bob owes Alice $4, Alice owes Bob $6 and Bob owes Alice nothing.
  - Guests get no row. A person owed money who is no longer in the group is shown as `"Former member"`.
- The `"Member balances"` card shows one row per member with their name, `"Paid"` amount, and `"Owes"` amount, followed by each person they owe and how much. A member who owes nothing shows `"All settled up"`.
  - With no posted receipts, the card shows `"No receipts yet."` instead of the rows.
  - While the group's data loads, or if it fails, the card area shows the Stats page's existing spinner or error with a `"Try again"` button.
- The card updates when another group is selected and when the Stats tab comes back into focus.

## Requirements
- Load the new data in the shared `loadGroupStats` fetch, with the same injectable client, so it can be unit tested without Supabase. Do not add a second fetch for this card.
- Keep the per-member math in `src/lib/member-balances.ts` as pure functions, and reuse `computeFinalSplit`, `computeSettlement`, and `isOutstanding` instead of new split math.
- Keep the card presentational, in its own file outside `src/app/`, built on the existing `StatsCard`.
- Use the app palette (`src/lib/palette.ts`) and `formatCents` for amounts.
- No backend or database changes; the existing row-level security already lets members read these tables.
- Must pass `npx expo lint`, `npx tsc --noEmit`, and `npm test` (both `test:unit` and `test:ui`) with zero errors.

## Acceptance criteria
1. `loadGroupStats` returns the chosen group's members, item claims, and finalized receipts' payments alongside its receipts and items, and returns an error message when any of those reads fail.
2. `buildMemberSpending` returns one entry per group member with the total of the posted receipts they uploaded.
3. `buildMemberBalances` counts only outstanding shares on finalized receipts (leaving out confirmed ones), nets debts between each pair of members, gives guests no row, and names people who left the group "Former member".
4. The Stats page shows a "Member balances" card with one row per member of the selected group, each with what they paid, what they owe, and who they owe; a group with no receipts shows "No receipts yet."
