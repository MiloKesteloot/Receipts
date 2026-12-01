/* eslint-disable @typescript-eslint/naming-convention */
/**
 * User Story 4.3, Task 2: Delete Account UI on the Account screen behind
 * a confirmation modal, with loading state and error toast handling.
 */

import { beforeEach, describe, expect, it, jest } from "@jest/globals";
import { act, fireEvent, render, waitFor } from "@testing-library/react-native";

import AccountScreen from "@/app/(app)/account";
import { deleteAccount, type DeleteAccountResult } from "@/lib/account";

/** Mocked sign-out handler from AuthProvider. */
const mockSignOut = jest.fn(async () => ({ success: true, session: null }));

/** Mocked display-name update handler from AuthProvider. */
const mockUpdateDisplayName = jest.fn(async () => ({
  success: true,
  session: null,
}));

jest.mock("react-native-safe-area-context", () => ({
  useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
}));

jest.mock("@/lib/auth-provider", () => ({
  useAuth: () => ({
    session: {
      user: {
        id: "user-1",
        email: "alice@example.com",
        user_metadata: { full_name: "Alice" },
        app_metadata: { provider: "email" },
      },
    },
    signOut: mockSignOut,
    updateDisplayName: mockUpdateDisplayName,
  }),
}));

jest.mock("@/lib/account", () => ({
  deleteAccount: jest.fn(),
}));

/** Mocked deleteAccount service function. */
const MOCK_DELETE_ACCOUNT = deleteAccount as unknown as jest.Mock<
  () => Promise<DeleteAccountResult>
>;

/**
 * Returns a promise and manual resolve/reject handles for testing async busy states.
 * @returns Deferred promise object
 */
function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((res) => {
    resolve = res;
  });
  return { promise, resolve };
}

describe("AccountScreen delete account UI (US 4.3 Task 2)", () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it("US-4.3-T-2: renders a destructive Delete account button in the profile screen", async () => {
    const screen = await render(<AccountScreen />);

    expect(screen.getByText("Account")).toBeTruthy();
    expect(screen.getByText("Alice")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Sign out" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Delete account" })).toBeTruthy();
  });

  it("US-4.3-T-2: tapping Delete account opens confirmation modal with Cancel and Delete Account", async () => {
    const screen = await render(<AccountScreen />);

    await fireEvent.press(screen.getByRole("button", { name: "Delete account" }));

    expect(screen.getAllByText("Delete Account")).toHaveLength(2);
    expect(
      screen.getByText(
        "Are you sure you want to delete your account? Groups you own will be deleted, and this action cannot be undone."
      )
    ).toBeTruthy();
    expect(screen.getByRole("button", { name: "Cancel" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Delete Account" })).toBeTruthy();
  });

  it("US-4.3-T-2: cancelling the confirmation modal closes it without deleting or signing out", async () => {
    const screen = await render(<AccountScreen />);

    await fireEvent.press(screen.getByRole("button", { name: "Delete account" }));
    await fireEvent.press(screen.getByRole("button", { name: "Cancel" }));

    await waitFor(() => expect(screen.queryByText("Delete Account")).toBeNull());
    expect(MOCK_DELETE_ACCOUNT).not.toHaveBeenCalled();
    expect(mockSignOut).not.toHaveBeenCalled();
  });

  it("US-4.3-T-2: confirming deletion calls deleteAccount, shows busy state, and prevents duplicate submissions", async () => {
    const pending = deferred<DeleteAccountResult>();
    MOCK_DELETE_ACCOUNT.mockReturnValueOnce(pending.promise);

    const screen = await render(<AccountScreen />);
    await fireEvent.press(screen.getByRole("button", { name: "Delete account" }));

    const confirmButton = screen.getByRole("button", { name: "Delete Account" });
    await fireEvent.press(confirmButton);
    await fireEvent.press(confirmButton);

    expect(MOCK_DELETE_ACCOUNT).toHaveBeenCalledTimes(1);
    expect(
      screen.getByRole("button", { name: "Delete Account" }).props.accessibilityState
    ).toMatchObject({ disabled: true, busy: true });

    await act(async () => {
      pending.resolve({
        success: true,
        message: "Account deleted successfully",
      });
    });

    await waitFor(() => expect(screen.queryByText("Delete Account")).toBeNull());
  });

  it("US-4.3-T-2: displays an error toast and keeps user signed in when deleteAccount fails", async () => {
    MOCK_DELETE_ACCOUNT.mockResolvedValueOnce({
      success: false,
      error: "NETWORK_ERROR",
      message: "Could not delete account right now",
    });

    const screen = await render(<AccountScreen />);
    await fireEvent.press(screen.getByRole("button", { name: "Delete account" }));
    await fireEvent.press(screen.getByRole("button", { name: "Delete Account" }));

    expect(await screen.findByText("Could not delete account right now")).toBeTruthy();
    expect(mockSignOut).not.toHaveBeenCalled();
    expect(screen.getByText("alice@example.com")).toBeTruthy();
  });
});
