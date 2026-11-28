import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { guestClaimKey, type ItemClaim } from "@/lib/claims";
import type {
  GroupStats,
  StatsItem,
  StatsMember,
  StatsPayment,
  StatsReceipt,
} from "@/lib/group-stats";
import {
  buildMemberBalances,
  buildMemberSpending,
  FORMER_MEMBER,
  UNNAMED_MEMBER,
} from "@/lib/member-balances";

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
 * @param totalCents Receipt total
 * @param status Receipt status
 * @param extra Tax and tip
 * @param extra.taxCents Tax in cents
 * @param extra.tipCents Tip in cents
 * @returns The receipt
 */
function receipt(
  id: string,
  createdBy: string,
  totalCents: number,
  status: "submitted" | "finalized" = "finalized",
  extra: { taxCents?: number; tipCents?: number } = {}
): StatsReceipt {
  return {
    id,
    title: "Store",
    totalCents,
    taxCents: extra.taxCents ?? 0,
    tipCents: extra.tipCents ?? 0,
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
 * Builds a stored payment.
 * @param receiptId Receipt the payment is on
 * @param payerKey Who paid
 * @param state Payment state
 * @returns The payment
 */
function payment(
  receiptId: string,
  payerKey: string,
  state: StatsPayment["state"]
): StatsPayment {
  return { receiptId, payerKey, state, markedPaidAt: null, respondedAt: null };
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
 * - Alice uploaded finalized `ra` ($30): Bob claimed $10 (marked paid, not yet
 *   confirmed), Cara claimed $20 (confirmed).
 * - Bob uploaded finalized `rb` ($4): Alice claimed it all.
 * - Cara uploaded submitted `rc` ($50): Alice claimed it, but it isn't final.
 */
const GROUP = statsOf({
  receipts: [
    receipt("ra", "u1", 3000),
    receipt("rb", "u2", 400),
    receipt("rc", "u3", 5000, "submitted"),
  ],
  items: [
    item("a1", "ra", 1000),
    item("a2", "ra", 2000),
    item("b1", "rb", 400),
    item("c1", "rc", 5000),
  ],
  claims: [claim("a1", "u2"), claim("a2", "u3"), claim("b1", "u1"), claim("c1", "u1")],
  payments: [payment("ra", "u2", "paid"), payment("ra", "u3", "confirmed")],
});

describe("User Story 4.5 Task 1: buildMemberSpending", () => {
  it("US-4.5-T-1: returns one entry per member with the total of the posted receipts they uploaded", () => {
    assert.deepEqual(buildMemberSpending(GROUP), [
      { userId: "u1", name: "Alice", paidCents: 3000 },
      { userId: "u2", name: "Bob", paidCents: 400 },
      { userId: "u3", name: "Cara", paidCents: 5000 },
      { userId: "u4", name: UNNAMED_MEMBER, paidCents: 0 },
    ]);
  });

  it("US-4.5-T-1: gives every member a zero total when the group has no receipts", () => {
    assert.deepEqual(
      buildMemberSpending(statsOf({})).map((m) => m.paidCents),
      [0, 0, 0, 0]
    );
  });
});

describe("User Story 4.5 Task 1: buildMemberBalances", () => {
  it("US-4.5-T-1: counts outstanding shares on finalized receipts, leaves out confirmed ones, and nets each pair", () => {
    const balances = buildMemberBalances(GROUP);

    assert.deepEqual(
      balances.map((b) => b.userId),
      ["u1", "u2", "u3", "u4"]
    );
    // Bob owes Alice $10 and Alice owes Bob $4, so Bob owes Alice $6.
    assert.deepEqual(balances[1], {
      userId: "u2",
      name: "Bob",
      paidCents: 400,
      owesCents: 600,
      owesTo: [{ userId: "u1", name: "Alice", cents: 600 }],
    });
    // Alice's $4 is netted away, and her claim on the submitted receipt
    // doesn't count yet.
    assert.equal(balances[0].owesCents, 0);
    assert.deepEqual(balances[0].owesTo, []);
    // Cara's share was confirmed.
    assert.equal(balances[2].owesCents, 0);
    assert.equal(balances[3].owesCents, 0);
  });

  it("US-4.5-T-1: includes each person's share of tax and tip from computeFinalSplit", () => {
    const balances = buildMemberBalances(
      statsOf({
        receipts: [receipt("r1", "u1", 4400, "finalized", { taxCents: 400 })],
        items: [item("i1", "r1", 1000), item("i2", "r1", 3000)],
        claims: [claim("i1", "u1"), claim("i2", "u2")],
      })
    );

    const bob = balances.find((b) => b.userId === "u2");
    assert.deepEqual(bob?.owesTo, [{ userId: "u1", name: "Alice", cents: 3300 }]);
  });

  it("US-4.5-T-1: lists everyone a member owes, largest first", () => {
    const balances = buildMemberBalances(
      statsOf({
        receipts: [receipt("r1", "u1", 500), receipt("r2", "u3", 900)],
        items: [item("i1", "r1", 500), item("i2", "r2", 900)],
        claims: [claim("i1", "u2"), claim("i2", "u2")],
      })
    );

    const bob = balances.find((b) => b.userId === "u2");
    assert.equal(bob?.owesCents, 1400);
    assert.deepEqual(bob?.owesTo, [
      { userId: "u3", name: "Cara", cents: 900 },
      { userId: "u1", name: "Alice", cents: 500 },
    ]);
  });

  it("US-4.5-T-1: gives guests no row and names people who left the group Former member", () => {
    const guest = guestClaimKey("Casey");
    const balances = buildMemberBalances(
      statsOf({
        receipts: [receipt("r1", "u1", 700), receipt("r2", "gone", 250)],
        items: [item("i1", "r1", 700), item("i2", "r2", 250)],
        claims: [
          { itemId: "i1", userId: guest, guestName: "Casey" },
          claim("i2", "u2"),
        ],
      })
    );

    assert.deepEqual(
      balances.map((b) => b.userId),
      ["u1", "u2", "u3", "u4"]
    );
    assert.ok(balances.every((b) => b.owesTo.every((d) => d.userId !== guest)));
    const bob = balances.find((b) => b.userId === "u2");
    assert.deepEqual(bob?.owesTo, [
      { userId: "gone", name: FORMER_MEMBER, cents: 250 },
    ]);
  });

  it("US-4.5-T-1: skips finalized receipts that can't be split", () => {
    const balances = buildMemberBalances(
      statsOf({
        receipts: [receipt("r1", "u1", 500)],
        items: [item("i1", "r1", 500)],
        claims: [],
      })
    );

    assert.ok(balances.every((b) => b.owesCents === 0));
  });
});
