import type { AuthChangeEvent, Provider, Session, SupabaseClient } from "@supabase/supabase-js";

/**
 * The parts of `supabase.auth` this app uses. Kept narrow so tests can pass a fake.
 */
export type AuthClient = Pick<
  SupabaseClient["auth"],
  | "onAuthStateChange"
  | "signInWithPassword"
  | "signUp"
  | "signInWithOAuth"
  | "signInWithIdToken"
  | "exchangeCodeForSession"
  | "setSession"
  | "updateUser"
  | "resetPasswordForEmail"
  | "signOut"
>;

export type AuthErrorCode =
  | "NOT_CONFIGURED"
  | "INVALID_EMAIL"
  | "INVALID_PASSWORD"
  | "INVALID_CREDENTIALS"
  | "EMAIL_NOT_CONFIRMED"
  | "USER_EXISTS"
  | "CANCELLED"
  | "PROVIDER_DISABLED"
  | "AUTH_ERROR";

export type AuthResult =
  | {
      success: true;
      // Null after sign-up when the project requires email confirmation first.
      session: Session | null;
      message?: string;
    }
  | {
      success: false;
      error: AuthErrorCode;
      message: string;
    };

export type AuthFailure = Extract<AuthResult, { success: false }>;

export type OAuthProvider = Extract<Provider, "google" | "apple">;

export type EmailMode = "sign-in" | "sign-up";

/**
 * Asks whether a provider is turned on in the Supabase project.
 * Resolves null when that can't be told (offline, server error).
 */
export type CheckOAuthProvider = (provider: OAuthProvider) => Promise<boolean | null>;

/**
 * The parts of `fetch` the provider check uses. Kept narrow so tests can pass a fake.
 */
export type FetchLike = (
  url: string,
  init: { headers: Record<string, string> }
) => Promise<{ ok: boolean; json: () => Promise<unknown> }>;

/**
 * Opens the provider's sign-in page and resolves once it redirects back
 * (`WebBrowser.openAuthSessionAsync` in the app).
 */
export type OpenAuthSession = (
  url: string,
  redirectUrl: string
) => Promise<{ type: string; url?: string }>;

/**
 * Shows the native Sign in with Apple sheet (`AppleAuthentication.signInAsync` in the app).
 */
export type RequestAppleCredential = () => Promise<{
  identityToken: string | null;
  fullName?: { givenName?: string | null; familyName?: string | null } | null;
}>;

export type AuthCallback =
  | { kind: "code"; code: string }
  | { kind: "tokens"; accessToken: string; refreshToken: string }
  | { kind: "error"; message: string };

/**
 * Supabase's default minimum password length.
 */
export const MIN_PASSWORD_LENGTH = 6;

/**
 * Loose email shape check; Supabase does the real validation.
 */
const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/**
 * Returned by every action when `.env` has no Supabase keys.
 */
const NOT_CONFIGURED: AuthFailure = {
  success: false,
  error: "NOT_CONFIGURED",
  message: "Add your Supabase URL and key to .env",
};

/**
 * Display names for providers, used in messages.
 */
const PROVIDER_LABELS: Record<OAuthProvider, string> = {
  google: "Google",
  apple: "Apple",
};

/**
 * Failure for a provider that is turned off in the Supabase project.
 * @param provider Provider that is off, or undefined when Supabase didn't say
 * @returns Failure result
 */
function providerDisabled(provider?: OAuthProvider): AuthFailure {
  const method = provider ? `${PROVIDER_LABELS[provider]} sign-in` : "This sign-in method";
  return {
    success: false,
    error: "PROVIDER_DISABLED",
    message: `${method} isn't turned on yet. Sign in with email for now.`,
  };
}

/**
 * Whether there is a signed-in user. Drives the route guards.
 * @param session Current session, if any
 * @returns True when signed in
 */
export function isSignedIn(session: Session | null | undefined): boolean {
  return Boolean(session?.user);
}

/**
 * Checks the email/password form before contacting Supabase.
 * @param email Email as typed
 * @param password Password as typed
 * @param mode Signing in or creating an account
 * @returns A failure to show, or null when the input looks valid
 */
export function validateCredentials(
  email: string,
  password: string,
  mode: EmailMode
): AuthFailure | null {
  if (!EMAIL_PATTERN.test(email.trim())) {
    return {
      success: false,
      error: "INVALID_EMAIL",
      message: "Enter a valid email address",
    };
  }
  if (!password) {
    return {
      success: false,
      error: "INVALID_PASSWORD",
      message: "Enter your password",
    };
  }
  if (mode === "sign-up" && password.length < MIN_PASSWORD_LENGTH) {
    return {
      success: false,
      error: "INVALID_PASSWORD",
      message: `Password must be at least ${MIN_PASSWORD_LENGTH} characters`,
    };
  }
  return null;
}

/**
 * Turns a Supabase (or unexpected) error into a message for the user.
 * @param error Error thrown or returned by Supabase
 * @returns Failure result
 */
export function toAuthFailure(error: unknown): AuthFailure {
  const { code, message } =
    typeof error === "object" && error !== null
      ? (error as { code?: unknown; message?: unknown })
      : {};
  switch (code) {
    case "invalid_credentials":
      return {
        success: false,
        error: "INVALID_CREDENTIALS",
        message: "Incorrect email or password",
      };
    case "email_not_confirmed":
      return {
        success: false,
        error: "EMAIL_NOT_CONFIRMED",
        message: "Confirm your email, then sign in",
      };
    case "user_already_exists":
    case "email_exists":
      return {
        success: false,
        error: "USER_EXISTS",
        message: "An account with that email already exists",
      };
    case "weak_password":
      return {
        success: false,
        error: "INVALID_PASSWORD",
        message: "Choose a stronger password",
      };
    case "same_password":
      return {
        success: false,
        error: "INVALID_PASSWORD",
        message: "Choose a password different from your old one",
      };
    case "over_email_send_rate_limit":
      return {
        success: false,
        error: "AUTH_ERROR",
        message: "Too many emails sent. Wait a few minutes and try again",
      };
  }
  // OAuth says "provider is not enabled"; an ID token (Apple's native sheet)
  // gets code `provider_disabled` with "Provider (issuer …) is not enabled".
  if (
    code === "provider_disabled" ||
    (typeof message === "string" && /provider is not enabled/i.test(message))
  ) {
    return providerDisabled();
  }
  return {
    success: false,
    error: "AUTH_ERROR",
    message:
      typeof message === "string" && message
        ? message
        : "Something went wrong. Please try again.",
  };
}

/**
 * Signs in with an existing email/password account.
 * @param client Supabase auth client
 * @param email Email address
 * @param password Password
 * @returns Result with the new session
 */
export async function signInWithEmail(
  client: AuthClient | null,
  email: string,
  password: string
): Promise<AuthResult> {
  if (!client) return NOT_CONFIGURED;
  const invalid = validateCredentials(email, password, "sign-in");
  if (invalid) return invalid;

  try {
    const { data, error } = await client.signInWithPassword({
      email: email.trim(),
      password,
    });
    if (error) return toAuthFailure(error);
    return { success: true, session: data.session };
  } catch (error) {
    return toAuthFailure(error);
  }
}

/**
 * Creates an email/password account.
 * @param client Supabase auth client
 * @param email Email address
 * @param password Password
 * @param emailRedirectTo Where the confirmation email link should open
 * @returns Result; session is null when the email must be confirmed first
 */
/**
 * Create a new account with email and password.
 * Supabase sends a confirmation link to {@link emailRedirectTo} unless
 * email confirmations are disabled.
 * @param client Supabase auth client
 * @param email User email address
 * @param password User password
 * @param emailRedirectTo Optional confirmation redirect URL
 * @param displayName Optional display name stored in user metadata
 * @returns Auth result with session (null if email confirmation is required)
 */
export async function signUpWithEmail(
  client: AuthClient | null,
  email: string,
  password: string,
  emailRedirectTo?: string,
  displayName?: string
): Promise<AuthResult> {
  if (!client) return NOT_CONFIGURED;
  const invalid = validateCredentials(email, password, "sign-up");
  if (invalid) return invalid;

  const trimmedName = displayName?.trim();
  const signUpOptions: {
    emailRedirectTo?: string;
    // eslint-disable-next-line @typescript-eslint/naming-convention -- Supabase user_metadata key
    data?: { full_name: string; name: string };
  } = {};
  if (emailRedirectTo) signUpOptions.emailRedirectTo = emailRedirectTo;
  if (trimmedName) {
    // eslint-disable-next-line @typescript-eslint/naming-convention -- Supabase user_metadata key
    signUpOptions.data = { full_name: trimmedName, name: trimmedName };
  }
  const options =
    Object.keys(signUpOptions).length > 0 ? signUpOptions : undefined;

  try {
    const { data, error } = await client.signUp({
      email: email.trim(),
      password,
      options,
    });
    if (error) return toAuthFailure(error);
    if (!data.session) {
      return {
        success: true,
        session: null,
        message: "Check your email to confirm your account",
      };
    }
    return { success: true, session: data.session };
  } catch (error) {
    return toAuthFailure(error);
  }
}

/**
 * Reads the result of an OAuth redirect. PKCE returns `?code=`; the implicit
 * flow returns tokens in the `#` fragment; failures return `error_description`.
 * @param url URL the provider redirected back to
 * @returns What the URL carried, or null if it is not an auth callback
 */
export function parseAuthCallbackUrl(url: string): AuthCallback | null {
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    return null;
  }
  const params = new URLSearchParams(parsed.search);
  new URLSearchParams(parsed.hash.replace(/^#/, "")).forEach((value, key) => {
    params.set(key, value);
  });

  const errorMessage = params.get("error_description") ?? params.get("error");
  if (errorMessage) return { kind: "error", message: errorMessage };

  const code = params.get("code");
  if (code) return { kind: "code", code };

  const accessToken = params.get("access_token");
  const refreshToken = params.get("refresh_token");
  if (accessToken && refreshToken) {
    return { kind: "tokens", accessToken, refreshToken };
  }
  return null;
}

/**
 * Finishes an OAuth sign-in from the URL the provider redirected back to.
 * @param client Supabase auth client
 * @param url Redirect URL
 * @returns Result with the new session
 */
export async function completeOAuthRedirect(
  client: AuthClient | null,
  url: string
): Promise<AuthResult> {
  if (!client) return NOT_CONFIGURED;
  const callback = parseAuthCallbackUrl(url);
  if (!callback) {
    return {
      success: false,
      error: "AUTH_ERROR",
      message: "Sign-in did not return a session",
    };
  }
  if (callback.kind === "error") {
    return { success: false, error: "AUTH_ERROR", message: callback.message };
  }

  // A code can only be exchanged once. On Android the same redirect can reach
  // both the OAuth flow and the deep-link listener, so share one attempt.
  if (callback.kind === "code") {
    const pending = PENDING_EXCHANGES.get(callback.code);
    if (pending) return pending;
    const attempt = exchangeCode(client, callback.code).finally(() =>
      PENDING_EXCHANGES.delete(callback.code)
    );
    PENDING_EXCHANGES.set(callback.code, attempt);
    return attempt;
  }

  try {
    const { data, error } = await client.setSession({
      // eslint-disable-next-line @typescript-eslint/naming-convention
      access_token: callback.accessToken,
      // eslint-disable-next-line @typescript-eslint/naming-convention
      refresh_token: callback.refreshToken,
    });
    if (error) return toAuthFailure(error);
    return { success: true, session: data.session };
  } catch (error) {
    return toAuthFailure(error);
  }
}

/**
 * Code exchanges still in flight, keyed by code.
 */
const PENDING_EXCHANGES = new Map<string, Promise<AuthResult>>();

/**
 * Trades a PKCE code for a session.
 * @param client Supabase auth client
 * @param code Code from the redirect URL
 * @returns Result with the new session
 */
async function exchangeCode(client: AuthClient, code: string): Promise<AuthResult> {
  try {
    const { data, error } = await client.exchangeCodeForSession(code);
    if (error) return toAuthFailure(error);
    return { success: true, session: data.session };
  } catch (error) {
    return toAuthFailure(error);
  }
}

/**
 * Reads whether a provider is on from Supabase's `GET /auth/v1/settings` body.
 * @param settings Parsed response body
 * @param provider "google" or "apple"
 * @returns True or false, or null when the body isn't the expected shape
 */
export function isOAuthProviderEnabled(
  settings: unknown,
  provider: OAuthProvider
): boolean | null {
  const external = (settings as { external?: unknown } | null)?.external;
  if (typeof external !== "object" || external === null) return null;
  const enabled = (external as Record<string, unknown>)[provider];
  return typeof enabled === "boolean" ? enabled : null;
}

/**
 * Asks the Supabase project whether a provider is turned on.
 * @param fetchImpl `fetch`, or a fake in tests
 * @param supabaseUrl Project URL
 * @param apiKey Publishable key
 * @param provider "google" or "apple"
 * @returns True or false, or null when the answer couldn't be read
 */
export async function fetchOAuthProviderEnabled(
  fetchImpl: FetchLike,
  supabaseUrl: string,
  apiKey: string,
  provider: OAuthProvider
): Promise<boolean | null> {
  try {
    const response = await fetchImpl(`${supabaseUrl.replace(/\/+$/, "")}/auth/v1/settings`, {
      headers: { apikey: apiKey },
    });
    if (!response.ok) return null;
    return isOAuthProviderEnabled(await response.json(), provider);
  } catch {
    return null;
  }
}

/**
 * Runs an optional provider check. Only a clear "no" counts: when the check is
 * missing, can't tell, or throws, sign-in goes ahead.
 * @param checkProvider Check that the provider is turned on, if any
 * @param provider "google" or "apple"
 * @returns True only when Supabase says the provider is off
 */
async function isTurnedOff(
  checkProvider: CheckOAuthProvider | undefined,
  provider: OAuthProvider
): Promise<boolean> {
  if (!checkProvider) return false;
  try {
    return (await checkProvider(provider)) === false;
  } catch {
    return false;
  }
}

/**
 * Signs in through the provider's web page (Google everywhere, Apple off iOS).
 * `signInWithOAuth` only builds a URL, so a provider that is turned off would
 * otherwise show up as a raw error page in the browser; `checkProvider` catches
 * that first.
 * @param client Supabase auth client
 * @param provider "google" or "apple"
 * @param redirectUrl Deep link back into the app; must be allow-listed in Supabase
 * @param openAuthSession Opens the browser and waits for the redirect
 * @param checkProvider Optional check that the provider is turned on; only a
 *   clear "no" stops sign-in
 * @returns Result with the new session
 */
export async function signInWithOAuthProvider(
  client: AuthClient | null,
  provider: OAuthProvider,
  redirectUrl: string,
  openAuthSession: OpenAuthSession,
  checkProvider?: CheckOAuthProvider
): Promise<AuthResult> {
  if (!client) return NOT_CONFIGURED;
  if (await isTurnedOff(checkProvider, provider)) return providerDisabled(provider);

  try {
    const { data, error } = await client.signInWithOAuth({
      provider,
      options: { redirectTo: redirectUrl, skipBrowserRedirect: true },
    });
    if (error) return toAuthFailure(error);
    if (!data.url) {
      return {
        success: false,
        error: "AUTH_ERROR",
        message: "Could not start sign-in",
      };
    }

    const result = await openAuthSession(data.url, redirectUrl);
    if (result.type !== "success" || !result.url) {
      return { success: false, error: "CANCELLED", message: "Sign-in cancelled" };
    }
    return completeOAuthRedirect(client, result.url);
  } catch (error) {
    return toAuthFailure(error);
  }
}

/**
 * Signs in with the native Sign in with Apple sheet (iOS).
 * @param client Supabase auth client
 * @param requestCredential Shows the Apple sheet and returns its credential
 * @param checkProvider Optional check that Apple is turned on, so the user
 *   isn't sent through Face ID only to be refused; only a clear "no" stops sign-in
 * @returns Result with the new session
 */
export async function signInWithAppleNative(
  client: AuthClient | null,
  requestCredential: RequestAppleCredential,
  checkProvider?: CheckOAuthProvider
): Promise<AuthResult> {
  if (!client) return NOT_CONFIGURED;
  if (await isTurnedOff(checkProvider, "apple")) return providerDisabled("apple");

  let credential: Awaited<ReturnType<RequestAppleCredential>>;
  try {
    credential = await requestCredential();
  } catch (error) {
    if ((error as { code?: string } | null)?.code === "ERR_REQUEST_CANCELED") {
      return { success: false, error: "CANCELLED", message: "Sign-in cancelled" };
    }
    return toAuthFailure(error);
  }
  if (!credential.identityToken) {
    return {
      success: false,
      error: "AUTH_ERROR",
      message: "Apple did not return an identity token",
    };
  }

  try {
    const { data, error } = await client.signInWithIdToken({
      provider: "apple",
      token: credential.identityToken,
    });
    if (error) return toAuthFailure(error);

    // Apple only shares the name on the first sign-in, and never inside the
    // token, so save it to the account ourselves.
    const fullName = [credential.fullName?.givenName, credential.fullName?.familyName]
      .filter(Boolean)
      .join(" ");
    if (fullName) {
      // eslint-disable-next-line @typescript-eslint/naming-convention
      await client.updateUser({ data: { full_name: fullName } });
    }
    return { success: true, session: data.session };
  } catch (error) {
    return toAuthFailure(error);
  }
}

/**
 * Maximum allowed display name length.
 */
export const MAX_DISPLAY_NAME_LENGTH = 50;

/**
 * Updates the signed-in user's display name in Supabase auth metadata, which
 * also synchronizes `public.profiles.display_name` via the database trigger.
 * @param client Supabase auth client
 * @param displayName New display name
 * @returns Result indicating whether the update succeeded
 */
export async function updateDisplayName(
  client: AuthClient | null,
  displayName: string
): Promise<AuthResult> {
  if (!client) return NOT_CONFIGURED;
  const trimmed = displayName.trim();
  if (!trimmed) {
    return {
      success: false,
      error: "AUTH_ERROR",
      message: "Enter a display name",
    };
  }
  if (Array.from(trimmed).length > MAX_DISPLAY_NAME_LENGTH) {
    return {
      success: false,
      error: "AUTH_ERROR",
      message: `Display name must be ${MAX_DISPLAY_NAME_LENGTH} characters or fewer`,
    };
  }
  try {
    const { data, error } = await client.updateUser({
      // eslint-disable-next-line @typescript-eslint/naming-convention -- Supabase user_metadata keys
      data: { full_name: trimmed, name: trimmed },
    });
    if (error) return toAuthFailure(error);
    const savedName =
      (data.user?.user_metadata?.full_name as string | undefined) ?? trimmed;
    return {
      success: true,
      session: null,
      message: `Display name updated to ${savedName}`,
    };
  } catch (error) {
    return toAuthFailure(error);
  }
}

/**
 * Signs out and clears the stored session.
 * @param client Supabase auth client
 * @returns Result with a null session
 */
export async function signOut(client: AuthClient | null): Promise<AuthResult> {
  if (!client) return NOT_CONFIGURED;
  try {
    const { error } = await client.signOut();
    if (error) return toAuthFailure(error);
    return { success: true, session: null };
  } catch (error) {
    return toAuthFailure(error);
  }
}

/**
 * Shown after a reset email is requested. It never says whether an account
 * exists, and reminds the user that the PKCE link only works on this device.
 */
export const RESET_EMAIL_SENT_MESSAGE =
  "If there's an account for that email, we sent a link to reset your password. Open it on this device.";

/**
 * Emails a password reset link (US 4.10). Opening the link signs the user in
 * for the reset and Supabase reports a `PASSWORD_RECOVERY` event.
 * @param client Supabase auth client
 * @param email Email address as typed
 * @param redirectTo Deep link the email link opens; must be allow-listed in Supabase
 * @returns Result with a check-your-email message
 */
export async function requestPasswordReset(
  client: AuthClient | null,
  email: string,
  redirectTo: string
): Promise<AuthResult> {
  if (!client) return NOT_CONFIGURED;
  if (!EMAIL_PATTERN.test(email.trim())) {
    return {
      success: false,
      error: "INVALID_EMAIL",
      message: "Enter a valid email address",
    };
  }
  try {
    const { error } = await client.resetPasswordForEmail(email.trim(), { redirectTo });
    if (error) return toAuthFailure(error);
    return { success: true, session: null, message: RESET_EMAIL_SENT_MESSAGE };
  } catch (error) {
    return toAuthFailure(error);
  }
}

/**
 * Checks a new password and its confirmation before contacting Supabase.
 * @param password New password as typed
 * @param confirmation The same password typed again
 * @returns A failure to show, or null when the input looks valid
 */
export function validateNewPassword(password: string, confirmation: string): AuthFailure | null {
  if (!password) {
    return { success: false, error: "INVALID_PASSWORD", message: "Enter a new password" };
  }
  if (password.length < MIN_PASSWORD_LENGTH) {
    return {
      success: false,
      error: "INVALID_PASSWORD",
      message: `Password must be at least ${MIN_PASSWORD_LENGTH} characters`,
    };
  }
  if (password !== confirmation) {
    return { success: false, error: "INVALID_PASSWORD", message: "Passwords don't match" };
  }
  return null;
}

/**
 * Sets a new password for the signed-in user (after opening a reset link).
 * @param client Supabase auth client
 * @param password New password
 * @param confirmation The same password typed again
 * @returns Result; success means the new password is saved
 */
export async function updatePassword(
  client: AuthClient | null,
  password: string,
  confirmation: string
): Promise<AuthResult> {
  if (!client) return NOT_CONFIGURED;
  const invalid = validateNewPassword(password, confirmation);
  if (invalid) return invalid;
  try {
    const { error } = await client.updateUser({ password });
    if (error) return toAuthFailure(error);
    return { success: true, session: null, message: "Password updated" };
  } catch (error) {
    return toAuthFailure(error);
  }
}

/**
 * Whether an auth event means a password reset link was just opened.
 * @param event Supabase auth event
 * @returns True for `PASSWORD_RECOVERY`
 */
export function isPasswordRecovery(event: AuthChangeEvent | null | undefined): boolean {
  return event === "PASSWORD_RECOVERY";
}

/** Which top-level routes are open. */
export type AuthRouteGuards = { app: boolean; signIn: boolean; resetPassword: boolean };

/**
 * Decides which top-level routes the root layout allows. While a reset link
 * is being used the user is signed in, but only the new-password screen is
 * open until they save a password or cancel.
 * @param signedIn Whether there is a session
 * @param recoveringPassword Whether a reset link was opened and not finished
 * @returns Guards for the app, sign-in, and reset-password routes
 */
export function authRouteGuards(signedIn: boolean, recoveringPassword: boolean): AuthRouteGuards {
  return {
    app: signedIn && !recoveringPassword,
    signIn: !signedIn,
    resetPassword: signedIn && recoveringPassword,
  };
}

/**
 * Calls `onChange` with the current session now and whenever it changes
 * (sign-in, sign-out, token refresh, password recovery).
 * @param client Supabase auth client
 * @param onChange Receives the latest session and the Supabase event (none
 *   when Supabase isn't configured)
 * @returns Function that stops listening
 */
export function watchSession(
  client: AuthClient | null,
  onChange: (session: Session | null, event?: AuthChangeEvent) => void
): () => void {
  if (!client) {
    onChange(null);
    return () => {};
  }
  // Supabase fires INITIAL_SESSION straight away with the stored session.
  const { data } = client.onAuthStateChange((event, session) => {
    onChange(session, event);
  });
  return () => data.subscription.unsubscribe();
}
