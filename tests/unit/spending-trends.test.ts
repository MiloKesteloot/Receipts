import assert from "node:assert/strict";
import { describe, it } from "node:test";

import type { StatsItem, StatsReceipt } from "@/lib/group-stats";
import {
  buildMostPurchased,
  formatTimesBought,
} from "@/lib/most-purchased";
import {
  buildSpendingByPeriod,
  periodStart,
  RECENT_PERIOD_COUNT,
} from "@/lib/spending-trends";

/** "Today" for every test: Wednesday, Nov 25 2026, local time. */
const NOW = new Date(2026, 10, 25, 12);

/**
 * Builds a posted receipt.
 * @param createdAt Local timestamp (no time zone, so tests don't depend on TZ)
 * @param totalCents Receipt total
 * @returns The receipt
 */
function receipt(createdAt: string, totalCents: number): StatsReceipt {
  return {
    id: createdAt,
    title: "Store",
    totalCents,
    taxCents: 0,
    tipCents: 0,
    status: "submitted",
    createdAt,
    createdBy: "u1",
  };
}

/**
 * Builds a receipt item.
 * @param id Item id
 * @param name Item name as typed on the receipt
 * @param amountCents Line price
 * @returns The item
 */
function item(id: string, name: string, amountCents: number): StatsItem {
  return { id, receiptId: "r1", name, amountCents };
}

/** Receipts spread over weeks, months, and two years. */
const RECEIPTS = [
  receipt("2026-11-24T10:00:00", 1000), // Tue, week of Mon Nov 23
  receipt("2026-11-29T22:00:00", 500), // Sun, still week of Nov 23
  receipt("2026-11-16T09:00:00", 300), // Mon, week of Nov 16
  receipt("2026-09-01T12:00:00", 700), // September (before the 12 weeks)
  receipt("2026-01-01T01:00:00", 400), // January 2026
  receipt("2025-12-31T23:00:00", 200), // December 2025
  receipt("not a date", 9999), // skipped
];

describe("User Story 4.1 Task 2: buildSpendingByPeriod", () => {
  it("US-4.1-T-2: adds receipts into Monday-start weeks and shows the last 12 weeks with empty weeks as $0", () => {
    const bars = buildSpendingByPeriod(RECEIPTS, "week", NOW);

    assert.equal(bars.length, RECENT_PERIOD_COUNT);
    assert.equal(bars[0].key, "2026-09-07");
    assert.deepEqual(bars[bars.length - 1], {
      key: "2026-11-23",
      label: "Nov 23",
      fullLabel: "Week of Nov 23, 2026",
      totalCents: 1500,
    });
    assert.equal(bars[bars.length - 2].key, "2026-11-16");
    assert.equal(bars[bars.length - 2].totalCents, 300);
    assert.equal(bars[bars.length - 3].totalCents, 0);
    // September 1 is before the 12-week range, so it's left out.
    assert.equal(
      bars.reduce((sum, b) => sum + b.totalCents, 0),
      1800
    );
  });

  it("US-4.1-T-2: adds receipts into months and shows the last 12 months, oldest first", () => {
    const bars = buildSpendingByPeriod(RECEIPTS, "month", NOW);

    assert.equal(bars.length, RECENT_PERIOD_COUNT);
    assert.deepEqual(
      bars.map((b) => [b.key, b.totalCents]),
      [
        ["2025-12-01", 200],
        ["2026-01-01", 400],
        ["2026-02-01", 0],
        ["2026-03-01", 0],
        ["2026-04-01", 0],
        ["2026-05-01", 0],
        ["2026-06-01", 0],
        ["2026-07-01", 0],
        ["2026-08-01", 0],
        ["2026-09-01", 700],
        ["2026-10-01", 0],
        ["2026-11-01", 1800],
      ]
    );
    assert.equal(bars[0].label, "Dec '25");
    assert.equal(bars[0].fullLabel, "December 2025");
  });

  it("US-4.1-T-2: adds receipts into years from the first receipt's year to this year", () => {
    assert.deepEqual(buildSpendingByPeriod(RECEIPTS, "year", NOW), [
      { key: "2025-01-01", label: "2025", fullLabel: "2025", totalCents: 200 },
      { key: "2026-01-01", label: "2026", fullLabel: "2026", totalCents: 2900 },
    ]);
    assert.deepEqual(
      buildSpendingByPeriod([receipt("2024-06-15T12:00:00", 100)], "year", NOW).map(
        (b) => [b.label, b.totalCents]
      ),
      [
        ["2024", 100],
        ["2025", 0],
        ["2026", 0],
      ]
    );
  });

  it("US-4.1-T-2: with no receipts, every period is $0", () => {
    const weeks = buildSpendingByPeriod([], "week", NOW);
    assert.equal(weeks.length, RECENT_PERIOD_COUNT);
    assert.ok(weeks.every((b) => b.totalCents === 0));
    assert.deepEqual(
      buildSpendingByPeriod([], "year", NOW).map((b) => b.label),
      ["2026"]
    );
  });

  it("US-4.1-T-2: weeks start on Monday, even across a month or year boundary", () => {
    // Thursday, Jan 1 2026 belongs to the week of Monday, Dec 29 2025.
    const start = periodStart(new Date(2026, 0, 1, 15), "week");
    assert.deepEqual(
      [start.getFullYear(), start.getMonth(), start.getDate()],
      [2025, 11, 29]
    );
    // A Monday starts its own week; a Sunday belongs to the Monday before.
    assert.equal(periodStart(new Date(2026, 10, 23, 0, 5), "week").getDate(), 23);
    assert.equal(periodStart(new Date(2026, 10, 29, 23, 59), "week").getDate(), 23);
  });
});

describe("User Story 4.1 Task 2: buildMostPurchased", () => {
  it("US-4.1-T-2: combines items with the same name, ignoring case and extra spaces, and sorts by total spent, highest first", () => {
    const ranked = buildMostPurchased([
      item("1", "Milk", 450),
      item("2", "Eggs", 600),
      item("3", "  milk ", 450),
      item("4", "Paper  Towels", 1299),
      item("5", "MILK", 500),
      item("6", "paper towels", 1299),
      item("7", "Bananas", 199),
    ]);

    assert.deepEqual(ranked, [
      { key: "paper towels", name: "Paper Towels", timesBought: 2, totalCents: 2598 },
      { key: "milk", name: "Milk", timesBought: 3, totalCents: 1400 },
      { key: "eggs", name: "Eggs", timesBought: 1, totalCents: 600 },
      { key: "bananas", name: "Bananas", timesBought: 1, totalCents: 199 },
    ]);
  });

  it("US-4.1-T-2: lists every item, breaks ties by name, and skips blank names", () => {
    const ranked = buildMostPurchased([
      item("1", "Zucchini", 300),
      item("2", "   ", 5000),
      item("3", "Apples", 300),
      item("4", "Bread", 100),
    ]);

    assert.deepEqual(
      ranked.map((r) => r.name),
      ["Apples", "Zucchini", "Bread"]
    );
    assert.deepEqual(buildMostPurchased([]), []);
  });

  it("US-4.1-T-2: formats how many times an item was bought", () => {
    assert.equal(formatTimesBought(1), "Bought once");
    assert.equal(formatTimesBought(3), "Bought 3 times");
  });
});
