import { JSX } from "react";
import { Text } from "react-native";

import { FairShareChart } from "@/components/fair-share-chart";
import { StatsCard } from "@/components/stats-cards";
import type { FairShareSummary } from "@/lib/fair-share";
import { createThemedStyles } from "@/lib/theme";

type FairShareCardProps = {
  summary: FairShareSummary;
  hasReceipts: boolean;
};

/**
 * "Fair share" card (US 4.5): a bar graph of the percent of the group's
 * finalized-receipt total each member consumed versus paid.
 * @param root0 Card props
 * @param root0.summary Per-member percentages, from `buildFairShare`
 * @param root0.hasReceipts Whether the group has any posted receipts
 * @returns JSX element
 */
export function FairShareCard({
  summary,
  hasReceipts,
}: FairShareCardProps): JSX.Element {
  const styles = useStyles();
  return (
    <StatsCard
      title="Fair share"
      subtitle="Percent of finalized receipts each member consumed vs. paid"
      testID="fair-share-card"
    >
      {!hasReceipts ? (
        <Text style={styles.empty}>No receipts yet.</Text>
      ) : summary.receiptCount === 0 || summary.shares.length === 0 ? (
        <Text style={styles.empty}>No finalized receipts yet.</Text>
      ) : (
        <FairShareChart shares={summary.shares} />
      )}
    </StatsCard>
  );
}

/**
 * Styles for the fair-share card.
 */
const useStyles = createThemedStyles((palette) => ({
  empty: { fontSize: 15, color: palette.muted, paddingVertical: 12 },
}));
