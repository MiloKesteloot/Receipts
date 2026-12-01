import { JSX } from "react";
import { Text, View } from "react-native";

import { StatsCard } from "@/components/stats-cards";
import type { MemberBalance } from "@/lib/member-balances";
import { formatCents } from "@/lib/receipt-form";
import { createThemedStyles } from "@/lib/theme";

type MemberBalancesCardProps = {
  balances: readonly MemberBalance[];
  hasReceipts: boolean;
};

type MemberRowProps = {
  balance: MemberBalance;
};

/**
 * One member's row: what they paid, what they owe, and who they owe.
 * @param root0 Row props
 * @param root0.balance The member's balance
 * @returns JSX element
 */
function MemberRow({ balance }: MemberRowProps): JSX.Element {
  const styles = useStyles();
  return (
    <View style={styles.row} testID={`member-balance-${balance.userId}`}>
      <Text style={styles.name} numberOfLines={1}>
        {balance.name}
      </Text>
      <View style={styles.amounts}>
        <View style={styles.amount}>
          <Text style={styles.amountLabel}>Paid</Text>
          <Text style={styles.amountValue}>{formatCents(balance.paidCents)}</Text>
        </View>
        <View style={styles.amount}>
          <Text style={styles.amountLabel}>Owes</Text>
          <Text
            style={[
              styles.amountValue,
              balance.owesCents > 0 ? styles.owesValue : null,
            ]}
          >
            {formatCents(balance.owesCents)}
          </Text>
        </View>
      </View>
      {balance.owesTo.length > 0 ? (
        <View style={styles.debts}>
          {balance.owesTo.map((debt) => (
            <Text
              key={debt.userId}
              style={styles.debt}
              testID={`member-debt-${balance.userId}-${debt.userId}`}
            >
              {`→ ${debt.name}  ${formatCents(debt.cents)}`}
            </Text>
          ))}
        </View>
      ) : (
        <Text style={styles.settled}>All settled up</Text>
      )}
    </View>
  );
}

/**
 * "Member balances" card (US 4.5): one row per group member with what they
 * paid, what they still owe on finalized receipts, and who they owe.
 * @param root0 Card props
 * @param root0.balances One balance per member, from `buildMemberBalances`
 * @param root0.hasReceipts Whether the group has any posted receipts
 * @returns JSX element
 */
export function MemberBalancesCard({
  balances,
  hasReceipts,
}: MemberBalancesCardProps): JSX.Element {
  const styles = useStyles();
  return (
    <StatsCard
      title="Member balances"
      subtitle="Paid at the register, and what's still owed"
      testID="member-balances-card"
    >
      {hasReceipts && balances.length > 0 ? (
        <View style={styles.rows}>
          {balances.map((balance) => (
            <MemberRow key={balance.userId} balance={balance} />
          ))}
        </View>
      ) : (
        <Text style={styles.empty}>No receipts yet.</Text>
      )}
    </StatsCard>
  );
}

/**
 * Styles for the member balances card.
 */
const useStyles = createThemedStyles((palette) => ({
  rows: { gap: 10 },
  row: {
    gap: 8,
    paddingTop: 10,
    borderTopWidth: 1,
    borderTopColor: palette.border,
  },
  name: { fontSize: 16, fontWeight: "700", color: palette.text },
  amounts: { flexDirection: "row", gap: 24 },
  amount: { gap: 2 },
  amountLabel: { fontSize: 13, color: palette.muted },
  amountValue: { fontSize: 17, fontWeight: "700", color: palette.text },
  owesValue: { color: palette.accent },
  debts: { gap: 2 },
  debt: { fontSize: 14, color: palette.text },
  settled: { fontSize: 14, color: palette.muted },
  empty: { fontSize: 15, color: palette.muted, paddingVertical: 12 },
}));
