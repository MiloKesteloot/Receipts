/* eslint-disable @typescript-eslint/naming-convention -- mirrors route, mock and Supabase export names */
/**
 * Sign-in screen tests for User Story 4.2 (Sign-on Bug Fixing): what the user
 * sees around "Continue with Apple" on iPhone, Android and web.
 */

import { afterEach, beforeEach, describe, expect, it, jest } from "@jest/globals";
import { act, fireEvent, render } from "@testing-library/react-native";
import { Platform } from "react-native";

import SignInScreen from "@/app/sign-in";
import type { AuthResult } from "@/lib/auth";

/** Apple sign-in action mock; each test sets what it resolves to. */
const MOCK_SIGN_IN_WITH_APPLE = jest.fn<() => Promise<AuthResult>>();

/** Google sign-in action mock. */
const MOCK_SIGN_IN_WITH_GOOGLE = jest.fn<() => Promise<AuthResult>>();

/** Email sign-in action mock. */
const MOCK_SIGN_IN_WITH_EMAIL = jest.fn<(email: string, password: string) => Promise<AuthResult>>();

jest.mock("@/lib/auth-provider", () => ({
  useAuth: () => ({
    session: null,
    isLoading: false,
    signInWithEmail: MOCK_SIGN_IN_WITH_EMAIL,
    signUpWithEmail: jest.fn(),
    signInWithGoogle: MOCK_SIGN_IN_WITH_GOOGLE,
    signInWithApple: MOCK_SIGN_IN_WITH_APPLE,
    updateDisplayName: jest.fn(),
    signOut: jest.fn(),
  }),
}));

jest.mock("@/lib/supabase", () => ({ SUPABASE: null, supabase: null }));
jest.mock("react-native-safe-area-context", () => ({
  useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
}));

/** Message the app shows when Apple is turned off in Supabase. */
const APPLE_OFF = "Apple sign-in isn't turned on yet. Sign in with email for now.";

/** Platform the tests started on, restored after each test. */
const ORIGINAL_OS = Platform.OS;

/**
 * Pretends the app is running on another platform.
 * @param os Platform to pretend to be
 */
function setPlatform(os: typeof Platform.OS): void {
  Object.defineProperty(Platform, "OS", { value: os, configurable: true, writable: true });
}

describe("SignInScreen: Continue with Apple", () => {
  beforeEach(() => {
    setPlatform("ios");
    MOCK_SIGN_IN_WITH_APPLE.mockReset();
    MOCK_SIGN_IN_WITH_GOOGLE.mockReset();
    MOCK_SIGN_IN_WITH_EMAIL.mockReset();
  });

  afterEach(() => {
    setPlatform(ORIGINAL_OS);
  });

  it("US-4.2-T-2: on iPhone, shows a clear message when Apple sign-in is turned off", async () => {
    MOCK_SIGN_IN_WITH_APPLE.mockResolvedValue({
      success: false,
      error: "PROVIDER_DISABLED",
      message: APPLE_OFF,
    });
    const { getByText, queryByText } = await render(<SignInScreen />);

    await act(async () => {
      fireEvent.press(getByText("Continue with Apple"));
    });

    expect(MOCK_SIGN_IN_WITH_APPLE).toHaveBeenCalledTimes(1);
    expect(getByText(APPLE_OFF)).toBeTruthy();
    expect(queryByText(/issuer/)).toBeNull();
  });

  it("US-4.2-T-2: on iPhone, a successful Apple sign-in shows no error", async () => {
    MOCK_SIGN_IN_WITH_APPLE.mockResolvedValue({ success: true, session: null });
    const { getByText, queryByText } = await render(<SignInScreen />);

    await act(async () => {
      fireEvent.press(getByText("Continue with Apple"));
    });

    expect(MOCK_SIGN_IN_WITH_APPLE).toHaveBeenCalledTimes(1);
    expect(queryByText(APPLE_OFF)).toBeNull();
  });

  it("US-4.2-T-2: closing Apple's sheet shows no error and stays on sign-in", async () => {
    MOCK_SIGN_IN_WITH_APPLE.mockResolvedValue({
      success: false,
      error: "CANCELLED",
      message: "Sign-in cancelled",
    });
    const { getByText, queryByText } = await render(<SignInScreen />);

    await act(async () => {
      fireEvent.press(getByText("Continue with Apple"));
    });

    expect(queryByText("Sign-in cancelled")).toBeNull();
    expect(getByText("Continue with Apple")).toBeTruthy();
    expect(getByText("Welcome back")).toBeTruthy();
  });

  it.each(["android", "web"] as const)(
    "US-4.2-T-2: on %s, hides Apple but keeps Google and email sign-in",
    async (os) => {
      setPlatform(os);
      MOCK_SIGN_IN_WITH_GOOGLE.mockResolvedValue({ success: true, session: null });
      MOCK_SIGN_IN_WITH_EMAIL.mockResolvedValue({ success: true, session: null });
      const { getByText, getByPlaceholderText, queryByText } = await render(<SignInScreen />);

      expect(queryByText("Continue with Apple")).toBeNull();

      await act(async () => {
        fireEvent.press(getByText("Continue with Google"));
      });
      expect(MOCK_SIGN_IN_WITH_GOOGLE).toHaveBeenCalledTimes(1);

      await act(async () => {
        fireEvent.changeText(getByPlaceholderText("Email"), "a@example.com");
        fireEvent.changeText(getByPlaceholderText("Password"), "secret123");
      });
      await act(async () => {
        fireEvent.press(getByText("Sign in"));
      });
      expect(MOCK_SIGN_IN_WITH_EMAIL).toHaveBeenCalledWith("a@example.com", "secret123");
    }
  );
});
