/**
 * Spending categories a receipt can belong to (US 4.1). Stored in
 * `receipts.category` as the lowercase value.
 */
export type ReceiptCategory =
  | "groceries"
  | "dining"
  | "transportation"
  | "miscellaneous";

/** Category used when none was picked, and for receipts saved before US 4.1. */
export const DEFAULT_RECEIPT_CATEGORY: ReceiptCategory = "miscellaneous";

/**
 * Every category with its display label, in the fixed order used by the
 * add-receipt picker and the Stats pie chart.
 */
export const RECEIPT_CATEGORIES: readonly {
  value: ReceiptCategory;
  label: string;
}[] = [
  { value: "groceries", label: "Groceries" },
  { value: "dining", label: "Dining" },
  { value: "transportation", label: "Transportation" },
  { value: "miscellaneous", label: "Miscellaneous" },
];

/**
 * Reads a stored category, falling back to Miscellaneous for anything
 * missing or unknown.
 * @param value Raw value from the database or a saved draft
 * @returns A valid category
 */
export function toReceiptCategory(value: unknown): ReceiptCategory {
  return RECEIPT_CATEGORIES.some((c) => c.value === value)
    ? (value as ReceiptCategory)
    : DEFAULT_RECEIPT_CATEGORY;
}

/**
 * Display label for a category.
 * @param category Category value
 * @returns e.g. `"Groceries"`
 */
export function categoryLabel(category: ReceiptCategory): string {
  return RECEIPT_CATEGORIES.find((c) => c.value === category)?.label ?? "Miscellaneous";
}
