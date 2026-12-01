import { JSX, useState } from "react";
import { Text, View } from "react-native";

import { ScalePressable } from "@/components/scale-pressable";
import { StatsCard } from "@/components/stats-cards";
import {
  formatTimesBought,
  type PurchasedItem,
} from "@/lib/most-purchased";
import { formatCents } from "@/lib/receipt-form";
import { createThemedStyles } from "@/lib/theme";

type Props = {
  items: readonly PurchasedItem[];
};

/** Items shown before "Show all". */
export const MOST_PURCHASED_PREVIEW = 10;

/**
 * "Most purchased" card (US 4.1): every item the group has bought, ranked
 * by total money spent. Shows the top 10 until "Show all" is pressed.
 * @param root0 Card props
 * @param root0.items Ranked items, from `buildMostPurchased`
 * @returns JSX element
 */
export function MostPurchasedCard({ items }: Props): JSX.Element {
  const styles = useStyles();
  const [expanded, setExpanded] = useState(false);
  const visible = expanded ? items : items.slice(0, MOST_PURCHASED_PREVIEW);
  const topCents = items[0]?.totalCents ?? 0;

  return (
    <StatsCard
      title="Most purchased"
      subtitle={items.length > 0 ? "Ranked by total money spent" : undefined}
      testID="most-purchased-card"
    >
      {items.length === 0 ? (
        <Text style={styles.empty}>No items yet.</Text>
      ) : (
        <View style={styles.list}>
          {visible.map((item, index) => (
            <View
              key={item.key}
              style={styles.row}
              testID={`most-purchased-row-${index}`}
            >
              <Text style={styles.rank}>{index + 1}</Text>
              <View style={styles.middle}>
                <Text style={styles.name} numberOfLines={1}>
                  {item.name}
                </Text>
                <Text style={styles.count}>
                  {formatTimesBought(item.timesBought)}
                </Text>
                <View style={styles.track}>
                  <View
                    style={[
                      styles.fill,
                      {
                        width: `${topCents > 0 ? (item.totalCents / topCents) * 100 : 0}%`,
                      },
                    ]}
                  />
                </View>
              </View>
              <Text style={styles.amount}>{formatCents(item.totalCents)}</Text>
            </View>
          ))}
          {items.length > MOST_PURCHASED_PREVIEW ? (
            <ScalePressable
              onPress={() => setExpanded((value) => !value)}
              accessibilityRole="button"
              style={styles.toggle}
            >
              <Text style={styles.toggleText}>
                {expanded ? "Show fewer" : `Show all ${items.length} items`}
              </Text>
            </ScalePressable>
          ) : null}
        </View>
      )}
    </StatsCard>
  );
}

/**
 * Styles for the most-purchased card.
 */
const useStyles = createThemedStyles((palette) => ({
  empty: { fontSize: 15, color: palette.muted, paddingVertical: 12 },
  list: { gap: 14 },
  row: { flexDirection: "row", alignItems: "center", gap: 12 },
  rank: {
    width: 22,
    fontSize: 14,
    fontWeight: "700",
    color: palette.muted,
    textAlign: "right",
  },
  middle: { flex: 1, gap: 2 },
  name: { fontSize: 15, fontWeight: "600", color: palette.text },
  count: { fontSize: 12, color: palette.muted },
  track: {
    height: 4,
    borderRadius: 2,
    backgroundColor: palette.bg,
    marginTop: 4,
    overflow: "hidden",
  },
  fill: { height: 4, borderRadius: 2, backgroundColor: palette.accent },
  amount: { fontSize: 15, fontWeight: "700", color: palette.text },
  toggle: { alignSelf: "center", paddingVertical: 6, paddingHorizontal: 12 },
  toggleText: { fontSize: 14, fontWeight: "700", color: palette.accent },
}));
