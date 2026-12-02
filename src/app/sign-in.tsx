import { LinearGradient } from "expo-linear-gradient";
import { maybeCompleteAuthSession } from "expo-web-browser";
import { useState } from "react";
import {
  ActivityIndicator,
  KeyboardAvoidingView,
  Platform,
  ScrollView,
  Text,
  TextInput,
  View,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { JSX } from "react/jsx-runtime";

import {
  AppleIcon,
  EyeIcon,
  EyeOffIcon,
  GoogleIcon,
  ReceiptIcon,
} from "@/components/icons";
import { ScalePressable } from "@/components/scale-pressable";
import type { AuthResult, EmailMode } from "@/lib/auth";
import { useAuth } from "@/lib/auth-provider";
import { createThemedStyles, elevation, useTheme } from "@/lib/theme";

// On web, OAuth opens in a popup that lands back here; this closes it.
maybeCompleteAuthSession();

type Busy = "email" | "google" | "apple" | null;

/** What the email card is for: signing in, creating an account, or a reset email (US 4.10). */
type CardMode = EmailMode | "forgot";

/**
 * Sign-in screen: email/password (sign in or create account), Google and
 * Apple, and Forgot password (US 4.10). The root layout swaps to the app as
 * soon as a session exists.
 * @returns JSX element
 */
export default function SignInScreen(): JSX.Element {
  const passwordStyles = usePasswordStyles();
  const styles = useStyles();
  const palette = useTheme();
  const {
    signInWithEmail,
    signUpWithEmail,
    signInWithGoogle,
    signInWithApple,
    requestPasswordReset,
  } = useAuth();
  const insets = useSafeAreaInsets();

  const [mode, setMode] = useState<CardMode>("sign-in");
  const [displayName, setDisplayName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [busy, setBusy] = useState<Busy>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  /**
   * Runs a sign-in action and shows its outcome.
   * @param kind Which button started it
   * @param action Sign-in call to run
   */
  async function run(kind: Exclude<Busy, null>, action: () => Promise<AuthResult>): Promise<void> {
    setBusy(kind);
    setError(null);
    setNotice(null);
    const result = await action();
    setBusy(null);
    if (!result.success) {
      if (result.error !== "CANCELLED") setError(result.message);
    } else if (result.message) {
      setNotice(result.message);
    }
  }

  /**
   * Submits the email form for the current mode.
   */
  function handleEmail(): void {
    run("email", () =>
      mode === "forgot"
        ? requestPasswordReset(email)
        : mode === "sign-in"
          ? signInWithEmail(email, password)
          : signUpWithEmail(email, password, displayName)
    );
  }

  /**
   * Switches the card's mode and clears old messages. The email stays.
   * @param next Mode to show
   */
  function switchMode(next: CardMode): void {
    setMode(next);
    setError(null);
    setNotice(null);
  }

  /**
   * Switches between signing in and creating an account, or leaves the
   * reset form for sign-in.
   */
  function toggleMode(): void {
    switchMode(mode === "sign-in" ? "sign-up" : "sign-in");
  }

  const title =
    mode === "forgot"
      ? "Reset your password"
      : mode === "sign-in"
        ? "Welcome back"
        : "Create your account";
  const subtitle =
    mode === "forgot"
      ? "Enter your email and we'll send you a link to choose a new password."
      : "Sign in to see your groups and split receipts.";
  const submitLabel =
    mode === "forgot" ? "Send reset link" : mode === "sign-in" ? "Sign in" : "Create account";
  const toggleLabel =
    mode === "sign-in"
      ? "New here? Create an account"
      : mode === "sign-up"
        ? "Already have an account? Sign in"
        : "Back to sign in";

  const disabled = busy !== null;

  return (
    <KeyboardAvoidingView
      behavior={Platform.OS === "ios" ? "padding" : undefined}
      style={styles.container}
    >
      <ScrollView
        contentContainerStyle={[
          styles.content,
          { paddingTop: insets.top + 48, paddingBottom: insets.bottom + 24 },
        ]}
        keyboardShouldPersistTaps="handled"
      >
        <View style={styles.header}>
          <LinearGradient
            colors={palette.heroGradient}
            start={{ x: 0, y: 0 }}
            end={{ x: 1, y: 1 }}
            style={styles.brandMark}
          >
            <ReceiptIcon size={30} color={palette.onAccent} strokeWidth={1.9} />
          </LinearGradient>
          <Text style={styles.eyebrow}>Receipts</Text>
          <Text style={styles.title}>{title}</Text>
          <Text style={styles.subtitle}>{subtitle}</Text>
        </View>

        <View style={styles.card}>
          {mode === "sign-up" ? (
            <TextInput
              style={styles.input}
              placeholder="Display name"
              placeholderTextColor={palette.placeholder}
              value={displayName}
              onChangeText={setDisplayName}
              autoCapitalize="words"
              autoComplete="name"
              textContentType="name"
              editable={!disabled}
            />
          ) : null}
          <TextInput
            style={styles.input}
            placeholder="Email"
            placeholderTextColor={palette.placeholder}
            value={email}
            onChangeText={setEmail}
            autoCapitalize="none"
            autoCorrect={false}
            autoComplete="email"
            keyboardType="email-address"
            textContentType="emailAddress"
            returnKeyType={mode === "forgot" ? "send" : "next"}
            onSubmitEditing={mode === "forgot" ? handleEmail : undefined}
            editable={!disabled}
          />
          {mode === "forgot" ? null : (
            <View style={passwordStyles.wrapper}>
              <TextInput
                style={[styles.input, passwordStyles.input]}
                placeholder="Password"
                placeholderTextColor={palette.placeholder}
                value={password}
                onChangeText={setPassword}
                secureTextEntry={!showPassword}
                autoComplete={mode === "sign-in" ? "current-password" : "new-password"}
                textContentType={mode === "sign-in" ? "password" : "newPassword"}
                returnKeyType="go"
                onSubmitEditing={handleEmail}
                editable={!disabled}
              />
              <ScalePressable
                onPress={() => setShowPassword((prev) => !prev)}
                accessibilityRole="button"
                accessibilityLabel={showPassword ? "Hide password" : "Show password"}
                hitSlop={8}
                style={passwordStyles.eyeButton}
              >
                {showPassword ? (
                  <EyeOffIcon size={20} color={palette.muted} />
                ) : (
                  <EyeIcon size={20} color={palette.muted} />
                )}
              </ScalePressable>
            </View>
          )}

          {mode === "sign-in" ? (
            <ScalePressable
              onPress={() => switchMode("forgot")}
              disabled={disabled}
              hitSlop={8}
              accessibilityRole="button"
              style={styles.forgotLink}
            >
              <Text style={styles.forgotText}>Forgot password?</Text>
            </ScalePressable>
          ) : null}

          {error ? <Text style={styles.error}>{error}</Text> : null}
          {notice ? <Text style={styles.notice}>{notice}</Text> : null}

          <ScalePressable
            onPress={handleEmail}
            disabled={disabled}
            style={[styles.primaryButton, disabled && styles.disabled]}
          >
            {busy === "email" ? (
              <ActivityIndicator color={palette.onAccent} />
            ) : (
              <Text style={styles.primaryButtonText}>{submitLabel}</Text>
            )}
          </ScalePressable>

          <ScalePressable onPress={toggleMode} disabled={disabled} hitSlop={8}>
            <Text style={styles.toggle}>{toggleLabel}</Text>
          </ScalePressable>
        </View>

        {mode === "forgot" ? null : (
          <>
            <View style={styles.dividerRow}>
              <View style={styles.dividerLine} />
              <Text style={styles.dividerText}>or</Text>
              <View style={styles.dividerLine} />
            </View>

            <View style={styles.socialRow}>
              {/* Apple's web sign-in (Android, web) needs a paid Apple Developer
                  account, so Apple is only offered with its native iOS sheet. */}
              {Platform.OS === "ios" && (
                <ScalePressable
                  onPress={() => run("apple", signInWithApple)}
                  disabled={disabled}
                  style={[styles.socialButton, styles.appleButton, disabled && styles.disabled]}
                >
                  {busy === "apple" ? (
                    <ActivityIndicator color={palette.onAccent} />
                  ) : (
                    <>
                      <AppleIcon size={18} color={palette.bg} />
                      <Text
                        style={[styles.socialText, styles.appleText]}
                        numberOfLines={1}
                        adjustsFontSizeToFit
                        minimumFontScale={0.8}
                      >
                        Continue with Apple
                      </Text>
                    </>
                  )}
                </ScalePressable>
              )}

              <ScalePressable
                onPress={() => run("google", signInWithGoogle)}
                disabled={disabled}
                style={[styles.socialButton, disabled && styles.disabled]}
              >
                {busy === "google" ? (
                  <ActivityIndicator color={palette.text} />
                ) : (
                  <>
                    <GoogleIcon size={18} />
                    <Text
                      style={styles.socialText}
                      numberOfLines={1}
                      adjustsFontSizeToFit
                      minimumFontScale={0.8}
                    >
                      Continue with Google
                    </Text>
                  </>
                )}
              </ScalePressable>
            </View>
          </>
        )}
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

/**
 * Styles for the sign-in screen.
 */
/** Styles for the password field and visibility toggle button. */
const usePasswordStyles = createThemedStyles(() => ({
  wrapper: {
    position: "relative",
    justifyContent: "center",
  },
  input: {
    paddingRight: 48,
  },
  eyeButton: {
    position: "absolute",
    right: 12,
    top: 0,
    bottom: 0,
    justifyContent: "center",
    alignItems: "center",
    paddingHorizontal: 4,
  },
  eyeButtonPressed: {
    opacity: 0.6,
  },
}));

/** Styles for the sign-in screen. */
const useStyles = createThemedStyles((palette) => ({
  container: { flex: 1, backgroundColor: palette.bg },
  content: { paddingHorizontal: 24, gap: 14, maxWidth: 480, width: "100%", alignSelf: "center" },
  header: { gap: 6, marginBottom: 10 },
  brandMark: {
    width: 60,
    height: 60,
    borderRadius: 18,
    alignItems: "center",
    justifyContent: "center",
    marginBottom: 14,
    shadowColor: palette.accent,
    shadowOffset: { width: 0, height: 8 },
    shadowOpacity: 0.3,
    shadowRadius: 16,
    elevation: 6,
  },
  eyebrow: {
    fontSize: 12,
    fontWeight: "700",
    letterSpacing: 1.2,
    textTransform: "uppercase",
    color: palette.accent,
  },
  title: { fontSize: 34, fontWeight: "800", color: palette.text, letterSpacing: -0.8 },
  subtitle: { fontSize: 15, color: palette.muted },
  card: {
    gap: 12,
    padding: 18,
    backgroundColor: palette.card,
    borderWidth: 1,
    borderColor: palette.border,
    borderRadius: 20,
    ...elevation(palette),
  },
  input: {
    borderWidth: 1.5,
    borderColor: palette.border,
    borderRadius: 12,
    paddingHorizontal: 16,
    paddingVertical: 13,
    fontSize: 16,
    color: palette.text,
    backgroundColor: palette.card,
  },
  error: { color: palette.error, fontSize: 14, fontWeight: "600" },
  notice: { color: palette.text, fontSize: 14, fontWeight: "600" },
  primaryButton: {
    backgroundColor: palette.accent,
    borderRadius: 16,
    shadowColor: palette.accent,
    shadowOffset: { width: 0, height: 6 },
    shadowOpacity: 0.28,
    shadowRadius: 12,
    elevation: 4,
    paddingVertical: 14,
    alignItems: "center",
    justifyContent: "center",
    minHeight: 50,
  },
  primaryButtonText: { color: palette.onAccent, fontSize: 16, fontWeight: "700" },
  forgotLink: { alignSelf: "flex-end", marginTop: -4 },
  forgotText: { color: palette.accent, fontSize: 14, fontWeight: "600" },
  toggle: {
    color: palette.accent,
    fontSize: 14,
    fontWeight: "600",
    textAlign: "center",
    paddingVertical: 4,
  },
  dividerRow: { flexDirection: "row", alignItems: "center", marginVertical: 4 },
  dividerLine: { flex: 1, height: 1, backgroundColor: palette.border },
  dividerText: { paddingHorizontal: 12, fontSize: 13, color: palette.muted },
  socialRow: {
    flexDirection: "row",
    gap: 10,
  },
  socialButton: {
    flex: 1,
    flexDirection: "row",
    gap: 8,
    paddingHorizontal: 10,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: palette.border,
    backgroundColor: palette.card,
    alignItems: "center",
    justifyContent: "center",
    minHeight: 50,
  },
  socialText: { fontSize: 14, fontWeight: "600", color: palette.text, flexShrink: 1 },
  appleButton: { backgroundColor: palette.text, borderColor: palette.text },
  appleText: { color: palette.bg },
  pressed: { opacity: 0.75 },
  disabled: { opacity: 0.6 },
}));
