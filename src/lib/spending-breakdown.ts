import type { StatsReceipt } from "@/lib/group-stats";
import {
  DEFAULT_RECEIPT_CATEGORY,
  RECEIPT_CATEGORIES,
  type ReceiptCategory,
} from "@/lib/receipt-category";

/**
 * Money spent in one category, with its whole-number share of the total.
 */
export type CategorySlice = {
  category: ReceiptCategory;
  label: string;
  totalCents: number;
  /** 0-100; the four slices always add up to 100 when anything was spent. */
  percent: number;
};

/**
 * Spending split across every category, for the Stats pie chart (US 4.1).
 */
export type CategoryBreakdown = {
  totalCents: number;
  /** All four categories, in `RECEIPT_CATEGORIES` order, even when $0. */
  slices: CategorySlice[];
};

/**
 * Money spent at one store (US 4.1).
 */
export type StoreSpending = {
  /** Lowercased, single-spaced store name; unique per entry. */
  key: string;
  /** The first spelling seen on a receipt. */
  name: string;
  receiptCount: number;
  totalCents: number;
};

/**
 * Turns amounts into whole percents that add up to exactly 100, giving the
 * leftover points to the largest remainders (ties go to the earlier entry).
 * @param amounts Non-negative amounts
 * @returns One percent per amount; all 0 when the total is 0
 */
export function wholePercents(amounts: readonly number[]): number[] {
  const total = amounts.reduce((sum, a) => sum + a, 0);
  if (total <= 0) return amounts.map(() => 0);
  const exact = amounts.map((a) => (a / total) * 100);
  const percents = exact.map(Math.floor);
  let leftover = 100 - percents.reduce((sum, p) => sum + p, 0);
  const byRemainder = exact
    .map((value, index) => ({ index, remainder: value - Math.floor(value) }))
    .sort((a, b) => b.remainder - a.remainder || a.index - b.index);
  for (const { index } of byRemainder) {
    if (leftover <= 0) break;
    percents[index] += 1;
    leftover -= 1;
  }
  return percents;
}

/**
 * Adds up receipt totals per category. Every category is included, in the
 * fixed picker order, so colors and legend rows never move.
 * @param receipts Posted receipts
 * @returns The total and one slice per category
 */
export function buildCategoryBreakdown(
  receipts: readonly StatsReceipt[]
): CategoryBreakdown {
  const totals = new Map<ReceiptCategory, number>();
  for (const receipt of receipts) {
    const category = receipt.category ?? DEFAULT_RECEIPT_CATEGORY;
    totals.set(category, (totals.get(category) ?? 0) + receipt.totalCents);
  }
  const amounts = RECEIPT_CATEGORIES.map((c) => totals.get(c.value) ?? 0);
  const percents = wholePercents(amounts);
  return {
    totalCents: amounts.reduce((sum, a) => sum + a, 0),
    slices: RECEIPT_CATEGORIES.map((c, i) => ({
      category: c.value,
      label: c.label,
      totalCents: amounts[i],
      percent: percents[i],
    })),
  };
}

/**
 * Adds up receipt totals per store, combining names that differ only in
 * case or spacing ("Safeway" and " safeway"), sorted by total spent, highest
 * first; ties are sorted by name. Receipts with a blank store are skipped.
 * @param receipts Posted receipts
 * @returns One entry per store
 */
export function buildStoreBreakdown(
  receipts: readonly StatsReceipt[]
): StoreSpending[] {
  const byKey = new Map<string, StoreSpending>();
  for (const receipt of receipts) {
    const name = receipt.title.trim().replace(/\s+/g, " ");
    if (!name) continue;
    const key = name.toLowerCase();
    const existing = byKey.get(key);
    if (existing) {
      existing.receiptCount += 1;
      existing.totalCents += receipt.totalCents;
    } else {
      byKey.set(key, { key, name, receiptCount: 1, totalCents: receipt.totalCents });
    }
  }
  return [...byKey.values()].sort(
    (a, b) => b.totalCents - a.totalCents || a.key.localeCompare(b.key)
  );
}

/**
 * Formats how many receipts came from a store.
 * @param count Receipt count
 * @returns `"1 receipt"` or `"N receipts"`
 */
export function formatReceiptCount(count: number): string {
  return count === 1 ? "1 receipt" : `${count} receipts`;
}
