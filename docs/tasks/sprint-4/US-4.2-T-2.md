---
id: US-4.2-T-2
story: US-4.2
sprint: 4
assignee: Neko
estimate_hours: 4
---

# Make Apple sign-in work on iPhone and explain when it is turned off

## Description
Serves User Story 4.2 (Sign-on Bug Fixing): "As a user, I want the app to function as expected so that my experience using the app isn't blocked by failures." The "Continue with Apple" button never worked, because the Apple provider was never turned on in the Supabase project. On iPhone the app shows Apple's native sheet, so the user got through Face ID and then saw Supabase's raw error: `Provider (issuer "https://appleid.apple.com") is not enabled`. The T-1 check for "provider is not enabled" does not match this message, and the native flow never ran the provider check. On Android and web the button opens Apple's web sign-in, which needs an Apple Developer Program membership, a Services ID and a signing key. The team has none of these. Without a paid account, Sign in with Apple can only work through Expo Go on iPhone, because Expo Go already has Apple's permission to use it. This task turns Apple on in Supabase for Expo Go, checks that it is on before showing the native sheet, maps Supabase's `provider_disabled` error to a clear message, and shows the Apple button only on iOS. Apple's web sign-in on Android and web, and Apple sign-in in a development or store build, are out of scope until the team has a paid Apple Developer account.

## Specs
- `toAuthFailure` in `src/lib/auth.ts` maps any error whose `code` is `"provider_disabled"` to `PROVIDER_DISABLED` with the provider-neutral message "This sign-in method isn't turned on yet. Sign in with email for now." The existing "provider is not enabled" message match stays.
- `signInWithAppleNative(client, requestCredential, checkProvider?)` takes the same optional `CheckOAuthProvider` as `signInWithOAuthProvider`:
  - When it resolves `false`, the function returns `{ success: false, error: "PROVIDER_DISABLED", message: "Apple sign-in isn't turned on yet. Sign in with email for now." }` and does not call `requestCredential`, so Apple's sheet never opens.
  - When it resolves `true` or `null`, or throws, sign-in continues as before.
- `AuthProvider` (`src/lib/auth-provider.tsx`) passes its provider check to `signInWithAppleNative` on iOS.
- The sign-in screen (`src/app/sign-in.tsx`) renders "Continue with Apple" only when `Platform.OS === "ios"`. On Android and web, "Continue with Google" fills the row on its own. Nothing else on the screen changes.
- Supabase project configuration: under Authentication → Sign In / Providers → Apple, Apple is turned on with `host.exp.Exponent` in **Client IDs**. The Services ID and secret key fields stay empty.
- The README "Sign-in" section explains that Apple sign-in works only in Expo Go on iPhone until the team has a paid Apple Developer account, and lists what a development build, Android and web would need. "Troubleshooting" explains the Apple "not turned on" message and `Unacceptable audience in id_token`.

## Requirements
- Add no new dependencies and no native code. Use the installed `expo-apple-authentication`.
- The provider check must never block sign-in. If the settings request fails for any reason, Apple's sheet opens as before.
- No Apple keys or secrets go in `.env`, `app.json` or the repo.
- Existing Apple behaviour stays the same: cancelling the sheet is silent, and the name Apple shares on first sign-in is saved to the account.
- Must pass `npx expo lint`, `npx eslint .`, `npx tsc --noEmit`, and `npm test` with zero errors.

## Acceptance criteria
1. On iPhone, when the Apple provider is turned off, tapping "Continue with Apple" shows "Apple sign-in isn't turned on yet. Sign in with email for now." and does not open Apple's sheet.
2. On iPhone in Expo Go, when the Apple provider is turned on, "Continue with Apple" opens Apple's sheet, and finishing it signs the user in.
3. If the provider check fails (offline, server error, or unexpected response), "Continue with Apple" still opens Apple's sheet.
4. If Supabase rejects Apple's token with `provider_disabled`, the user sees a clear message instead of the raw Supabase error.
5. Closing Apple's sheet without finishing shows no error and leaves the user on the sign-in screen.
6. On Android and web, the sign-in screen shows no "Continue with Apple" button, and "Continue with Google" and email sign-in still work.
