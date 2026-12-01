import { JSX, useMemo, useState } from "react";
import { Text, View } from "react-native";

import { ScalePressable } from "@/components/scale-pressable";
import { SpendingBarChart } from "@/components/spending-bar-chart";
import { StatsCard } from "@/components/stats-cards";
import type { StatsReceipt } from "@/lib/group-stats";
import {
  buildSpendingByPeriod,
  RECENT_PERIOD_COUNT,
  type SpendingPeriod,
} from "@/lib/spending-trends";
import { createThemedStyles } from "@/lib/theme";

type Props = {
  receipts: readonly StatsReceipt[];
};

/** Switch options, in display order. */
const PERIODS: { value: SpendingPeriod; label: string }[] = [
  { value: "week", label: "Week" },
  { value: "month", label: "Month" },
  { value: "year", label: "Year" },
];

/**
 * Subtitle describing the range the graph covers.
 * @param period Selected period
 * @returns e.g. `"Last 12 months"`
 */
function rangeSubtitle(period: SpendingPeriod): string {
  return period === "year"
    ? "Every year"
    : `Last ${RECENT_PERIOD_COUNT} ${period}s`;
}

/**
 * "Spending trends" card (US 4.1): a Week / Month / Year switch and a bar
 * graph of money spent per period.
 * @param root0 Card props
 * @param root0.receipts The group's posted receipts
 * @returns JSX element
 */
export function SpendingTrendsCard({ receipts }: Props): JSX.Element {
  const styles = useStyles();
  const [period, setPeriod] = useState<SpendingPeriod>("month");
  const bars = useMemo(
    () => buildSpendingByPeriod(receipts, period),
    [receipts, period]
  );
  const hasSpending = bars.some((bar) => bar.totalCents > 0);

  return (
    <StatsCard
      title="Spending trends"
      subtitle={receipts.length > 0 ? rangeSubtitle(period) : undefined}
      testID="spending-trends-card"
    >
      {receipts.length === 0 ? (
        <Text style={styles.empty}>No receipts yet.</Text>
      ) : (
        <>
          <View style={styles.switcher} accessibilityRole="tablist">
            {PERIODS.map((option) => {
              const selected = option.value === period;
              return (
                <ScalePressable
                  haptic="select"
                  key={option.value}
                  testID={`trends-period-${option.value}`}
                  accessibilityRole="tab"
                  accessibilityState={{ selected }}
                  onPress={() => setPeriod(option.value)}
                  style={[styles.segment, selected ? styles.segmentSelected : null]}
                >
                  <Text
                    style={[
                      styles.segmentText,
                      selected ? styles.segmentTextSelected : null,
                    ]}
                  >
                    {option.label}
                  </Text>
                </ScalePressable>
              );
            })}
          </View>
          {hasSpending ? (
            <SpendingBarChart bars={bars} xTitle={period} />
          ) : (
            <Text style={styles.empty}>No spending in this range.</Text>
          )}
        </>
      )}
    </StatsCard>
  );
}

/**
 * Styles for the spending-trends card.
 */
const useStyles = createThemedStyles((palette) => ({
  empty: { fontSize: 15, color: palette.muted, paddingVertical: 12 },
  switcher: {
    flexDirection: "row",
    backgroundColor: palette.bg,
    borderRadius: 10,
    padding: 3,
    gap: 3,
  },
  segment: {
    flex: 1,
    alignItems: "center",
    paddingVertical: 7,
    borderRadius: 8,
  },
  segmentSelected: { backgroundColor: palette.card },
  segmentText: { fontSize: 14, fontWeight: "600", color: palette.muted },
  segmentTextSelected: { color: palette.text },
}));
