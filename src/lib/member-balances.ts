/**
 * User Story 4.5 (Member Spending and Balances), Task 1: what each group
 * member paid, what they still owe, and who they owe.
 *
 * Pure: takes the shared Stats data from `loadGroupStats` and reuses the
 * receipt split (`computeFinalSplit`, US 3.3) and payment statuses
 * (`computeSettlement`, US 3.4), so the numbers match the receipt screen.
 */

import { type ClaimableItem, isGuestClaimKey } from "@/lib/claims";
import { computeFinalSplit, type FinalSplit } from "@/lib/finalize-split";
import type { GroupStats, StatsReceipt } from "@/lib/group-stats";
import { computeSettlement, isOutstanding } from "@/lib/settlement";

/** Name shown for a member who hasn't set a display name. */
export const UNNAMED_MEMBER = "Member";

/** Name shown for someone who is owed money but has left the group. */
export const FORMER_MEMBER = "Former member";

/** What one member paid at the register. */
export type MemberSpending = {
  userId: string;
  name: string;
  /** Total of the posted receipts this member uploaded. */
  paidCents: number;
};

/** Money one member owes one other person. */
export type MemberDebt = {
  userId: string;
  name: string;
  cents: number;
};

/** One row of the member balances card. */
export type MemberBalance = MemberSpending & {
  /** Sum of `owesTo`. */
  owesCents: number;
  /** One entry per person this member owes, largest first. */
  owesTo: MemberDebt[];
};

/**
 * Each current member's total paid: the sum of the posted receipts they
 * uploaded. Every member gets an entry, even with nothing paid.
 * @param stats Shared Stats data
 * @returns One entry per member, sorted by name
 */
export function buildMemberSpending(
  stats: Pick<GroupStats, "receipts" | "members">
): MemberSpending[] {
  const paidByUser = new Map<string, number>();
  for (const receipt of stats.receipts) {
    paidByUser.set(
      receipt.createdBy,
      (paidByUser.get(receipt.createdBy) ?? 0) + receipt.totalCents
    );
  }

  return stats.members
    .map((member) => ({
      userId: member.userId,
      name: member.displayName ?? UNNAMED_MEMBER,
      paidCents: paidByUser.get(member.userId) ?? 0,
    }))
    .sort((a, b) => a.name.localeCompare(b.name) || a.userId.localeCompare(b.userId));
}

/**
 * Adds an amount to `debts[from][to]`.
 * @param debts Debts keyed by debtor, then creditor
 * @param from Who owes
 * @param to Who is owed
 * @param cents How much
 */
function addDebt(
  debts: Map<string, Map<string, number>>,
  from: string,
  to: string,
  cents: number
): void {
  const owed = debts.get(from) ?? new Map<string, number>();
  owed.set(to, (owed.get(to) ?? 0) + cents);
  debts.set(from, owed);
}

/** A finalized receipt and its split (items plus tax and tip). */
export type SplitReceipt = {
  receipt: StatsReceipt;
  split: FinalSplit;
};

/**
 * Splits each of the group's finalized receipts with `computeFinalSplit`.
 * Receipts that can't be split (unclaimed items, invalid or too-large
 * amounts) are left out. Shared by the balances and fair-share cards.
 * @param stats Shared Stats data
 * @returns One entry per finalized receipt that split successfully
 */
export function splitFinalizedReceipts(
  stats: Pick<GroupStats, "receipts" | "items" | "claims">
): SplitReceipt[] {
  const results: SplitReceipt[] = [];

  for (const receipt of stats.receipts) {
    if (receipt.status !== "finalized") continue;

    const items: ClaimableItem[] = stats.items
      .filter((item) => item.receiptId === receipt.id)
      .map((item) => ({ id: item.id, priceCents: item.amountCents }));
    const itemIds = new Set(items.map((item) => item.id));
    const claims = stats.claims.filter((claim) => itemIds.has(claim.itemId));

    let result;
    try {
      result = computeFinalSplit({
        items,
        claims,
        taxCents: receipt.taxCents,
        tipCents: receipt.tipCents,
      });
    } catch {
      // Amounts too large to split exactly; leave this receipt out.
      continue;
    }
    if (result.status !== "ok") continue;

    results.push({ receipt, split: result.split });
  }

  return results;
}

/**
 * Gross outstanding debts between people across the group's finalized
 * receipts. Each person's unconfirmed share is owed to the receipt's uploader.
 * @param stats Shared Stats data
 * @returns Debts keyed by debtor, then creditor
 */
function outstandingDebts(
  stats: Pick<GroupStats, "receipts" | "items" | "claims" | "payments">
): Map<string, Map<string, number>> {
  const debts = new Map<string, Map<string, number>>();

  for (const { receipt, split } of splitFinalizedReceipts(stats)) {
    const payments = stats.payments.filter((p) => p.receiptId === receipt.id);
    const settlement = computeSettlement(split, payments, receipt.createdBy);
    for (const person of settlement.people) {
      if (!isOutstanding(person.status) || person.owesCents === 0) continue;
      if (isGuestClaimKey(person.userId)) continue;
      addDebt(debts, person.userId, receipt.createdBy, person.owesCents);
    }
  }

  return debts;
}

/**
 * Each current member's total paid, what they still owe on finalized
 * receipts, and who they owe. Debts between two people are netted, so only
 * one of them owes the other. Guests get no row.
 * @param stats Shared Stats data
 * @returns One entry per member, sorted by name
 */
export function buildMemberBalances(stats: GroupStats): MemberBalance[] {
  const debts = outstandingDebts(stats);
  const nameById = new Map(
    stats.members.map((m) => [m.userId, m.displayName ?? UNNAMED_MEMBER])
  );

  return buildMemberSpending(stats).map((member) => {
    const owesTo: MemberDebt[] = [];
    for (const [creditor, cents] of debts.get(member.userId) ?? []) {
      const net = cents - (debts.get(creditor)?.get(member.userId) ?? 0);
      if (net > 0) {
        owesTo.push({
          userId: creditor,
          name: nameById.get(creditor) ?? FORMER_MEMBER,
          cents: net,
        });
      }
    }
    owesTo.sort((a, b) => b.cents - a.cents || a.name.localeCompare(b.name));

    return {
      ...member,
      owesCents: owesTo.reduce((sum, debt) => sum + debt.cents, 0),
      owesTo,
    };
  });
}
