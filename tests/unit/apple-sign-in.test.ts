/// <reference types="node" />
import assert from "node:assert/strict";
import test, { beforeEach, describe } from "node:test";
import type { Session } from "@supabase/supabase-js";

import {
  signInWithAppleNative,
  toAuthFailure,
  type AuthClient,
  type CheckOAuthProvider,
  type RequestAppleCredential,
} from "../../src/lib/auth";

/**
 * A signed-in session as Supabase would return it (only the fields we read).
 */
const SESSION = { user: { id: "user-1", email: "a@privaterelay.appleid.com" } } as unknown as Session;

/**
 * Message shown when Apple is turned off in Supabase.
 */
const APPLE_OFF = "Apple sign-in isn't turned on yet. Sign in with email for now.";

/**
 * What Supabase returns when Apple's token arrives but Apple is turned off.
 */
const PROVIDER_DISABLED_ERROR = Object.assign(
  new Error('Provider (issuer "https://appleid.apple.com") is not enabled'),
  { code: "provider_disabled", status: 400 }
);

describe("User Story 4.2: Sign in with Apple (iPhone)", () => {
  let calls: string[];
  let sheetOpened: number;
  let tokenError: Error | null;
  let client: AuthClient;

  /**
   * Fake Apple sheet that counts how often it was shown.
   * @returns Apple's credential
   */
  const requestCredential: RequestAppleCredential = async () => {
    sheetOpened += 1;
    return { identityToken: "apple-jwt", fullName: { givenName: "Ada", familyName: "Lovelace" } };
  };

  beforeEach(() => {
    calls = [];
    sheetOpened = 0;
    tokenError = null;
    client = {
      signInWithIdToken: async (args: { provider: string; token: string }) => {
        calls.push(`signInWithIdToken:${args.provider}:${args.token}`);
        return tokenError
          ? { data: { session: null, user: null }, error: tokenError }
          : { data: { session: SESSION, user: SESSION.user }, error: null };
      },
      updateUser: async () => {
        calls.push("updateUser");
        return { data: { user: SESSION.user }, error: null };
      },
    } as unknown as AuthClient;
  });

  test("US-4.2-T-2: shows a clear message and no Apple sheet when Apple is turned off", async () => {
    const asked: string[] = [];
    const checkProvider: CheckOAuthProvider = async (provider) => {
      asked.push(provider);
      return false;
    };

    const result = await signInWithAppleNative(client, requestCredential, checkProvider);

    assert.deepEqual(result, { success: false, error: "PROVIDER_DISABLED", message: APPLE_OFF });
    assert.deepEqual(asked, ["apple"]);
    assert.equal(sheetOpened, 0);
    assert.deepEqual(calls, []);
  });

  test("US-4.2-T-2: opens Apple's sheet and signs in when Apple is turned on", async () => {
    const result = await signInWithAppleNative(client, requestCredential, async () => true);

    assert.deepEqual(result, { success: true, session: SESSION });
    assert.equal(sheetOpened, 1);
    assert.deepEqual(calls, ["signInWithIdToken:apple:apple-jwt", "updateUser"]);
  });

  test("US-4.2-T-2: still opens Apple's sheet when the provider check can't tell or fails", async () => {
    const checks: CheckOAuthProvider[] = [
      async () => null,
      async () => {
        throw new Error("offline");
      },
    ];
    for (const checkProvider of checks) {
      const result = await signInWithAppleNative(client, requestCredential, checkProvider);
      assert.equal(result.success, true);
    }
    assert.equal(sheetOpened, 2);
  });

  test("US-4.2-T-2: turns Supabase's provider_disabled error into a clear message", async () => {
    tokenError = PROVIDER_DISABLED_ERROR;

    const result = await signInWithAppleNative(client, requestCredential, async () => null);

    assert.equal(result.success, false);
    if (!result.success) {
      assert.equal(result.error, "PROVIDER_DISABLED");
      assert.match(result.message, /isn't turned on yet/);
      assert.doesNotMatch(result.message, /issuer/);
    }
    assert.equal(toAuthFailure(PROVIDER_DISABLED_ERROR).error, "PROVIDER_DISABLED");
  });

  test("US-4.2-T-2: closing Apple's sheet is a quiet cancel, not an error", async () => {
    const result = await signInWithAppleNative(
      client,
      async () => {
        throw Object.assign(new Error("The user canceled"), { code: "ERR_REQUEST_CANCELED" });
      },
      async () => true
    );

    assert.deepEqual(result, { success: false, error: "CANCELLED", message: "Sign-in cancelled" });
    assert.deepEqual(calls, []);
  });
});
