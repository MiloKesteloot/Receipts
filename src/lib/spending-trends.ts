import { type StatsReceipt, toDayKey } from "@/lib/group-stats";

/**
 * How the Spending trends graph groups receipts (US 4.1).
 */
export type SpendingPeriod = "week" | "month" | "year";

/**
 * Money spent in one week, month, or year.
 */
export type PeriodBar = {
  /** Local `YYYY-MM-DD` of the period's first day; unique per bar. */
  key: string;
  /** Short axis label, e.g. `"Nov 23"`, `"Nov '26"`, `"2026"`. */
  label: string;
  /** Readout label, e.g. `"Week of Nov 23, 2026"`, `"November 2026"`. */
  fullLabel: string;
  totalCents: number;
};

/** Periods shown for week and month; year shows every year. */
export const RECENT_PERIOD_COUNT = 12;

/** Month names for labels (avoids locale-dependent Intl output). */
const MONTH_NAMES = [
  "January",
  "February",
  "March",
  "April",
  "May",
  "June",
  "July",
  "August",
  "September",
  "October",
  "November",
  "December",
];

/**
 * Three-letter month name.
 * @param month Month index, 0-11
 * @returns e.g. `"Nov"`
 */
function shortMonth(month: number): string {
  return MONTH_NAMES[month].slice(0, 3);
}

/**
 * Local midnight on the first day of the period that contains `date`. Weeks
 * start on Monday.
 * @param date Any moment
 * @param period Period kind
 * @returns Start of the period
 */
export function periodStart(date: Date, period: SpendingPeriod): Date {
  if (period === "year") return new Date(date.getFullYear(), 0, 1);
  if (period === "month") {
    return new Date(date.getFullYear(), date.getMonth(), 1);
  }
  const daysSinceMonday = (date.getDay() + 6) % 7;
  return new Date(
    date.getFullYear(),
    date.getMonth(),
    date.getDate() - daysSinceMonday
  );
}

/**
 * Start of the period `steps` periods after `start` (negative goes back).
 * Uses calendar math, so daylight-saving changes don't shift the day.
 * @param start A period start from `periodStart`
 * @param period Period kind
 * @param steps How many periods to move
 * @returns The other period's start
 */
function shiftPeriod(start: Date, period: SpendingPeriod, steps: number): Date {
  const year = start.getFullYear();
  const month = start.getMonth();
  if (period === "year") return new Date(year + steps, 0, 1);
  if (period === "month") return new Date(year, month + steps, 1);
  return new Date(year, month, start.getDate() + steps * 7);
}

/**
 * Builds the bar for the period that starts at `start`.
 * @param start Period start
 * @param period Period kind
 * @param totalCents Money spent in the period
 * @returns The bar
 */
function toBar(start: Date, period: SpendingPeriod, totalCents: number): PeriodBar {
  const year = start.getFullYear();
  const month = start.getMonth();
  const key = toDayKey(start.toISOString()) ?? "";
  if (period === "year") {
    return { key, label: String(year), fullLabel: String(year), totalCents };
  }
  if (period === "month") {
    return {
      key,
      label: `${shortMonth(month)} '${String(year).slice(-2)}`,
      fullLabel: `${MONTH_NAMES[month]} ${year}`,
      totalCents,
    };
  }
  const day = `${shortMonth(month)} ${start.getDate()}`;
  return { key, label: day, fullLabel: `Week of ${day}, ${year}`, totalCents };
}

/**
 * Adds up receipt totals per week, month, or year for the Spending trends
 * graph. Week and month show the last `RECENT_PERIOD_COUNT` periods ending
 * with the one containing `now`; year shows every year from the first
 * receipt's to `now`'s. Periods without receipts are included as 0, and
 * receipts outside the range or with an unreadable date are left out.
 * @param receipts Posted receipts
 * @param period How to group them
 * @param now Today, passed in so results don't depend on the clock
 * @returns One bar per period, oldest first
 */
export function buildSpendingByPeriod(
  receipts: readonly StatsReceipt[],
  period: SpendingPeriod,
  now: Date = new Date()
): PeriodBar[] {
  const totals = new Map<number, number>();
  let earliest: Date | null = null;
  for (const receipt of receipts) {
    const date = new Date(receipt.createdAt);
    if (Number.isNaN(date.getTime())) continue;
    const start = periodStart(date, period);
    totals.set(start.getTime(), (totals.get(start.getTime()) ?? 0) + receipt.totalCents);
    if (!earliest || start < earliest) earliest = start;
  }

  const last = periodStart(now, period);
  let first =
    period === "year"
      ? (earliest ?? last)
      : shiftPeriod(last, period, -(RECENT_PERIOD_COUNT - 1));
  if (first > last) first = last;

  const bars: PeriodBar[] = [];
  for (
    let start = first;
    start <= last;
    start = shiftPeriod(start, period, 1)
  ) {
    bars.push(toBar(start, period, totals.get(start.getTime()) ?? 0));
  }
  return bars;
}
