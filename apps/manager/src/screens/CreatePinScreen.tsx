import React, { useState } from 'react';
import { ActivityIndicator, StyleSheet, Text, View } from 'react-native';
import { checkPin, isSeniorRole, pinProblemMessage, SENIOR_PIN_DIGITS } from '@mana/domain';
import { spacing, typography } from '@mana/ui';
import { AuthButton, AuthLink, NightAuthScreen, onNight } from '../components/auth/AuthScreen';
import { PinPad } from '../components/PinPad';
import { api, apiErrorMessage } from '../api/client';
import { NetworkError } from '../api/network';
import { useAuth } from '../api/auth';

/**
 * Shown to anyone signed in without a PIN (right after a reset), and to an owner or manager
 * still on a PIN shorter than 6 digits. PINs are the only way back in, so nothing else in the
 * app opens until one is set.
 */
export function CreatePinScreen() {
  const { user, signIn, signOut, signInNotice, setSignInNotice } = useAuth();
  const upgrading = Boolean(user?.hasPin && user.pinUpgradeRequired);
  const senior = user ? isSeniorRole(user.role) || upgrading : false;
  const minDigits = senior ? SENIOR_PIN_DIGITS : 4;
  const [step, setStep] = useState<'current' | 'choose' | 'confirm'>(
    upgrading ? 'current' : 'choose',
  );
  const [currentPin, setCurrentPin] = useState('');
  const [first, setFirst] = useState('');
  const [value, setValue] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [errorKey, setErrorKey] = useState(0);
  const [busy, setBusy] = useState(false);

  const fail = (message: string) => {
    setError(message);
    setErrorKey((k) => k + 1);
  };

  const next = async (pin = value) => {
    if (busy) return;
    if (step === 'current') {
      if (pin.length < 4) return;
      setCurrentPin(pin);
      setValue('');
      setError(null);
      setStep('choose');
      return;
    }
    if (pin.length < minDigits) return;
    if (step === 'choose') {
      const problem = checkPin(pin, senior);
      if (problem) {
        setValue('');
        return fail(pinProblemMessage(problem));
      }
      setFirst(pin);
      setValue('');
      setError(null);
      setStep('confirm');
      return;
    }
    if (pin !== first) {
      setValue('');
      setFirst('');
      setStep('choose');
      return fail('PINs didn’t match. Start again.');
    }
    setBusy(true);
    try {
      const res = await api.auth.pin.$put({ json: upgrading ? { pin, currentPin } : { pin } });
      if (!res.ok) {
        setBusy(false);
        setValue('');
        setFirst('');
        // A wrong current PIN means starting over from it; anything else, from choosing.
        setStep(res.status === 401 && upgrading ? 'current' : 'choose');
        return fail(await apiErrorMessage(res, 'Couldn’t save the PIN.'));
      }
      const session = await res.json();
      if ('token' in session) {
        setSignInNotice(null);
        await signIn(session.token, session.user);
      }
    } catch (e) {
      setBusy(false);
      setValue('');
      fail(
        e instanceof NetworkError
          ? 'No connection. Try again when you’re online.'
          : 'Couldn’t save the PIN.',
      );
    }
  };

  const onChange = (pin: string) => {
    setValue(pin);
    if (error) setError(null);
    if (pin.length === SENIOR_PIN_DIGITS) void next(pin);
  };

  return (
    <NightAuthScreen
      notice={signInNotice}
      title={
        step === 'current'
          ? 'Your\nold PIN'
          : step === 'choose'
            ? 'Choose\na new PIN'
            : 'Same PIN\nagain'
      }
      subtitle={
        <Text style={styles.subtitle}>
          {step === 'current' ? 'Then choose a new one.' : senior ? '6 digits' : '4 to 6 digits'}
        </Text>
      }
    >
      <View style={styles.status}>
        {busy ? (
          <ActivityIndicator color={onNight.link} />
        ) : (
          <Text style={[styles.hint, error ? styles.error : null]}>
            {error ?? (step === 'choose' ? 'Not an easy one like 1234' : '')}
          </Text>
        )}
      </View>
      <PinPad tone="dark" value={value} onChange={onChange} errorKey={errorKey} disabled={busy} />
      {/* The space is always kept, so the keys never move. */}
      <View style={styles.action}>
        {value.length >= (step === 'current' ? 4 : minDigits) &&
        value.length < SENIOR_PIN_DIGITS &&
        !busy ? (
          <AuthButton
            label={step === 'confirm' ? 'Save PIN' : 'Next'}
            onPress={() => void next()}
          />
        ) : (
          <AuthLink label="Sign out" dark onPress={() => void signOut()} />
        )}
      </View>
    </NightAuthScreen>
  );
}

const styles = StyleSheet.create({
  subtitle: { ...typography.body, fontSize: 15, lineHeight: 21, color: onNight.soft },
  status: { flexGrow: 1, minHeight: 64, justifyContent: 'flex-end', paddingBottom: spacing.md },
  hint: {
    ...typography.body,
    fontSize: 15,
    lineHeight: 21,
    color: onNight.soft,
    textAlign: 'center',
  },
  error: { color: onNight.error },
  action: { height: 56, marginTop: spacing.md, justifyContent: 'center' },
});
