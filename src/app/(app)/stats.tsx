import { useFocusEffect } from "expo-router";
import { JSX, useCallback, useMemo, useRef, useState } from "react";
import {
  ActivityIndicator,
  Platform,
  ScrollView,
  Text,
  View,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { BOTTOM_TAB_CLEARANCE } from "@/components/bottom-tab-bar";
import { FairShareCard } from "@/components/fair-share-card";
import { MemberBalancesCard } from "@/components/member-balances-card";
import { MostPurchasedCard } from "@/components/most-purchased-card";
import { ScalePressable } from "@/components/scale-pressable";
import { SpendingTrendsCard } from "@/components/spending-trends-card";
import {
  CategoryBreakdownCard,
  StoreSpendingCard,
} from "@/components/spending-breakdown-cards";
import {
  GroupSelector,
  SpendingOverTimeCard,
} from "@/components/stats-cards";
import { buildFairShare } from "@/lib/fair-share";
import { type GroupSummary, loadGroupList } from "@/lib/group-data";
import {
  buildSpendingOverTime,
  type GroupStats,
  loadGroupStats,
  totalSpentCents,
} from "@/lib/group-stats";
import { buildMemberBalances } from "@/lib/member-balances";
import { buildMostPurchased } from "@/lib/most-purchased";
import {
  buildCategoryBreakdown,
  buildStoreBreakdown,
} from "@/lib/spending-breakdown";
import { supabase } from "@/lib/supabase";
import { createThemedStyles, elevation, useTheme } from "@/lib/theme";

type StatsState =
  | { status: "loading" }
  | { status: "ok"; stats: GroupStats }
  | { status: "error"; message: string };

/**
 * Stats tab (US 4.1): pick one of your groups and see where its money goes.
 * Every card reads from one shared `loadGroupStats` fetch for the chosen group.
 * @returns JSX element
 */
export default function StatsScreen(): JSX.Element {
  const styles = useStyles();
  const palette = useTheme();
  const insets = useSafeAreaInsets();
  const topPadding = Platform.OS === "web" ? 80 : insets.top + 24;

  const [groups, setGroups] = useState<GroupSummary[] | null>(null);
  const [groupsError, setGroupsError] = useState<string | null>(null);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [statsState, setStatsState] = useState<StatsState>({
    status: "loading",
  });
  // Ignores responses for a group the user has already switched away from.
  const requestRef = useRef(0);
  const selectedRef = useRef<string | null>(null);

  const loadStats = useCallback(async (groupId: string, quiet = false) => {
    const request = ++requestRef.current;
    if (!quiet) setStatsState({ status: "loading" });
    const result = await loadGroupStats(groupId);
    if (request !== requestRef.current) return;
    setStatsState(
      result.status === "ok"
        ? { status: "ok", stats: result.stats }
        : { status: "error", message: result.message }
    );
  }, []);

  const selectGroup = useCallback(
    (groupId: string, quiet = false) => {
      selectedRef.current = groupId;
      setSelectedId(groupId);
      loadStats(groupId, quiet);
    },
    [loadStats]
  );

  const loadAll = useCallback(async () => {
    setGroupsError(null);
    const result = await loadGroupList({ client: supabase });
    if (result.status !== "ok") {
      setGroupsError(result.message);
      return;
    }
    setGroups(result.groups);
    const current = selectedRef.current;
    const stillThere = result.groups.some((g) => g.id === current);
    if (current && stillThere) {
      selectGroup(current, true);
    } else if (result.groups.length > 0) {
      selectGroup(result.groups[0].id);
    } else {
      selectedRef.current = null;
      setSelectedId(null);
    }
  }, [selectGroup]);

  useFocusEffect(
    useCallback(() => {
      loadAll();
    }, [loadAll])
  );

  const spending = useMemo(() => {
    if (statsState.status !== "ok") return null;
    return {
      points: buildSpendingOverTime(statsState.stats.receipts),
      totalCents: totalSpentCents(statsState.stats.receipts),
    };
  }, [statsState]);

  const memberBalances = useMemo(
    () =>
      statsState.status === "ok" ? buildMemberBalances(statsState.stats) : null,
    [statsState]
  );

  const mostPurchased = useMemo(
    () =>
      statsState.status === "ok" ? buildMostPurchased(statsState.stats.items) : null,
    [statsState]
  );

  const breakdowns = useMemo(
    () =>
      statsState.status === "ok"
        ? {
            categories: buildCategoryBreakdown(statsState.stats.receipts),
            stores: buildStoreBreakdown(statsState.stats.receipts),
          }
        : null,
    [statsState]
  );

  const fairShare = useMemo(
    () => (statsState.status === "ok" ? buildFairShare(statsState.stats) : null),
    [statsState]
  );

  if (groupsError && !groups) {
    return (
      <View style={styles.center}>
        <Text style={styles.error}>{groupsError}</Text>
        <ScalePressable onPress={loadAll} style={styles.button}>
          <Text style={styles.buttonText}>Try again</Text>
        </ScalePressable>
      </View>
    );
  }

  if (!groups) {
    return (
      <View style={styles.center}>
        <ActivityIndicator color={palette.accent} testID="stats-loading" />
      </View>
    );
  }

  return (
    <ScrollView
      style={styles.screen}
      contentContainerStyle={[styles.content, { paddingTop: topPadding }]}
    >
      <View style={styles.header}>
        <Text style={styles.title}>Stats</Text>
        <Text style={styles.subtitle}>See where your group&apos;s money goes.</Text>
      </View>

      {groups.length === 0 ? (
        <View style={styles.emptyCard}>
          <Text style={styles.emptyText}>
            Join or create a group to see its stats.
          </Text>
        </View>
      ) : (
        <>
          <GroupSelector
            groups={groups}
            selectedId={selectedId}
            onSelect={(id) => {
              if (id !== selectedRef.current) selectGroup(id);
            }}
          />

          {statsState.status === "loading" ? (
            <View style={styles.cardsLoading}>
              <ActivityIndicator color={palette.accent} testID="stats-loading" />
            </View>
          ) : statsState.status === "error" ? (
            <View style={styles.emptyCard}>
              <Text style={styles.error}>{statsState.message}</Text>
              <ScalePressable
                onPress={() => selectedId && loadStats(selectedId)}
                style={styles.button}
              >
                <Text style={styles.buttonText}>Try again</Text>
              </ScalePressable>
            </View>
          ) : spending &&
            memberBalances &&
            mostPurchased &&
            breakdowns &&
            fairShare &&
            statsState.status === "ok" ? (
            <>
              <SpendingOverTimeCard
                points={spending.points}
                totalCents={spending.totalCents}
              />
              <SpendingTrendsCard receipts={statsState.stats.receipts} />
              <MostPurchasedCard items={mostPurchased} />
              <CategoryBreakdownCard breakdown={breakdowns.categories} />
              <StoreSpendingCard stores={breakdowns.stores} />
              <MemberBalancesCard
                balances={memberBalances}
                hasReceipts={statsState.stats.receipts.length > 0}
              />
              <FairShareCard
                summary={fairShare}
                hasReceipts={statsState.stats.receipts.length > 0}
              />
            </>
          ) : null}
        </>
      )}
    </ScrollView>
  );
}

/**
 * Styles for the Stats screen.
 */
const useStyles = createThemedStyles((palette) => ({
  screen: { flex: 1, backgroundColor: palette.bg },
  content: { padding: 24, paddingBottom: BOTTOM_TAB_CLEARANCE, gap: 16 },
  center: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
    gap: 16,
    paddingHorizontal: 24,
    backgroundColor: palette.bg,
  },
  header: { gap: 4 },
  title: { fontSize: 34, fontWeight: "800", color: palette.text },
  subtitle: { fontSize: 15, color: palette.muted },
  cardsLoading: { paddingVertical: 48, alignItems: "center" },
  emptyCard: {
    padding: 24,
    alignItems: "center",
    gap: 16,
    backgroundColor: palette.card,
    borderWidth: 1,
    borderColor: palette.border,
    borderRadius: 20,
    ...elevation(palette),
  },
  emptyText: { color: palette.muted, fontSize: 15, textAlign: "center" },
  button: {
    backgroundColor: palette.accent,
    paddingHorizontal: 24,
    paddingVertical: 12,
    borderRadius: 10,
  },
  buttonText: { color: palette.onAccent, fontSize: 16, fontWeight: "700" },
  error: { color: palette.error, textAlign: "center" },
}));
