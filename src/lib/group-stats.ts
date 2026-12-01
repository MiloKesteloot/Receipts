import { type ItemClaim, toItemClaim, toWholeCents } from "@/lib/claims";
import { NOT_CONFIGURED } from "@/lib/group-data";
import { isPostedReceipt } from "@/lib/home-overview";
import { toPaymentRecord } from "@/lib/payments";
import { type ReceiptCategory, toReceiptCategory } from "@/lib/receipt-category";
import type { PaymentRecord } from "@/lib/settlement";
import { SUPABASE } from "@/lib/supabase";

type DbError = { code?: string; message: string } | null;

type QueryResponse = PromiseLike<{
  data: Record<string, unknown>[] | null;
  error: DbError;
}>;

/**
 * Narrow Supabase client interface used by `loadGroupStats`, so unit tests can
 * inject a fake client.
 */
export type GroupStatsClient = {
  from(table: string): {
    select(columns: string): {
      eq(column: string, value: string): QueryResponse;
      in(column: string, values: string[]): QueryResponse;
    };
  };
};

/**
 * One posted (submitted or finalized) receipt in a group, in whole cents.
 * `title` is the store name entered on the receipt. `createdBy` is the member
 * who uploaded it, who is treated as the one who paid the bill.
 */
export type StatsReceipt = {
  id: string;
  title: string;
  totalCents: number;
  taxCents: number;
  tipCents: number;
  status: string;
  createdAt: string;
  createdBy: string;
  /**
   * Spending category (US 4.1). `loadGroupStats` always sets it (Miscellaneous
   * when unknown); optional so receipts built elsewhere still type-check.
   */
  category?: ReceiptCategory;
};

/**
 * One current member of the group (US 4.5).
 */
export type StatsMember = {
  userId: string;
  /** Profile display name, or null when the member hasn't set one. */
  displayName: string | null;
};

/**
 * One stored payment on a finalized receipt (US 4.5).
 */
export type StatsPayment = PaymentRecord & { receiptId: string };

/**
 * One line item on a posted receipt, in whole cents.
 */
export type StatsItem = {
  id: string;
  receiptId: string;
  name: string;
  amountCents: number;
};

/**
 * Shared receipt data for a group's Stats cards (US 4.1, US 4.5).
 */
export type GroupStats = {
  receipts: StatsReceipt[];
  items: StatsItem[];
  /** Current group members, in the order the database returns them. */
  members: StatsMember[];
  /** Member and guest claims on the posted receipts' items. */
  claims: ItemClaim[];
  /** Stored payments on the finalized receipts. */
  payments: StatsPayment[];
};

/**
 * Result of `loadGroupStats`.
 */
export type GroupStatsResult =
  | { status: "ok"; stats: GroupStats }
  | { status: "error"; message: string };

/**
 * Options for `loadGroupStats`.
 */
export type GroupStatsOptions = {
  client?: GroupStatsClient | null;
};

/**
 * Money spent on one receipt date. `date` is a local `YYYY-MM-DD` day key.
 */
export type SpendingPoint = {
  date: string;
  totalCents: number;
};

/** Short month names for chart labels (avoids locale-dependent Intl output). */
const MONTHS = [
  "Jan",
  "Feb",
  "Mar",
  "Apr",
  "May",
  "Jun",
  "Jul",
  "Aug",
  "Sep",
  "Oct",
  "Nov",
  "Dec",
];

/**
 * Reads rows from a Supabase query or throws if it returned an error.
 * @param response Supabase query
 * @returns The rows (empty when there are none)
 */
async function unwrapRows(
  response: QueryResponse
): Promise<Record<string, unknown>[]> {
  const { data, error } = await response;
  if (error) throw new Error(error.message || "Failed to load stats.");
  return data ?? [];
}

/**
 * Turns a raw `receipts` row into a `StatsReceipt`.
 * @param row Raw database row
 * @returns The receipt in whole cents
 */
function toStatsReceipt(row: Record<string, unknown>): StatsReceipt {
  return {
    id: String(row.id),
    title: typeof row.title === "string" ? row.title : "",
    totalCents: toWholeCents(row.total_cents) ?? 0,
    taxCents: toWholeCents(row.tax_cents) ?? 0,
    tipCents: toWholeCents(row.tip_cents) ?? 0,
    status: String(row.status ?? ""),
    createdAt: String(row.created_at ?? ""),
    createdBy: String(row.created_by ?? ""),
    category: toReceiptCategory(row.category),
  };
}

/**
 * Turns a raw `item_claims` row into an `ItemClaim` with `toItemClaim`
 * (guests are keyed with `guestClaimKey`, as on the receipt screen).
 * @param row Raw database row
 * @returns The claim, or null when the row has no claimant
 */
function toStatsClaim(row: Record<string, unknown>): ItemClaim | null {
  return toItemClaim(row as Parameters<typeof toItemClaim>[0]);
}

/**
 * Turns a raw `receipt_payments` row into a `StatsPayment` with
 * `toPaymentRecord`, tagged with its receipt.
 * @param row Raw database row
 * @returns The payment, or null when it isn't a valid payment
 */
function toStatsPayment(row: Record<string, unknown>): StatsPayment | null {
  const record = toPaymentRecord(row as Parameters<typeof toPaymentRecord>[0]);
  return record ? { receiptId: String(row.receipt_id), ...record } : null;
}

/**
 * Loads the group's current members with their profile display names.
 * @param client Supabase client
 * @param groupId Group to load
 * @returns The members
 */
async function loadStatsMembers(
  client: GroupStatsClient,
  groupId: string
): Promise<StatsMember[]> {
  const memberRows = await unwrapRows(
    client.from("group_members").select("user_id").eq("group_id", groupId)
  );
  const userIds = [...new Set(memberRows.map((row) => String(row.user_id)))];
  if (userIds.length === 0) return [];

  const profileRows = await unwrapRows(
    client.from("profiles").select("id, display_name").in("id", userIds)
  );
  const nameById = new Map<string, string>();
  for (const row of profileRows) {
    if (typeof row.display_name === "string" && row.display_name.trim()) {
      nameById.set(String(row.id), row.display_name.trim());
    }
  }
  return userIds.map((userId) => ({
    userId,
    displayName: nameById.get(userId) ?? null,
  }));
}

/**
 * Turns a raw `receipt_items` row into a `StatsItem`.
 * @param row Raw database row
 * @returns The item in whole cents
 */
function toStatsItem(row: Record<string, unknown>): StatsItem {
  return {
    id: String(row.id),
    receiptId: String(row.receipt_id),
    name: typeof row.name === "string" ? row.name : "",
    amountCents: toWholeCents(row.amount_cents) ?? 0,
  };
}

/**
 * Loads a group's submitted and finalized receipts, their items and claims,
 * the payments on its finalized receipts, and its current members. This is
 * the one backend fetch shared by every Stats card; drafts are left out.
 * @param groupId Group to load
 * @param options Optional Supabase client override
 * @returns The group's stats data, or an error message
 */
export async function loadGroupStats(
  groupId: string,
  options?: GroupStatsOptions
): Promise<GroupStatsResult> {
  const client =
    options?.client !== undefined
      ? options.client
      : (SUPABASE as unknown as GroupStatsClient | null);
  if (!client) return { status: "error", message: NOT_CONFIGURED };

  try {
    const [receiptRows, members] = await Promise.all([
      unwrapRows(
        client
          .from("receipts")
          .select(
            "id, title, total_cents, tax_cents, tip_cents, status, created_at, created_by, category"
          )
          .eq("group_id", groupId)
      ),
      loadStatsMembers(client, groupId),
    ]);
    const receipts = receiptRows
      .filter((row) => isPostedReceipt(row.status as string | null))
      .map(toStatsReceipt);

    let items: StatsItem[] = [];
    let claims: ItemClaim[] = [];
    let payments: StatsPayment[] = [];
    if (receipts.length > 0) {
      const finalizedIds = receipts
        .filter((r) => r.status === "finalized")
        .map((r) => r.id);
      const [itemRows, paymentRows] = await Promise.all([
        unwrapRows(
          client
            .from("receipt_items")
            .select("id, receipt_id, name, amount_cents")
            .in(
              "receipt_id",
              receipts.map((r) => r.id)
            )
        ),
        finalizedIds.length > 0
          ? unwrapRows(
              client
                .from("receipt_payments")
                .select(
                  "receipt_id, payer_key, state, marked_paid_at, responded_at"
                )
                .in("receipt_id", finalizedIds)
            )
          : Promise.resolve([]),
      ]);
      items = itemRows.map(toStatsItem);
      payments = paymentRows
        .map(toStatsPayment)
        .filter((p): p is StatsPayment => p !== null);

      if (items.length > 0) {
        const claimRows = await unwrapRows(
          client
            .from("item_claims")
            .select("item_id, user_id, guest_name")
            .in(
              "item_id",
              items.map((item) => item.id)
            )
        );
        claims = claimRows
          .map(toStatsClaim)
          .filter((c): c is ItemClaim => c !== null);
      }
    }

    return {
      status: "ok",
      stats: { receipts, items, members, claims, payments },
    };
  } catch (err: unknown) {
    return {
      status: "error",
      message: err instanceof Error ? err.message : "Something went wrong",
    };
  }
}

/**
 * Local `YYYY-MM-DD` day key for a timestamp.
 * @param iso ISO timestamp
 * @returns Day key, or null when the timestamp can't be parsed
 */
export function toDayKey(iso: string): string | null {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return null;
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${date.getFullYear()}-${month}-${day}`;
}

/**
 * Formats a `YYYY-MM-DD` day key as a short label, e.g. `"Nov 3"`.
 * @param dayKey Day key from `toDayKey`
 * @returns Short date label
 */
export function formatDayLabel(dayKey: string): string {
  const [, month, day] = dayKey.split("-").map(Number);
  return `${MONTHS[month - 1] ?? "?"} ${day}`;
}

/**
 * Adds up receipt totals per receipt date for the spending-over-time graph.
 * Receipts with an unreadable date are skipped.
 * @param receipts Posted receipts
 * @returns One point per date, oldest first
 */
export function buildSpendingOverTime(
  receipts: readonly StatsReceipt[]
): SpendingPoint[] {
  const totals = new Map<string, number>();
  for (const receipt of receipts) {
    const key = toDayKey(receipt.createdAt);
    if (!key) continue;
    totals.set(key, (totals.get(key) ?? 0) + receipt.totalCents);
  }
  return [...totals.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([date, totalCents]) => ({ date, totalCents }));
}

/**
 * Total money spent across the given receipts.
 * @param receipts Posted receipts
 * @returns Sum of `totalCents`
 */
export function totalSpentCents(receipts: readonly StatsReceipt[]): number {
  return receipts.reduce((sum, r) => sum + r.totalCents, 0);
}
