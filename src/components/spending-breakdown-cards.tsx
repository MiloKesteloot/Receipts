import { JSX, useState } from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";

import { CategoryPieChart } from "@/components/category-pie-chart";
import { StatsCard } from "@/components/stats-cards";
import { palette } from "@/lib/palette";
import { formatCents } from "@/lib/receipt-form";
import {
  type CategoryBreakdown,
  formatReceiptCount,
  type StoreSpending,
} from "@/lib/spending-breakdown";

type CategoryCardProps = {
  breakdown: CategoryBreakdown;
};

type StoreCardProps = {
  stores: readonly StoreSpending[];
};

/** Stores shown before "Show all". */
export const STORE_PREVIEW = 8;

/**
 * "Spending by category" card (US 4.1): a pie chart of the percent of money
 * spent on Groceries, Dining, Transportation, and Miscellaneous.
 * @param root0 Card props
 * @param root0.breakdown Spending per category, from `buildCategoryBreakdown`
 * @returns JSX element
 */
export function CategoryBreakdownCard({
  breakdown,
}: CategoryCardProps): JSX.Element {
  return (
    <StatsCard
      title="Spending by category"
      subtitle={
        breakdown.totalCents > 0 ? "Percent of money spent" : undefined
      }
      testID="category-breakdown-card"
    >
      {breakdown.totalCents > 0 ? (
        <CategoryPieChart breakdown={breakdown} />
      ) : (
        <Text style={STYLES.empty}>No receipts yet.</Text>
      )}
    </StatsCard>
  );
}

/**
 * "Spending by store" card (US 4.1): a ranked bar for each store with the
 * total money spent there, highest first. Shows the top 8 until "Show all"
 * is pressed.
 * @param root0 Card props
 * @param root0.stores Stores, from `buildStoreBreakdown`
 * @returns JSX element
 */
export function StoreSpendingCard({ stores }: StoreCardProps): JSX.Element {
  const [expanded, setExpanded] = useState(false);
  const visible = expanded ? stores : stores.slice(0, STORE_PREVIEW);
  const topCents = stores[0]?.totalCents ?? 0;

  return (
    <StatsCard
      title="Spending by store"
      subtitle={stores.length > 0 ? "Total money spent at each store" : undefined}
      testID="store-spending-card"
    >
      {stores.length === 0 ? (
        <Text style={STYLES.empty}>No receipts yet.</Text>
      ) : (
        <View style={STYLES.list}>
          {visible.map((store, index) => (
            <View
              key={store.key}
              style={STYLES.row}
              testID={`store-row-${index}`}
              accessibilityLabel={`${store.name}: ${formatCents(store.totalCents)}, ${formatReceiptCount(store.receiptCount)}`}
            >
              <View style={STYLES.rowText}>
                <Text style={STYLES.name} numberOfLines={1}>
                  {store.name}
                </Text>
                <Text style={STYLES.count}>
                  {formatReceiptCount(store.receiptCount)}
                </Text>
                <Text style={STYLES.amount}>{formatCents(store.totalCents)}</Text>
              </View>
              <View style={STYLES.track}>
                <View
                  style={[
                    STYLES.bar,
                    {
                      width: `${topCents > 0 ? Math.max((store.totalCents / topCents) * 100, 1) : 0}%`,
                    },
                  ]}
                />
              </View>
            </View>
          ))}
          {stores.length > STORE_PREVIEW ? (
            <Pressable
              onPress={() => setExpanded((value) => !value)}
              accessibilityRole="button"
              style={STYLES.toggle}
            >
              <Text style={STYLES.toggleText}>
                {expanded ? "Show fewer" : `Show all ${stores.length} stores`}
              </Text>
            </Pressable>
          ) : null}
        </View>
      )}
    </StatsCard>
  );
}

/**
 * Styles for the category and store cards.
 */
const STYLES = StyleSheet.create({
  empty: { fontSize: 15, color: palette.muted, paddingVertical: 12 },
  list: { gap: 14 },
  row: { gap: 6 },
  rowText: { flexDirection: "row", alignItems: "baseline", gap: 8 },
  name: { flexShrink: 1, fontSize: 15, fontWeight: "600", color: palette.text },
  count: { flex: 1, fontSize: 12, color: palette.muted },
  amount: { fontSize: 15, fontWeight: "700", color: palette.text },
  track: { height: 10, justifyContent: "center" },
  bar: {
    height: 10,
    backgroundColor: palette.accent,
    borderTopRightRadius: 4,
    borderBottomRightRadius: 4,
  },
  toggle: { alignSelf: "center", paddingVertical: 6, paddingHorizontal: 12 },
  toggleText: { fontSize: 14, fontWeight: "700", color: palette.accent },
});
