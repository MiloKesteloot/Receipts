/* eslint-disable @typescript-eslint/naming-convention */
/**
 * User Story 4.3, Task 2: past shares from deleted accounts display as
 * "Deleted user" on receipt claimant badges, final splits, and payment rows.
 */

import { beforeEach, describe, expect, it, jest } from "@jest/globals";
import { render, waitFor } from "@testing-library/react-native";
import { useLocalSearchParams } from "expo-router";

import * as receiptRoute from "@/app/(app)/(home)/receipts/[id]";
import { DELETED_USER_LABEL, guestClaimKey, type ItemClaim } from "@/lib/claims";
import { getPayments } from "@/lib/payments";

/** The receipt screen under test. */
const ReceiptScreen = receiptRoute.default;

/** Mock receipt row returned by fake Supabase client. */
let mockReceiptRow: Record<string, unknown> = {};

/** Claims returned by mocked getClaims. */
let mockActiveClaims: ItemClaim[] = [];

/** Receipt items returned by fake Supabase client. */
const MOCK_ITEMS = [
  { id: "pizza", receipt_id: "r1", name: "Shared Pizza", amount_cents: 2000 },
  { id: "soda", receipt_id: "r1", name: "Soda", amount_cents: 500 },
];

jest.mock("expo-router", () => ({
  router: {
    canGoBack: jest.fn(() => true),
    back: jest.fn(),
    replace: jest.fn(),
    push: jest.fn(),
  },
  useLocalSearchParams: jest.fn(),
}));

jest.mock("react-native-safe-area-context", () => ({
  useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
}));

jest.mock("@/lib/auth-provider", () => ({
  useAuth: () => ({ session: { user: { id: "current-user" } } }),
}));

jest.mock("@/lib/supabase", () => {
  const fakeClient = {
    auth: {
      getUser: jest.fn(async () => ({ data: { user: { id: "current-user" } } })),
    },
    from: jest.fn((table: string) => {
      if (table === "receipts") {
        return {
          select: jest.fn(() => ({
            eq: jest.fn(() => ({
              single: jest.fn(async () => ({ data: { ...mockReceiptRow }, error: null })),
            })),
          })),
        };
      }
      if (table === "receipt_items") {
        return {
          select: jest.fn(() => ({
            eq: jest.fn(() => ({
              order: jest.fn(async () => ({ data: MOCK_ITEMS, error: null })),
            })),
          })),
        };
      }
      return {};
    }),
  };
  return { SUPABASE: fakeClient, supabase: fakeClient };
});

jest.mock("@/lib/group-data", () => ({
  loadGroupDetail: jest.fn(async () => ({
    status: "ok",
    detail: {
      group: { id: "g1", name: "Apartment 402", invite_code: "APT402" },
      members: [
        { user_id: "current-user", display_name: "Bob", role: "owner" },
      ],
      receipts: [],
    },
  })),
}));

jest.mock("@/lib/guest-claim", () => {
  const actual = jest.requireActual<typeof import("@/lib/guest-claim")>("@/lib/guest-claim");
  return {
    ...actual,
    createGuestClaimToken: jest.fn(async () => "tok-r1"),
    formatClaimUrl: jest.fn((token: string) => `https://receipts.app/claim/${token}`),
  };
});

jest.mock("@/lib/claims", () => {
  const actual = jest.requireActual<typeof import("@/lib/claims")>("@/lib/claims");
  return {
    ...actual,
    getClaims: jest.fn(async () => ({ status: "ok" as const, claims: [...mockActiveClaims] })),
  };
});

jest.mock("@/lib/payments", () => ({
  getPayments: jest.fn(async () => ({ status: "ok" as const, payments: [] })),
  markSharePaid: jest.fn(),
  respondToPayment: jest.fn(),
}));

jest.mock("@/lib/pay-me", () => ({
  countNudgeable: jest.fn(() => 0),
  loadLastPayMe: jest.fn(async () => ({ status: "ok" as const, lastSentAt: null })),
  sendPayMe: jest.fn(),
}));

/** Mocked route params hook. */
const MOCK_PARAMS = useLocalSearchParams as unknown as jest.Mock<() => Record<string, string>>;

/** Mocked getPayments loader. */
const MOCK_GET_PAYMENTS = getPayments as unknown as jest.Mock<
  () => Promise<{ status: "ok"; payments: unknown[] }>
>;

describe("ReceiptScreen Deleted user attribution (US 4.3 Task 2)", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    MOCK_PARAMS.mockReturnValue({ id: "r1" });
    MOCK_GET_PAYMENTS.mockResolvedValue({ status: "ok", payments: [] });
  });

  it("US-4.3-T-2: displays Deleted user without guest suffix on shared items and preserves roommate split", async () => {
    const deletedKey = guestClaimKey(DELETED_USER_LABEL);
    mockReceiptRow = {
      id: "r1",
      title: "Pizza Night",
      total_cents: 2500,
      tax_cents: 0,
      tip_cents: 0,
      created_at: "2026-11-24T00:00:00Z",
      created_by: "current-user",
      group_id: "g1",
      status: "submitted",
    };
    mockActiveClaims = [
      { itemId: "pizza", userId: "current-user" },
      { itemId: "pizza", userId: deletedKey, guestName: DELETED_USER_LABEL },
      { itemId: "soda", userId: "removed-member-uuid" },
    ];

    const screen = await render(<ReceiptScreen />);

    await waitFor(() => expect(screen.getByText("Pizza Night")).toBeTruthy());

    // Anonymized deleted user displays as "Deleted user $10.00" (no "(Guest)")
    expect(screen.getByText("Deleted user $10.00")).toBeTruthy();
    expect(screen.getByText("You $10.00")).toBeTruthy();
    expect(screen.queryByText(/Deleted user \(Guest\)/)).toBeNull();

    // Missing member id after group load also resolves to "Deleted user"
    expect(screen.getByText("Deleted user")).toBeTruthy();
  });

  it("US-4.3-T-2: finalized split and payments cards show Deleted user with accurate balances", async () => {
    const deletedKey = guestClaimKey(DELETED_USER_LABEL);
    mockReceiptRow = {
      id: "r1",
      title: "Finalized Dinner",
      total_cents: 2500,
      tax_cents: 0,
      tip_cents: 0,
      created_at: "2026-11-24T00:00:00Z",
      created_by: "current-user",
      group_id: "g1",
      status: "finalized",
    };
    mockActiveClaims = [
      { itemId: "pizza", userId: "current-user" },
      { itemId: "pizza", userId: deletedKey, guestName: DELETED_USER_LABEL },
      { itemId: "soda", userId: deletedKey, guestName: DELETED_USER_LABEL },
    ];

    const screen = await render(<ReceiptScreen />);

    await waitFor(() => expect(screen.getByTestId("final-split-card")).toBeTruthy());
    expect(screen.getByTestId("payments-card")).toBeTruthy();
    expect(screen.getByLabelText("Deleted user owes $15.00")).toBeTruthy();
    expect(screen.getByLabelText("Deleted user: Not paid yet")).toBeTruthy();
    expect(screen.queryByText(/Deleted user \(Guest\)/)).toBeNull();
  });
});
