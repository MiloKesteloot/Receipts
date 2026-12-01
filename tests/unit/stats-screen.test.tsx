/* eslint-disable @typescript-eslint/naming-convention -- mirrors route/auth mock shapes */
import { beforeEach, describe, expect, it, jest } from "@jest/globals";
import {
  fireEvent,
  render,
  waitFor,
  within,
} from "@testing-library/react-native";
import { StyleSheet } from "react-native";

import StatsScreen from "@/app/(app)/stats";
import { type GroupListResult, loadGroupList } from "@/lib/group-data";
import {
  type GroupStats,
  type GroupStatsResult,
  loadGroupStats,
  type StatsReceipt,
} from "@/lib/group-stats";

jest.mock("expo-router", () => {
  const { useEffect } = jest.requireActual<typeof import("react")>("react");
  return {
    // Run the focus callback once on mount, like a screen gaining focus.
    useFocusEffect: (callback: () => void) => {
      useEffect(callback, [callback]);
    },
  };
});

jest.mock("react-native-safe-area-context", () => ({
  useSafeAreaInsets: () => ({ top: 0, right: 0, bottom: 0, left: 0 }),
}));

jest.mock("@/lib/supabase", () => ({ SUPABASE: null, supabase: null }));

jest.mock("@/lib/group-data", () => {
  const actual = jest.requireActual<typeof import("@/lib/group-data")>(
    "@/lib/group-data"
  );
  return { ...actual, loadGroupList: jest.fn() };
});

jest.mock("@/lib/group-stats", () => {
  const actual = jest.requireActual<typeof import("@/lib/group-stats")>(
    "@/lib/group-stats"
  );
  return { ...actual, loadGroupStats: jest.fn() };
});

/** Typed Jest mock for `loadGroupList`. */
const MOCK_LOAD_GROUP_LIST = loadGroupList as jest.MockedFunction<
  typeof loadGroupList
>;
/** Typed Jest mock for `loadGroupStats`. */
const MOCK_LOAD_GROUP_STATS = loadGroupStats as jest.MockedFunction<
  typeof loadGroupStats
>;

/** Two groups, already sorted by name like `loadGroupList` returns them. */
const GROUPS: GroupListResult = {
  status: "ok",
  groups: [
    { id: "g1", name: "Apartment 4B" },
    { id: "g2", name: "Road Trip" },
  ],
};

/**
 * Builds a posted receipt for the stats mock.
 * @param id Receipt id
 * @param createdAt Receipt timestamp (local time)
 * @param totalCents Receipt total
 * @returns The receipt
 */
function receipt(id: string, createdAt: string, totalCents: number): StatsReceipt {
  return {
    id,
    title: "Safeway",
    totalCents,
    taxCents: 0,
    tipCents: 0,
    status: "submitted",
    createdAt,
    createdBy: "u1",
  };
}

/**
 * Wraps receipts in an ok `loadGroupStats` result.
 * @param receipts Posted receipts
 * @param extra Other stats fields (members, items, claims, payments)
 * @returns The result
 */
function statsOf(
  receipts: StatsReceipt[],
  extra: Partial<GroupStats> = {}
): GroupStatsResult {
  return {
    status: "ok",
    stats: {
      receipts,
      items: [],
      members: [],
      claims: [],
      payments: [],
      ...extra,
    },
  };
}

describe("User Story 4.1 Task 1: Stats tab", () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it("US-4.1-T-1: lists the user's groups as chips with the first one selected and loads its stats", async () => {
    MOCK_LOAD_GROUP_LIST.mockResolvedValue(GROUPS);
    MOCK_LOAD_GROUP_STATS.mockResolvedValue(statsOf([]));

    const screen = await render(<StatsScreen />);

    expect(await screen.findByText("Apartment 4B")).toBeTruthy();
    expect(screen.getByText("Road Trip")).toBeTruthy();
    expect(
      screen.getByTestId("stats-group-g1").props.accessibilityState
    ).toEqual({ selected: true });
    expect(
      screen.getByTestId("stats-group-g2").props.accessibilityState
    ).toEqual({ selected: false });
    expect(MOCK_LOAD_GROUP_STATS).toHaveBeenCalledWith("g1");
  });

  it("US-4.1-T-1: selecting another group loads and shows that group's stats", async () => {
    MOCK_LOAD_GROUP_LIST.mockResolvedValue(GROUPS);
    MOCK_LOAD_GROUP_STATS.mockImplementation(async (groupId) =>
      groupId === "g1"
        ? statsOf([receipt("r1", "2026-11-02T12:00:00", 1000)])
        : statsOf([receipt("r2", "2026-11-04T12:00:00", 7525)])
    );

    const screen = await render(<StatsScreen />);
    await waitFor(() =>
      expect(screen.getByTestId("stats-total-spent").props.children).toBe(
        "$10.00"
      )
    );

    await fireEvent.press(screen.getByTestId("stats-group-g2"));

    await waitFor(() =>
      expect(screen.getByTestId("stats-total-spent").props.children).toBe(
        "$75.25"
      )
    );
    expect(MOCK_LOAD_GROUP_STATS).toHaveBeenLastCalledWith("g2");
    expect(
      screen.getByTestId("stats-group-g2").props.accessibilityState
    ).toEqual({ selected: true });
  });

  it("US-4.1-T-1: a user with no groups sees the empty message", async () => {
    MOCK_LOAD_GROUP_LIST.mockResolvedValue({ status: "ok", groups: [] });

    const screen = await render(<StatsScreen />);

    expect(
      await screen.findByText("Join or create a group to see its stats.")
    ).toBeTruthy();
    expect(MOCK_LOAD_GROUP_STATS).not.toHaveBeenCalled();
  });

  it("US-4.1-T-1: shows the error and a retry button when the group's stats fail to load", async () => {
    MOCK_LOAD_GROUP_LIST.mockResolvedValue(GROUPS);
    MOCK_LOAD_GROUP_STATS.mockResolvedValueOnce({
      status: "error",
      message: "Network down",
    }).mockResolvedValueOnce(statsOf([]));

    const screen = await render(<StatsScreen />);
    expect(await screen.findByText("Network down")).toBeTruthy();

    await fireEvent.press(screen.getByText("Try again"));

    const card = await screen.findByTestId("spending-over-time-card");
    expect(within(card).getByText("No receipts yet.")).toBeTruthy();
    expect(MOCK_LOAD_GROUP_STATS).toHaveBeenCalledTimes(2);
  });

  it("US-4.1-T-1: the spending-over-time card shows the total and a graph labeled money spent by receipt date", async () => {
    MOCK_LOAD_GROUP_LIST.mockResolvedValue(GROUPS);
    MOCK_LOAD_GROUP_STATS.mockResolvedValue(
      statsOf([
        receipt("r1", "2026-11-02T12:00:00", 2500),
        receipt("r2", "2026-11-05T09:00:00", 1000),
        receipt("r3", "2026-11-05T19:00:00", 425),
      ])
    );

    const screen = await render(<StatsScreen />);

    expect(await screen.findByText("Spending over time")).toBeTruthy();
    expect(screen.getByTestId("stats-total-spent").props.children).toBe(
      "$39.25"
    );
    expect(screen.getByText("money spent")).toBeTruthy();
    expect(screen.getByText("receipt date")).toBeTruthy();

    const chart = screen.getByTestId("spending-over-time-chart");
    expect(chart.props.accessibilityLabel).toBe(
      "Money spent by receipt date: Nov 2 $25.00, Nov 5 $14.25"
    );

    // Points are drawn once the chart knows its width.
    await fireEvent(chart, "layout", {
      nativeEvent: { layout: { x: 0, y: 0, width: 300, height: 200 } },
    });
    await waitFor(() =>
      expect(screen.getByTestId("spending-point-2026-11-02")).toBeTruthy()
    );
    expect(screen.getByTestId("spending-point-2026-11-05")).toBeTruthy();

    // The latest point is shown first; tapping another point shows it instead.
    expect(screen.getByTestId("spending-readout")).toHaveTextContent(
      "Nov 5  $14.25"
    );
    await fireEvent.press(screen.getByTestId("spending-point-2026-11-02"));
    expect(screen.getByTestId("spending-readout")).toHaveTextContent(
      "Nov 2  $25.00"
    );
  });

  it("US-4.1-T-1: a group with no receipts shows No receipts yet instead of a graph", async () => {
    MOCK_LOAD_GROUP_LIST.mockResolvedValue(GROUPS);
    MOCK_LOAD_GROUP_STATS.mockResolvedValue(statsOf([]));

    const screen = await render(<StatsScreen />);

    const card = await screen.findByTestId("spending-over-time-card");
    expect(within(card).getByText("No receipts yet.")).toBeTruthy();
    expect(screen.getByTestId("stats-total-spent").props.children).toBe(
      "$0.00"
    );
    expect(screen.queryByTestId("spending-over-time-chart")).toBeNull();
  });
});

describe("User Story 4.5 Task 1: Member balances card", () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  /** Alice uploaded a finalized $30 receipt; Bob claimed $10 of it. */
  const MEMBER_STATS = statsOf(
    [
      {
        ...receipt("r1", "2026-11-02T12:00:00", 3000),
        status: "finalized",
        createdBy: "u1",
      },
    ],
    {
      members: [
        { userId: "u1", displayName: "Alice" },
        { userId: "u2", displayName: "Bob" },
        { userId: "u3", displayName: "Cara" },
      ],
      items: [
        { id: "i1", receiptId: "r1", name: "Milk", amountCents: 1000 },
        { id: "i2", receiptId: "r1", name: "Eggs", amountCents: 2000 },
      ],
      claims: [
        { itemId: "i1", userId: "u2" },
        { itemId: "i2", userId: "u1" },
      ],
    }
  );

  it("US-4.5-T-1: shows one row per member with what they paid, what they owe, and who they owe", async () => {
    MOCK_LOAD_GROUP_LIST.mockResolvedValue(GROUPS);
    MOCK_LOAD_GROUP_STATS.mockResolvedValue(MEMBER_STATS);

    const screen = await render(<StatsScreen />);

    const card = await screen.findByTestId("member-balances-card");
    expect(within(card).getByText("Member balances")).toBeTruthy();

    const alice = screen.getByTestId("member-balance-u1");
    expect(within(alice).getByText("Alice")).toBeTruthy();
    expect(within(alice).getByText("$30.00")).toBeTruthy();
    expect(within(alice).getByText("All settled up")).toBeTruthy();

    const bob = screen.getByTestId("member-balance-u2");
    expect(within(bob).getByText("Bob")).toBeTruthy();
    expect(within(bob).getByText("$10.00")).toBeTruthy();
    expect(screen.getByTestId("member-debt-u2-u1")).toHaveTextContent(
      "→ Alice  $10.00"
    );

    const cara = screen.getByTestId("member-balance-u3");
    expect(within(cara).getAllByText("$0.00")).toHaveLength(2);
    expect(within(cara).getByText("All settled up")).toBeTruthy();
  });

  it("US-4.5-T-1: shows the selected group's members after switching groups", async () => {
    MOCK_LOAD_GROUP_LIST.mockResolvedValue(GROUPS);
    MOCK_LOAD_GROUP_STATS.mockImplementation(async (groupId) =>
      groupId === "g1"
        ? MEMBER_STATS
        : statsOf([receipt("r2", "2026-11-04T12:00:00", 500)], {
            members: [{ userId: "u7", displayName: "Dana" }],
          })
    );

    const screen = await render(<StatsScreen />);
    await screen.findByTestId("member-balance-u2");

    await fireEvent.press(screen.getByTestId("stats-group-g2"));

    expect(await screen.findByTestId("member-balance-u7")).toBeTruthy();
    expect(screen.queryByTestId("member-balance-u2")).toBeNull();
  });

  it("US-4.5-T-1: a group with no receipts shows No receipts yet on the member balances card", async () => {
    MOCK_LOAD_GROUP_LIST.mockResolvedValue(GROUPS);
    MOCK_LOAD_GROUP_STATS.mockResolvedValue(
      statsOf([], { members: [{ userId: "u1", displayName: "Alice" }] })
    );

    const screen = await render(<StatsScreen />);

    const card = await screen.findByTestId("member-balances-card");
    expect(within(card).getByText("No receipts yet.")).toBeTruthy();
    expect(screen.queryByTestId("member-balance-u1")).toBeNull();
  });

  it("US-4.5-T-1: hides the card and shows the error with a retry button when loading fails, then shows it after retrying", async () => {
    MOCK_LOAD_GROUP_LIST.mockResolvedValue(GROUPS);
    MOCK_LOAD_GROUP_STATS.mockResolvedValueOnce({
      status: "error",
      message: "Failed to read item_claims",
    }).mockResolvedValueOnce(MEMBER_STATS);

    const screen = await render(<StatsScreen />);

    expect(await screen.findByText("Failed to read item_claims")).toBeTruthy();
    expect(screen.queryByTestId("member-balances-card")).toBeNull();

    await fireEvent.press(screen.getByText("Try again"));

    expect(await screen.findByTestId("member-balance-u2")).toBeTruthy();
  });
});

describe("User Story 4.5 Task 2: Fair-share card", () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  /** Alice uploaded a finalized $30 receipt; Bob claimed $10, Alice $20. */
  const FAIR_RECEIPTS: StatsReceipt[] = [
    {
      ...receipt("r1", "2026-11-02T12:00:00", 3000),
      status: "finalized",
      createdBy: "u1",
    },
  ];
  const FAIR_PARTS: Partial<GroupStats> = {
    members: [
      { userId: "u1", displayName: "Alice" },
      { userId: "u2", displayName: "Bob" },
      { userId: "u3", displayName: "Cara" },
    ],
    items: [
      { id: "i1", receiptId: "r1", name: "Milk", amountCents: 1000 },
      { id: "i2", receiptId: "r1", name: "Eggs", amountCents: 2000 },
    ],
    claims: [
      { itemId: "i1", userId: "u2" },
      { itemId: "i2", userId: "u1" },
    ],
  };
  const FAIR_STATS = statsOf(FAIR_RECEIPTS, FAIR_PARTS);

  /**
   * Gives the fair-share chart a width so its bars are drawn.
   * @param screen Rendered Stats screen
   * @returns The chart element
   */
  async function layoutChart(
    screen: Awaited<ReturnType<typeof render>>
  ): Promise<ReturnType<typeof screen.getByTestId>> {
    const chart = await screen.findByTestId("fair-share-chart");
    await fireEvent(chart, "layout", {
      nativeEvent: { layout: { x: 0, y: 0, width: 300, height: 200 } },
    });
    return chart;
  }

  it("US-4.5-T-2: shows a Fair share graph labeled group members by percent 0-100 with a consumed and a paid bar per member", async () => {
    MOCK_LOAD_GROUP_LIST.mockResolvedValue(GROUPS);
    MOCK_LOAD_GROUP_STATS.mockResolvedValue(FAIR_STATS);

    const screen = await render(<StatsScreen />);

    const card = await screen.findByTestId("fair-share-card");
    expect(within(card).getByText("Fair share")).toBeTruthy();
    expect(within(card).getByText("group members")).toBeTruthy();
    expect(within(card).getByText("percent 0-100")).toBeTruthy();

    const chart = await layoutChart(screen);
    expect(chart.props.accessibilityLabel).toBe(
      "Percent of expenses consumed and paid: Alice consumed 67%, paid 100%; Bob consumed 33%, paid 0%; Cara consumed 0%, paid 0%"
    );

    await waitFor(() =>
      expect(screen.getByTestId("fair-share-consumed-u1")).toHaveTextContent(
        "consumed 67%"
      )
    );
    expect(screen.getByTestId("fair-share-paid-u1")).toHaveTextContent(
      "paid 100%"
    );
    expect(screen.getByTestId("fair-share-consumed-u2")).toHaveTextContent(
      "consumed 33%"
    );
    expect(screen.getByTestId("fair-share-paid-u2")).toHaveTextContent("paid 0%");
    expect(screen.getByTestId("fair-share-name-u3")).toHaveTextContent("Cara");
    expect(screen.getByTestId("fair-share-consumed-u3")).toHaveTextContent(
      "consumed 0%"
    );
  });

  it("US-4.5-T-2: the graph grows taller for a bigger group", async () => {
    MOCK_LOAD_GROUP_LIST.mockResolvedValue(GROUPS);
    MOCK_LOAD_GROUP_STATS.mockImplementation(async (groupId) =>
      groupId === "g1"
        ? FAIR_STATS
        : statsOf(FAIR_RECEIPTS, {
            ...FAIR_PARTS,
            members: [
              { userId: "u1", displayName: "Alice" },
              { userId: "u2", displayName: "Bob" },
              { userId: "u3", displayName: "Cara" },
              { userId: "u5", displayName: "Eve" },
              { userId: "u6", displayName: "Finn" },
              { userId: "u7", displayName: "Gus" },
            ],
          })
    );

    const screen = await render(<StatsScreen />);
    const small = StyleSheet.flatten(
      (await screen.findByTestId("fair-share-chart")).props.style
    ).height as number;

    await fireEvent.press(screen.getByTestId("stats-group-g2"));
    await layoutChart(screen);
    await waitFor(() =>
      expect(screen.getByTestId("fair-share-name-u7")).toBeTruthy()
    );
    const large = StyleSheet.flatten(
      screen.getByTestId("fair-share-chart").props.style
    ).height as number;

    expect(large).toBeGreaterThan(small);
    expect(screen.getByTestId("fair-share-paid-u7")).toHaveTextContent("paid 0%");
  });

  it("US-4.5-T-2: a group with no receipts shows No receipts yet on the fair-share card", async () => {
    MOCK_LOAD_GROUP_LIST.mockResolvedValue(GROUPS);
    MOCK_LOAD_GROUP_STATS.mockResolvedValue(
      statsOf([], { members: [{ userId: "u1", displayName: "Alice" }] })
    );

    const screen = await render(<StatsScreen />);

    const card = await screen.findByTestId("fair-share-card");
    expect(within(card).getByText("No receipts yet.")).toBeTruthy();
    expect(screen.queryByTestId("fair-share-chart")).toBeNull();
  });

  it("US-4.5-T-2: a group with only submitted receipts shows No finalized receipts yet", async () => {
    MOCK_LOAD_GROUP_LIST.mockResolvedValue(GROUPS);
    MOCK_LOAD_GROUP_STATS.mockResolvedValue(
      statsOf([receipt("r1", "2026-11-02T12:00:00", 1000)], {
        members: [{ userId: "u1", displayName: "Alice" }],
      })
    );

    const screen = await render(<StatsScreen />);

    const card = await screen.findByTestId("fair-share-card");
    expect(within(card).getByText("No finalized receipts yet.")).toBeTruthy();
    expect(screen.queryByTestId("fair-share-chart")).toBeNull();
  });

  it("US-4.5-T-2: hides the card while showing the error, then shows it after retrying", async () => {
    MOCK_LOAD_GROUP_LIST.mockResolvedValue(GROUPS);
    MOCK_LOAD_GROUP_STATS.mockResolvedValueOnce({
      status: "error",
      message: "Network down",
    }).mockResolvedValueOnce(FAIR_STATS);

    const screen = await render(<StatsScreen />);

    expect(await screen.findByText("Network down")).toBeTruthy();
    expect(screen.queryByTestId("fair-share-card")).toBeNull();

    await fireEvent.press(screen.getByText("Try again"));

    expect(await screen.findByTestId("fair-share-chart")).toBeTruthy();
  });
});

describe("User Story 4.1 Task 3: Category and store breakdown cards", () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  /**
   * Builds a posted receipt at a store, with an optional category.
   * @param id Receipt id
   * @param title Store name
   * @param totalCents Receipt total
   * @param category Spending category
   * @returns The receipt
   */
  function storeReceipt(
    id: string,
    title: string,
    totalCents: number,
    category?: StatsReceipt["category"]
  ): StatsReceipt {
    return { ...receipt(id, "2026-11-02T12:00:00", totalCents), title, category };
  }

  /** Receipts across categories and stores. */
  const BREAKDOWN_RECEIPTS = [
    storeReceipt("r1", "Safeway", 6000, "groceries"),
    storeReceipt("r2", "Costco", 3000, "groceries"),
    storeReceipt("r3", "Chipotle", 2500, "dining"),
    storeReceipt("r4", "safeway", 1000, "transportation"),
  ];

  it("US-4.1-T-3: shows a Spending by category pie chart with every category's percent and amount", async () => {
    MOCK_LOAD_GROUP_LIST.mockResolvedValue(GROUPS);
    MOCK_LOAD_GROUP_STATS.mockResolvedValue(statsOf(BREAKDOWN_RECEIPTS));

    const screen = await render(<StatsScreen />);
    const card = await screen.findByTestId("category-breakdown-card");

    expect(within(card).getByText("Spending by category")).toBeTruthy();
    expect(within(card).getByTestId("category-pie-chart").props.accessibilityLabel).toBe(
      "Percent of money spent by category: Groceries 72%, Dining 20%, Transportation 8%, Miscellaneous 0%"
    );
    expect(within(card).getByTestId("category-row-groceries")).toHaveTextContent(
      "Groceries72%$90.00"
    );
    expect(within(card).getByTestId("category-row-dining")).toHaveTextContent(
      "Dining20%$25.00"
    );
    expect(within(card).getByTestId("category-row-transportation")).toHaveTextContent(
      "Transportation8%$10.00"
    );
    expect(within(card).getByTestId("category-row-miscellaneous")).toHaveTextContent(
      "Miscellaneous0%$0.00"
    );
    expect(within(card).getByTestId("category-center-value")).toHaveTextContent(
      "$125.00"
    );
  });

  it("US-4.1-T-3: tapping a category shows its percent in the middle of the chart, and tapping again shows the total", async () => {
    MOCK_LOAD_GROUP_LIST.mockResolvedValue(GROUPS);
    MOCK_LOAD_GROUP_STATS.mockResolvedValue(statsOf(BREAKDOWN_RECEIPTS));

    const screen = await render(<StatsScreen />);
    const card = await screen.findByTestId("category-breakdown-card");

    await fireEvent.press(within(card).getByTestId("category-row-dining"));
    expect(within(card).getByTestId("category-center-value")).toHaveTextContent("20%");
    expect(within(card).getByTestId("category-center-label")).toHaveTextContent("Dining");

    await fireEvent.press(within(card).getByTestId("category-row-dining"));
    expect(within(card).getByTestId("category-center-label")).toHaveTextContent("Total");
  });

  it("US-4.1-T-3: shows a Spending by store chart with each store's total, highest first", async () => {
    MOCK_LOAD_GROUP_LIST.mockResolvedValue(GROUPS);
    MOCK_LOAD_GROUP_STATS.mockResolvedValue(statsOf(BREAKDOWN_RECEIPTS));

    const screen = await render(<StatsScreen />);
    const card = await screen.findByTestId("store-spending-card");

    expect(within(card).getByText("Spending by store")).toBeTruthy();
    const rows = within(card).getAllByTestId(/^store-row-/);
    expect(rows).toHaveLength(3);
    expect(rows[0]).toHaveTextContent("Safeway2 receipts$70.00");
    expect(rows[1]).toHaveTextContent("Costco1 receipt$30.00");
    expect(rows[2]).toHaveTextContent("Chipotle1 receipt$25.00");
  });

  it("US-4.1-T-3: shows the top 8 stores, and every store after pressing Show all", async () => {
    MOCK_LOAD_GROUP_LIST.mockResolvedValue(GROUPS);
    MOCK_LOAD_GROUP_STATS.mockResolvedValue(
      statsOf(
        Array.from({ length: 10 }, (_, i) =>
          storeReceipt(`r${i}`, `Store ${i + 1}`, (10 - i) * 1000)
        )
      )
    );

    const screen = await render(<StatsScreen />);
    const card = await screen.findByTestId("store-spending-card");

    expect(within(card).getAllByTestId(/^store-row-/)).toHaveLength(8);
    await fireEvent.press(within(card).getByText("Show all 10 stores"));

    const rows = within(card).getAllByTestId(/^store-row-/);
    expect(rows).toHaveLength(10);
    expect(rows[9]).toHaveTextContent("Store 101 receipt$10.00");

    await fireEvent.press(within(card).getByText("Show fewer"));
    expect(within(card).getAllByTestId(/^store-row-/)).toHaveLength(8);
  });

  it("US-4.1-T-3: a group with no receipts shows No receipts yet on both cards", async () => {
    MOCK_LOAD_GROUP_LIST.mockResolvedValue(GROUPS);
    MOCK_LOAD_GROUP_STATS.mockResolvedValue(statsOf([]));

    const screen = await render(<StatsScreen />);

    const categories = await screen.findByTestId("category-breakdown-card");
    expect(within(categories).getByText("No receipts yet.")).toBeTruthy();
    expect(screen.queryByTestId("category-pie-chart")).toBeNull();

    const stores = screen.getByTestId("store-spending-card");
    expect(within(stores).getByText("No receipts yet.")).toBeTruthy();
    expect(within(stores).queryAllByTestId(/^store-row-/)).toHaveLength(0);
  });
});
