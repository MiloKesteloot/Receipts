import assert from "node:assert/strict";
import { describe, it } from "node:test";

import type { StatsReceipt } from "@/lib/group-stats";
import {
  categoryLabel,
  RECEIPT_CATEGORIES,
  type ReceiptCategory,
  toReceiptCategory,
} from "@/lib/receipt-category";
import {
  buildCategoryBreakdown,
  buildStoreBreakdown,
  formatReceiptCount,
  wholePercents,
} from "@/lib/spending-breakdown";

/**
 * Builds a posted receipt.
 * @param title Store name
 * @param totalCents Receipt total
 * @param category Spending category, or undefined for an older receipt
 * @returns The receipt
 */
function receipt(
  title: string,
  totalCents: number,
  category?: ReceiptCategory
): StatsReceipt {
  return {
    id: `${title}-${totalCents}`,
    title,
    totalCents,
    taxCents: 0,
    tipCents: 0,
    status: "submitted",
    createdAt: "2026-11-02T12:00:00",
    createdBy: "u1",
    category,
  };
}

describe("User Story 4.1 Task 3: receipt categories", () => {
  it("US-4.1-T-3: lists the four categories in a fixed order and treats missing or unknown values as Miscellaneous", () => {
    assert.deepEqual(
      RECEIPT_CATEGORIES.map((c) => c.label),
      ["Groceries", "Dining", "Transportation", "Miscellaneous"]
    );
    assert.equal(toReceiptCategory("dining"), "dining");
    assert.equal(toReceiptCategory(undefined), "miscellaneous");
    assert.equal(toReceiptCategory(null), "miscellaneous");
    assert.equal(toReceiptCategory("Groceries"), "miscellaneous");
    assert.equal(toReceiptCategory("fuel"), "miscellaneous");
    assert.equal(categoryLabel("transportation"), "Transportation");
  });
});

describe("User Story 4.1 Task 3: buildCategoryBreakdown", () => {
  it("US-4.1-T-3: returns all four categories with totals and whole percents that add up to 100", () => {
    const breakdown = buildCategoryBreakdown([
      receipt("Safeway", 6000, "groceries"),
      receipt("Costco", 3000, "groceries"),
      receipt("Chipotle", 2500, "dining"),
      receipt("Shell", 1000, "transportation"),
    ]);

    assert.equal(breakdown.totalCents, 12500);
    assert.deepEqual(breakdown.slices, [
      { category: "groceries", label: "Groceries", totalCents: 9000, percent: 72 },
      { category: "dining", label: "Dining", totalCents: 2500, percent: 20 },
      { category: "transportation", label: "Transportation", totalCents: 1000, percent: 8 },
      { category: "miscellaneous", label: "Miscellaneous", totalCents: 0, percent: 0 },
    ]);
  });

  it("US-4.1-T-3: counts receipts without a category as Miscellaneous and rounds so percents still add up to 100", () => {
    const breakdown = buildCategoryBreakdown([
      receipt("Safeway", 100, "groceries"),
      receipt("Taqueria", 100, "dining"),
      receipt("Old receipt", 100),
    ]);

    const percents = breakdown.slices.map((s) => s.percent);
    assert.deepEqual(percents, [34, 33, 0, 33]);
    assert.equal(
      percents.reduce((sum, p) => sum + p, 0),
      100
    );
    assert.equal(breakdown.slices[3].totalCents, 100);
  });

  it("US-4.1-T-3: with no receipts, every category is $0 and 0%", () => {
    const breakdown = buildCategoryBreakdown([]);
    assert.equal(breakdown.totalCents, 0);
    assert.equal(breakdown.slices.length, 4);
    assert.ok(breakdown.slices.every((s) => s.totalCents === 0 && s.percent === 0));
  });

  it("US-4.1-T-3: wholePercents gives leftover points to the largest remainders", () => {
    assert.deepEqual(wholePercents([1, 1, 1]), [34, 33, 33]);
    assert.deepEqual(wholePercents([1, 2]), [33, 67]);
    assert.deepEqual(wholePercents([0, 0]), [0, 0]);
    assert.deepEqual(wholePercents([5]), [100]);
  });
});

describe("User Story 4.1 Task 3: buildStoreBreakdown", () => {
  it("US-4.1-T-3: combines receipts from the same store, ignoring case and extra spaces, and sorts by total spent, highest first", () => {
    const stores = buildStoreBreakdown([
      receipt("Safeway", 2500),
      receipt("Costco", 9000),
      receipt("  safeway ", 1500),
      receipt("Grocery  Outlet", 1200),
      receipt("SAFEWAY", 1000),
    ]);

    assert.deepEqual(stores, [
      { key: "costco", name: "Costco", receiptCount: 1, totalCents: 9000 },
      { key: "safeway", name: "Safeway", receiptCount: 3, totalCents: 5000 },
      { key: "grocery outlet", name: "Grocery Outlet", receiptCount: 1, totalCents: 1200 },
    ]);
  });

  it("US-4.1-T-3: breaks ties by store name, skips blank stores, and formats receipt counts", () => {
    assert.deepEqual(
      buildStoreBreakdown([
        receipt("Trader Joe's", 500),
        receipt("   ", 9999),
        receipt("Berkeley Bowl", 500),
      ]).map((s) => s.name),
      ["Berkeley Bowl", "Trader Joe's"]
    );
    assert.deepEqual(buildStoreBreakdown([]), []);
    assert.equal(formatReceiptCount(1), "1 receipt");
    assert.equal(formatReceiptCount(4), "4 receipts");
  });
});
