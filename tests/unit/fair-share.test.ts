import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { guestClaimKey, type ItemClaim } from "@/lib/claims";
import { buildFairShare, formatPercent } from "@/lib/fair-share";
import type {
  GroupStats,
  StatsItem,
  StatsMember,
  StatsReceipt,
} from "@/lib/group-stats";
import { UNNAMED_MEMBER } from "@/lib/member-balances";

/** Alice, Bob, Cara, and a member with no display name. */
const MEMBERS: StatsMember[] = [
  { userId: "u1", displayName: "Alice" },
  { userId: "u2", displayName: "Bob" },
  { userId: "u3", displayName: "Cara" },
  { userId: "u4", displayName: null },
];

/**
 * Builds a posted receipt.
 * @param id Receipt id
 * @param createdBy Uploader
 * @param totalCents Receipt total as stored
 * @param status Receipt status
 * @param taxCents Tax in cents
 * @returns The receipt
 */
function receipt(
  id: string,
  createdBy: string,
  totalCents: number,
  status: "submitted" | "finalized" = "finalized",
  taxCents = 0
): StatsReceipt {
  return {
    id,
    title: "Store",
    totalCents,
    taxCents,
    tipCents: 0,
    status,
    createdAt: "2026-11-02T12:00:00",
    createdBy,
  };
}

/**
 * Builds a receipt item.
 * @param id Item id
 * @param receiptId Receipt the item is on
 * @param amountCents Price
 * @returns The item
 */
function item(id: string, receiptId: string, amountCents: number): StatsItem {
  return { id, receiptId, name: id, amountCents };
}

/**
 * Builds a member claim.
 * @param itemId Claimed item
 * @param userId Claimant
 * @returns The claim
 */
function claim(itemId: string, userId: string): ItemClaim {
  return { itemId, userId };
}

/**
 * Builds shared Stats data with defaults for anything left out.
 * @param parts Parts of the stats to set
 * @returns The stats
 */
function statsOf(parts: Partial<GroupStats>): GroupStats {
  return {
    receipts: [],
    items: [],
    members: MEMBERS,
    claims: [],
    payments: [],
    ...parts,
  };
}

/**
 * A group where:
 * - Alice uploaded finalized `ra`: Bob $10 and Alice $20 of items, $3 tax
 *   (split total $33; the stored total is wrong on purpose).
 * - Bob uploaded finalized `rb` ($7): Cara claimed it all.
 * - Cara uploaded submitted `rc` ($50): Alice claimed it, but it isn't final.
 * Group total: $40.
 */
const GROUP = statsOf({
  receipts: [
    receipt("ra", "u1", 9999, "finalized", 300),
    receipt("rb", "u2", 700),
    receipt("rc", "u3", 5000, "submitted"),
  ],
  items: [
    item("a1", "ra", 1000),
    item("a2", "ra", 2000),
    item("b1", "rb", 700),
    item("c1", "rc", 5000),
  ],
  claims: [claim("a1", "u2"), claim("a2", "u1"), claim("b1", "u3"), claim("c1", "u1")],
});

describe("User Story 4.5 Task 2: buildFairShare", () => {
  it("US-4.5-T-2: gives each member consumed and paid percents of the same finalized total, including tax and tip", () => {
    const summary = buildFairShare(GROUP);

    assert.equal(summary.receiptCount, 2);
    assert.equal(summary.totalCents, 4000);
    assert.deepEqual(summary.shares, [
      // Alice: $22 of items and tax consumed; paid the $33 split total of `ra`.
      { userId: "u1", name: "Alice", consumedPercent: 55, paidPercent: 82.5 },
      { userId: "u2", name: "Bob", consumedPercent: 27.5, paidPercent: 17.5 },
      // Cara's submitted receipt doesn't count toward what she paid.
      { userId: "u3", name: "Cara", consumedPercent: 17.5, paidPercent: 0 },
      { userId: "u4", name: UNNAMED_MEMBER, consumedPercent: 0, paidPercent: 0 },
    ]);
  });

  it("US-4.5-T-2: both bars add up to 100 when only members are involved", () => {
    const { shares } = buildFairShare(GROUP);
    const sum = (values: number[]) => values.reduce((a, b) => a + b, 0);

    assert.equal(sum(shares.map((s) => s.consumedPercent)), 100);
    assert.equal(sum(shares.map((s) => s.paidPercent)), 100);
  });

  it("US-4.5-T-2: gives every member 0 for both when there are no finalized receipts", () => {
    const summary = buildFairShare(
      statsOf({
        receipts: [receipt("rc", "u3", 5000, "submitted")],
        items: [item("c1", "rc", 5000)],
        claims: [claim("c1", "u1")],
      })
    );

    assert.equal(summary.receiptCount, 0);
    assert.equal(summary.totalCents, 0);
    assert.equal(summary.shares.length, 4);
    assert.ok(
      summary.shares.every((s) => s.consumedPercent === 0 && s.paidPercent === 0)
    );
  });

  it("US-4.5-T-2: gives guests and former members no entry but counts them toward the group total", () => {
    const guest = guestClaimKey("Casey");
    const summary = buildFairShare(
      statsOf({
        receipts: [receipt("r1", "u1", 1000), receipt("r2", "gone", 1000)],
        items: [item("i1", "r1", 600), item("i2", "r1", 400), item("i3", "r2", 1000)],
        claims: [
          { itemId: "i1", userId: guest, guestName: "Casey" },
          claim("i2", "u2"),
          claim("i3", "u1"),
        ],
      })
    );

    assert.equal(summary.totalCents, 2000);
    assert.deepEqual(
      summary.shares.map((s) => s.userId),
      ["u1", "u2", "u3", "u4"]
    );
    const alice = summary.shares.find((s) => s.userId === "u1");
    const bob = summary.shares.find((s) => s.userId === "u2");
    assert.deepEqual(
      [alice?.consumedPercent, alice?.paidPercent],
      [50, 50]
    );
    assert.deepEqual([bob?.consumedPercent, bob?.paidPercent], [20, 0]);
  });

  it("US-4.5-T-2: formats percents as whole numbers for the bar labels", () => {
    assert.equal(formatPercent(82.5), "83%");
    assert.equal(formatPercent(33.333), "33%");
    assert.equal(formatPercent(0), "0%");
  });
});
