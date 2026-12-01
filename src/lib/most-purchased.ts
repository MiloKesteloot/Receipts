import type { StatsItem } from "@/lib/group-stats";

/**
 * One item in the group's purchase history, with every purchase of it
 * added together (US 4.1).
 */
export type PurchasedItem = {
  /** Lowercased, single-spaced name; unique per entry. */
  key: string;
  /** The first spelling seen on a receipt. */
  name: string;
  /** How many receipt lines had this item. */
  timesBought: number;
  totalCents: number;
};

/**
 * Trims a name and collapses runs of whitespace to one space.
 * @param name Raw item name
 * @returns Cleaned name
 */
function cleanName(name: string): string {
  return name.trim().replace(/\s+/g, " ");
}

/**
 * Lists every item the group has bought, combining items with the same name
 * (ignoring case and extra spaces), sorted by total money spent, highest
 * first; ties are sorted by name. Items with a blank name are skipped.
 * @param items Items on the group's posted receipts
 * @returns The ranked items
 */
export function buildMostPurchased(
  items: readonly StatsItem[]
): PurchasedItem[] {
  const byKey = new Map<string, PurchasedItem>();
  for (const item of items) {
    const name = cleanName(item.name);
    if (!name) continue;
    const key = name.toLowerCase();
    const existing = byKey.get(key);
    if (existing) {
      existing.timesBought += 1;
      existing.totalCents += item.amountCents;
    } else {
      byKey.set(key, { key, name, timesBought: 1, totalCents: item.amountCents });
    }
  }
  return [...byKey.values()].sort(
    (a, b) => b.totalCents - a.totalCents || a.key.localeCompare(b.key)
  );
}

/**
 * Formats how many times an item was bought.
 * @param times Purchase count
 * @returns `"Bought once"` or `"Bought N times"`
 */
export function formatTimesBought(times: number): string {
  return times === 1 ? "Bought once" : `Bought ${times} times`;
}
