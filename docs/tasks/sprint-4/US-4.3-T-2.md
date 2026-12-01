---
id: US-4.3-T-2
story: US-4.3
sprint: 4
assignee: Kellar McLaughlin
estimate_hours: 2
---

# Add Delete Account UI to profile screen and display Deleted user in past shares

## Description
Serves User Story 4.3 (Delete my account): "As a user, I want to delete my account from inside the app, so that my data is gone when I stop using it." This task wires `deleteAccount` from `src/lib/account.ts` into the Account/Profile screen (`src/app/(app)/account.tsx`), presenting a destructive "Delete account" action protected by `ConfirmCardModal` (`src/components/confirm-card-modal.tsx`). It also updates receipt claimant display resolution in `src/app/(app)/(home)/receipts/[id].tsx` and `src/app/claim/[token].tsx` so that past shares belonging to deleted accounts or anonymized `"Deleted user"` claims display cleanly as `"Deleted user"` without a guest suffix, preserving correct visual split and payment attribution for roommates. Server-side deletion RPC and account data service (`US-4.3-T-1`) are out of scope.

## Specs
- Account screen (`src/app/(app)/account.tsx`):
  - Renders a destructive `"Delete account"` button below `"Sign out"` styled with `palette.error` (`accessibilityRole="button"`, `accessibilityLabel="Delete account"`), disabled while signing out or deleting.
  - Pressing `"Delete account"` opens `ConfirmCardModal` with:
    - `title="Delete Account"`
    - `message="Are you sure you want to delete your account? Groups you own will be deleted, and this action cannot be undone."`
    - `confirmLabel="Delete Account"`
    - `cancelLabel="Cancel"`
    - `destructive={true}`
  - Pressing `"Cancel"` or dismissing the modal while not busy closes it without calling `deleteAccount`.
  - Pressing `"Delete Account"` enters a busy loading state (`busy={true}` on `ConfirmCardModal`, guarded against double submission), invokes `deleteAccount()`, and on `{ success: false, message }` closes the modal, displays an error `Toast`, and keeps the user signed in.
  - On `{ success: true }`, closes the modal; `deleteAccount` signs the user out so `AuthProvider` redirects to sign-in.
- Claimant display resolution:
  - `src/lib/claims.ts` exports `DELETED_USER_LABEL = "Deleted user"` and `isDeletedUserClaimKey(key: string): boolean` (matching `guestClaimKey("Deleted user")`).
  - `badgeFor(key: string)` in `src/app/(app)/(home)/receipts/[id].tsx`:
    - When `key === userId`, returns `{ role: "you", name: "You" }`.
    - When `isDeletedUserClaimKey(key)` or `guestNames[key]?.trim().toLowerCase() === "deleted user"`, returns `{ role: "member", name: "Deleted user" }` (without `" (Guest)"` suffix) so `ClaimantBadge`, `FinalSplitCard`, and `PaymentsCard` render `"Deleted user"` with their formatted dollar share.
    - When `isGuestClaimKey(key)`, returns `{ role: "guest", name: `${guestNames[key] ?? "Guest"} (Guest)` }`.
    - When `!memberNames[key]` after group member names have loaded, returns `{ role: "member", name: "Deleted user" }`.
  - `src/app/claim/[token].tsx` renders `"Deleted user"` instead of `"Deleted user (Guest)"` when a claim's `guest_name` matches `"Deleted user"` (case-insensitive).
- UI tests in `tests/unit/account-screen.test.tsx`:
  - Covers rendering `"Delete account"` on the Account screen, opening and cancelling `ConfirmCardModal`, confirming deletion and calling `deleteAccount`, displaying an error toast on failure, and rendering `"Deleted user"` on receipt claimant badges, final splits, and payment rows without a guest suffix.

## Requirements
- `"Delete account"` must always require explicit confirmation via `ConfirmCardModal` before calling `deleteAccount`.
- Prevent duplicate delete calls while a deletion request is in flight (`busy` state + ref guard).
- Reuse existing `ConfirmCardModal`, `Toast`, `palette`, and `ClaimantBadge` components without adding new dependencies.
- Preserve all existing claimant badge tests (`"Alex $9.25 (Member)"`, `"Casey (Guest)"`).
- Must pass `npx expo lint`, `npx eslint .`, `npx tsc --noEmit`, and `npm test` with zero errors.

## Acceptance criteria
1. Account screen renders a destructive `"Delete account"` button in the profile view.
2. Tapping `"Delete account"` opens a confirmation modal detailing permanent data loss, with `"Cancel"` and `"Delete Account"` options.
3. Cancelling the confirmation modal dismisses it without calling `deleteAccount` or signing out.
4. Confirming account deletion calls `deleteAccount`, sets the modal busy state while in flight, and prevents duplicate requests.
5. If `deleteAccount` returns a failure, an error toast is displayed and the user remains signed in.
6. Receipt claimant badges, final split rows, and payment rows display `"Deleted user"` for anonymized `"Deleted user"` claims or missing deleted members while keeping roommates' splits accurate.
