import React, { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import {
  isValidPhone,
  LOGIN_CODE_LENGTH,
  normalizePhone,
} from '@mana/domain';
import { IconEdit, IconPhone, IconShield, colors, radius, spacing, typography } from '@mana/ui';
import { AUTH_INDIGO, AuthButton, AuthLink, NightAuthScreen, WelcomeScreen, onNight } from '../components/auth/AuthScreen';
import { CodeBoxes } from '../components/auth/CodeBoxes';
import { PinPad } from '../components/PinPad';
import { api } from '../api/client';
import { NetworkError } from '../api/network';
import { useAuth } from '../api/auth';
import {
  getLastShop,
  getLoginHints,
  setLoginHints,
  type SessionUser,
} from '../api/session';

type Step = 'phone' | 'pin' | 'forgot' | 'code';
/** `device`: a new phone proves the number, then the PIN. `reset`: a forgotten PIN is cleared. */
type CodePurpose = 'device' | 'reset';

type SignInBody = {
  token?: string;
  user?: SessionUser;
  error?: string;
  message?: string;
  attemptsLeft?: number;
  lockedUntil?: string;
  retryAfter?: number;
  resendAfter?: number;
  next?: 'pin';
  resetBy?: { by: string; at: string } | null;
};

function formatPhone(digits: string): string {
  return digits.length > 5 ? `${digits.slice(0, 5)} ${digits.slice(5)}` : digits;
}

function lockMessage(lockedUntil?: string): string {
  if (!lockedUntil) return 'Too many wrong tries. Try again later, or tap “Forgot PIN?”.';
  const mins = Math.max(1, Math.ceil((new Date(lockedUntil).getTime() - Date.now()) / 60_000));
  const wait = mins < 90 ? `${mins} min` : `${Math.ceil(mins / 60)} hours`;
  return `Too many wrong tries. Try again in ${wait}, or tap “Forgot PIN?”.`;
}

function resetNotice(resetBy: { by: string; at: string }): string {
  const when = new Date(resetBy.at).toLocaleString('en-IN', {
    day: 'numeric',
    month: 'short',
    hour: 'numeric',
    minute: '2-digit',
  });
  return `Your PIN was reset by ${resetBy.by} on ${when}. If you didn’t ask for this, tell your owner or Mana Wash HQ.`;
}

/**
 * Day to day everyone signs in with phone + PIN on a phone their number trusts. A new phone is
 * confirmed once with a code sent on WhatsApp; a forgotten PIN is cleared the same way. A reset by
 * the owner or HQ never signs anyone in — the person still proves their number with a code. A
 * number on no team is told to ask their owner or manager, who add people from Team.
 */
export function LoginScreen() {
  const { signIn, sessionNotice, setSignInNotice } = useAuth();
  const [step, setStep] = useState<Step>('phone');
  const [phone, setPhone] = useState('');
  const [pin, setPin] = useState('');
  const [code, setCode] = useState('');
  const [pinErrorKey, setPinErrorKey] = useState(0);
  const [loading, setLoading] = useState(false);
  const [sending, setSending] = useState(false);
  const [resendIn, setResendIn] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [hintsLoaded, setHintsLoaded] = useState(false);
  const [codeBack, setCodeBack] = useState<Step>('phone');
  const [purpose, setPurpose] = useState<CodePurpose>('reset');
  const [info, setInfo] = useState<string | null>(null);
  const [phoneFocused, setPhoneFocused] = useState(false);

  useEffect(() => {
    if (resendIn <= 0) return;
    const t = setTimeout(() => setResendIn((s) => s - 1), 1000);
    return () => clearTimeout(t);
  }, [resendIn]);

  // On a shared shop phone, jump straight to the PIN pad for whoever signed in last.
  useEffect(() => {
    void getLoginHints().then((hints) => {
      if (hints.phone) {
        setPhone(hints.phone);
        setStep('pin');
      }
      setHintsLoaded(true);
    });
  }, []);

  const digits = normalizePhone(phone);
  const phoneOk = isValidPhone(digits);
  const hintChecked = useRef(false);

  const describeError = (e: unknown) =>
    e instanceof NetworkError
      ? 'No connection. Check mobile data or Wi-Fi and try again.'
      : e instanceof Error
        ? e.message
        : 'Something went wrong.';

  const accountError = (err?: string, message?: string) =>
    err === 'no_account'
      ? (message ?? 'This number isn’t on a Mana Wash team yet. Ask your branch owner or manager to add you from Team.')
      : err === 'account_disabled'
        ? 'This account has been turned off. Ask the owner to re-enable it.'
        : err === 'branch_closed'
          ? (message ?? 'Mana Wash HQ has closed your branch.')
          : null;

  const complete = async (token: string, user: SessionUser) => {
    await setLoginHints(digits, 'pin');
    await signIn(token, user);
  };

  const goTo = (next: Step) => {
    setStep(next);
    setError(null);
    setInfo(null);
    setPin('');
    setCode('');
  };

  const requestCode = async (why: CodePurpose = purpose) => {
    if (sending) return;
    if (step !== 'code') setCodeBack(step === 'forgot' ? 'forgot' : 'phone');
    setPurpose(why);
    setError(null);
    setSending(true);
    try {
      const res = await api.auth.code.request.$post({ json: { phone: digits, purpose: why } });
      const body = (await res.json().catch(() => null)) as SignInBody | null;
      // A code went out moments ago — it's still good, so just show the entry screen.
      if (body?.error === 'too_soon') {
        setResendIn(body.retryAfter ?? 30);
        goTo('code');
        return;
      }
      if (!res.ok)
        throw new Error(accountError(body?.error, body?.message) ?? body?.message ?? 'Couldn’t send the code.');
      setResendIn(body?.resendAfter ?? 30);
      goTo('code');
    } catch (e) {
      setError(describeError(e));
    } finally {
      setSending(false);
    }
  };

  const continueWithPhone = async () => {
    if (!phoneOk || loading || sending) return;
    setError(null);
    setLoading(true);
    try {
      const res = await api.auth.start.$post({ json: { phone: digits } });
      const body = (await res.json().catch(() => null)) as
        (Omit<SignInBody, 'next'> & { next?: 'pin' | 'code' | 'verify_device' }) | null;
      if (body?.next === 'code' || body?.next === 'verify_device') {
        setLoading(false);
        await requestCode(body.next === 'code' ? 'reset' : 'device');
        return;
      }
      if (!res.ok || body?.next !== 'pin') {
        throw new Error(accountError(body?.error, body?.message) ?? body?.message ?? 'Couldn’t continue.');
      }
      goTo('pin');
    } catch (e) {
      setError(describeError(e));
    } finally {
      setLoading(false);
    }
  };

  const verifyCode = async (value = code) => {
    if (value.length !== LOGIN_CODE_LENGTH || loading) return;
    setError(null);
    setLoading(true);
    try {
      const res = await api.auth.code.verify.$post({
        json: { phone: digits, code: value, shopId: await getLastShop(digits), purpose },
      });
      const body = (await res.json().catch(() => null)) as SignInBody | null;
      // A new phone is now trusted; the person's own PIN does the rest.
      if (res.ok && body?.next === 'pin') {
        goTo('pin');
        setInfo('Phone confirmed. Now enter your PIN.');
        setLoading(false);
        return;
      }
      if (!res.ok || !body?.token || !body.user) {
        setCode('');
        throw new Error(
          accountError(body?.error, body?.message) ??
            (body?.attemptsLeft != null
              ? `${body.message ?? 'That code isn’t right.'} ${body.attemptsLeft} ${body.attemptsLeft === 1 ? 'try' : 'tries'} left.`
              : (body?.message ?? 'Couldn’t sign in.')),
        );
      }
      // The server cleared the old PIN; the app asks for a new one straight after this.
      setSignInNotice(body.resetBy ? resetNotice(body.resetBy) : null);
      await complete(body.token, body.user);
    } catch (e) {
      setError(describeError(e));
      setLoading(false);
    }
  };

  const verifyPin = async (value = pin) => {
    if (value.length < 4 || loading) return;
    setError(null);
    setLoading(true);
    try {
      const res = await api.auth.pin.login.$post({
        json: { phone: digits, pin: value, shopId: await getLastShop(digits) },
      });
      const body = (await res.json().catch(() => null)) as
        (SignInBody & { useCode?: boolean }) | null;
      if (body?.error === 'pin_not_set' && body.useCode) {
        // The PIN was reset since: the person proves it's them on WhatsApp, then picks a new one.
        setLoading(false);
        setPin('');
        await requestCode('reset');
        return;
      }
      if (body?.error === 'device_not_trusted') {
        setLoading(false);
        setPin('');
        await requestCode('device');
        return;
      }
      if (!res.ok || !body?.token || !body.user) {
        setPin('');
        setPinErrorKey((k) => k + 1);
        throw new Error(
          accountError(body?.error, body?.message) ??
            (body?.error === 'pin_locked'
              ? lockMessage(body.lockedUntil)
              : body?.error === 'invalid_pin'
                  ? `Wrong PIN. ${body.attemptsLeft ?? 0} ${body.attemptsLeft === 1 ? 'try' : 'tries'} left.`
                  : 'Couldn’t sign in.'),
        );
      }
      await complete(body.token, body.user);
    } catch (e) {
      setError(describeError(e));
      setLoading(false);
    }
  };

  const onPinChange = (value: string) => {
    setPin(value);
    if (error) setError(null);
    if (info) setInfo(null);
    if (value.length === 6) void verifyPin(value);
  };

  // The remembered number may have lost its PIN since (a reset), this phone may no longer be
  // trusted, or the number may have been taken off every team: ask the server once, quietly, and
  // move on to the WhatsApp code, or back to the number with the reason. Offline, stay on the pad.
  useEffect(() => {
    if (!hintsLoaded || hintChecked.current || step !== 'pin' || !phoneOk) return;
    hintChecked.current = true;
    void api.auth.start
      .$post({ json: { phone: digits } })
      .then((res) => res.json() as Promise<{ next?: string; error?: string; message?: string }>)
      .then(({ next, error: err, message }) => {
        if (next === 'code') void requestCode('reset');
        else if (next === 'verify_device') void requestCode('device');
        else if (err === 'no_account') {
          goTo('phone');
          setError(accountError(err, message));
        }
      })
      .catch(() => undefined);
    // Runs once for the remembered number; requestCode/goTo are recreated every render.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [hintsLoaded, step, phoneOk, digits]);

  if (!hintsLoaded) return <View style={styles.blank} />;

  // Kept on one line wherever it's said.
  const phoneLabel = `+91\u00A0${formatPhone(digits).replace(' ', '\u00A0')}`;

  if (step === 'phone') {
    return (
      <WelcomeScreen title="Welcome" subtitle="Sign in to continue" notice={sessionNotice}>
        <View style={[styles.field, phoneFocused && styles.fieldFocused, error ? styles.fieldError : null]}>
          <IconPhone size={20} color={AUTH_INDIGO} />
          <Text style={styles.countryCode}>+91</Text>
          <TextInput
            style={styles.phoneInput}
            keyboardType="phone-pad"
            placeholder="Mobile number"
            placeholderTextColor={colors.slate}
            selectionColor={AUTH_INDIGO}
            value={formatPhone(digits)}
            onChangeText={(t) => {
              setPhone(normalizePhone(t).slice(0, 10));
              if (error) setError(null);
            }}
            onFocus={() => setPhoneFocused(true)}
            onBlur={() => setPhoneFocused(false)}
            maxLength={11}
            returnKeyType="go"
            onSubmitEditing={() => void continueWithPhone()}
            accessibilityLabel="Mobile number"
          />
        </View>
        {error ? <Text style={styles.error}>{error}</Text> : null}
        <AuthButton label="Continue" onPress={() => void continueWithPhone()} disabled={!phoneOk} loading={loading || sending} />
        {phoneFocused ? null : (
          <View style={styles.team}>
            <IconShield size={15} color={colors.slate} />
            <Text style={styles.teamText}>Only for the Mana Wash team</Text>
          </View>
        )}
      </WelcomeScreen>
    );
  }

  if (step === 'pin') {
    return (
      <NightAuthScreen
        title={'Welcome\nback!'}
        subtitle={
          <Pressable
            onPress={() => goTo('phone')}
            hitSlop={10}
            style={({ pressed }) => [styles.number, pressed && styles.pressed]}
            accessibilityRole="button"
            accessibilityLabel={`${phoneLabel}. Change number`}
          >
            <Text style={styles.numberText}>{phoneLabel}</Text>
            <IconEdit size={15} color={onNight.link} />
          </Pressable>
        }
        notice={sessionNotice}
      >
        <View style={styles.pinStatus}>
          {loading ? (
            <ActivityIndicator color={onNight.link} />
          ) : (
            <Text style={[styles.pinText, info ? styles.pinGood : null, error ? styles.pinWrong : null]}>{error ?? info ?? 'Enter your PIN'}</Text>
          )}
        </View>
        <PinPad
          tone="dark"
          value={pin}
          onChange={onPinChange}
          errorKey={pinErrorKey}
          disabled={loading}
          corner={
            <Pressable onPress={() => goTo('forgot')} style={({ pressed }) => [styles.forgot, pressed && styles.pressed]} accessibilityRole="button" accessibilityLabel="Forgot PIN?">
              <Text style={styles.forgotText}>Forgot PIN?</Text>
            </Pressable>
          }
        />
        {/* A staff PIN can be 4 or 5 digits. The space is always kept, so the keys never move. */}
        <View style={styles.pinAction}>{pin.length >= 4 && pin.length < 6 && !loading ? <AuthButton label="Sign in" onPress={() => void verifyPin()} /> : null}</View>
      </NightAuthScreen>
    );
  }

  if (step === 'forgot') {
    return (
      <NightAuthScreen title={'Forgot\nPIN?'} subtitle={<Text style={styles.numberText}>{phoneLabel}</Text>} onBack={() => goTo('pin')}>
        <View style={styles.step}>
          {error ? <Text style={styles.nightError}>{error}</Text> : null}
          <AuthButton label="Get code on WhatsApp" onPress={() => void requestCode('reset')} loading={sending} />
        </View>
      </NightAuthScreen>
    );
  }

  return (
    <NightAuthScreen title={'Check\nWhatsApp'} subtitle={<Text style={styles.numberText}>{phoneLabel}</Text>} onBack={() => goTo(codeBack)}>
      <View style={styles.step}>
        <CodeBoxes
          value={code}
          length={LOGIN_CODE_LENGTH}
          error={!!error}
          disabled={loading}
          onChange={(next) => {
            setCode(next);
            if (error) setError(null);
            if (next.length === LOGIN_CODE_LENGTH && next !== code) void verifyCode(next);
          }}
        />
        {error ? <Text style={styles.nightError}>{error}</Text> : null}
        <View style={styles.resend}>
          {loading || sending ? (
            <ActivityIndicator color={onNight.link} />
          ) : (
            <AuthLink dark label={resendIn > 0 ? `New code in ${resendIn}s` : 'Send a new code'} onPress={() => void requestCode()} disabled={resendIn > 0} />
          )}
        </View>
      </View>
    </NightAuthScreen>
  );
}

const styles = StyleSheet.create({
  blank: { flex: 1, backgroundColor: colors.nightMid },
  pressed: { opacity: 0.6 },
  field: { flexDirection: 'row', alignItems: 'center', gap: 10, height: 60, paddingHorizontal: spacing.md, borderRadius: 16, borderWidth: 1.5, borderColor: colors.border, backgroundColor: colors.white },
  fieldFocused: { borderColor: AUTH_INDIGO },
  fieldError: { borderColor: colors.danger },
  countryCode: { fontSize: 18, fontWeight: '600', color: colors.slateDeep },
  phoneInput: { flex: 1, fontSize: 19, fontWeight: '600', color: colors.ink, letterSpacing: 0.4, padding: 0 },
  error: { ...typography.label, fontSize: 14, lineHeight: 20, letterSpacing: 0, color: colors.danger, textAlign: 'center' },
  // Clear of the water lines under the drop.
  step: { marginTop: 88, gap: spacing.md },
  nightError: { ...typography.label, fontSize: 14, lineHeight: 20, letterSpacing: 0, color: onNight.error, textAlign: 'center' },
  team: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 7, marginTop: spacing.sm },
  teamText: { ...typography.body, fontSize: 13.5, color: colors.slateDeep },
  resend: { minHeight: 44, justifyContent: 'center' },
  number: { flexDirection: 'row', alignItems: 'center', alignSelf: 'flex-start', gap: 8, minHeight: 28 },
  numberText: { ...typography.body, color: onNight.soft },
  pinStatus: { flexGrow: 1, minHeight: 64, justifyContent: 'flex-end', paddingBottom: spacing.md },
  pinText: { ...typography.body, fontSize: 15, lineHeight: 21, color: onNight.soft, textAlign: 'center' },
  pinGood: { color: onNight.good },
  pinWrong: { color: onNight.error },
  pinAction: { height: 56, marginTop: spacing.md },
  forgot: { flex: 1, alignSelf: 'stretch', alignItems: 'center', justifyContent: 'center', borderRadius: radius.md },
  forgotText: { ...typography.label, fontSize: 14, letterSpacing: 0, color: onNight.link },
});
