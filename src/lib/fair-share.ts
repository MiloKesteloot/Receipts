/**
 * User Story 4.5 (Member Spending and Balances), Task 2: what share of the
 * group's expenses each member consumed versus what share they paid.
 *
 * Pure: takes the shared Stats data from `loadGroupStats`. Only finalized
 * receipts that split successfully count (`splitFinalizedReceipts`, the same
 * receipts the balances card uses), and both percentages are out of the same
 * total, so the two bars are directly comparable.
 */

import type { GroupStats } from "@/lib/group-stats";
import {
  buildMemberSpending,
  splitFinalizedReceipts,
} from "@/lib/member-balances";

/** One member's row of the fair-share graph. */
export type FairShare = {
  userId: string;
  name: string;
  /** Share of the group total this member consumed, 0-100. */
  consumedPercent: number;
  /** Share of the group total this member paid at the register, 0-100. */
  paidPercent: number;
};

/** Result of `buildFairShare`. */
export type FairShareSummary = {
  /** One entry per current member, sorted by name. */
  shares: FairShare[];
  /** Number of finalized receipts that counted. */
  receiptCount: number;
  /** Sum of the counted receipts' split totals (items plus tax and tip). */
  totalCents: number;
};

/**
 * Each current member's consumed and paid percentages of the group's
 * finalized-receipt total. Guests and former members get no entry, but their
 * shares and receipts still count toward the total.
 * @param stats Shared Stats data
 * @returns One entry per member, the number of counted receipts, and the total
 */
export function buildFairShare(
  stats: Pick<GroupStats, "receipts" | "items" | "claims" | "members">
): FairShareSummary {
  const splits = splitFinalizedReceipts(stats);

  const consumedByUser = new Map<string, number>();
  let totalCents = 0;
  for (const { split } of splits) {
    totalCents += split.totalCents;
    for (const person of split.people) {
      consumedByUser.set(
        person.userId,
        (consumedByUser.get(person.userId) ?? 0) + person.totalCents
      );
    }
  }

  // Paid uses each receipt's split total, so both bars share one denominator.
  const spending = buildMemberSpending({
    members: stats.members,
    receipts: splits.map(({ receipt, split }) => ({
      ...receipt,
      totalCents: split.totalCents,
    })),
  });

  const percentOf = (cents: number): number =>
    totalCents > 0 ? (cents * 100) / totalCents : 0;

  return {
    shares: spending.map((member) => ({
      userId: member.userId,
      name: member.name,
      consumedPercent: percentOf(consumedByUser.get(member.userId) ?? 0),
      paidPercent: percentOf(member.paidCents),
    })),
    receiptCount: splits.length,
    totalCents,
  };
}

/**
 * Formats a percentage for a bar label, rounded to a whole number.
 * @param percent Value from 0 to 100
 * @returns Label such as `"40%"`
 */
export function formatPercent(percent: number): string {
  return `${Math.round(percent)}%`;
}
