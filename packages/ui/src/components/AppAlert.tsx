import { BUTTON_RADIUS, ButtonSkin } from './ButtonSkin';
import React, { cloneElement, isValidElement, useEffect, useRef, useState, type ReactElement, type ReactNode } from 'react';
import { Animated, Modal, Pressable, StyleSheet, Text, View } from 'react-native';
import { colors, shadow, spacing, typography } from '../theme';
import { IconAlert, IconCheck, IconClose, IconCloudOff } from './Icons';

export interface AlertButton {
  text: string;
  style?: 'default' | 'cancel' | 'destructive';
  onPress?: () => void;
  icon?: ReactNode;
  /** The one to tap among several choices: it keeps the solid colour. */
  main?: boolean;
}

type Tone = 'info' | 'warning' | 'danger';

export interface AlertOptions {
  /** Defaults to danger when a button is destructive, otherwise info. */
  tone?: Tone;
  icon?: ReactNode;
  /** Drawn on the night at the top, in place of the icon. */
  picture?: ReactNode;
  /** A left-aligned title and text with no icon, and stacked buttons: the customer app's dialog. */
  plain?: boolean;
}

interface AlertRequest {
  id: number;
  title: string;
  message?: string;
  buttons: AlertButton[];
  options: AlertOptions;
}

let counter = 0;
const listeners = new Set<(r: AlertRequest) => void>();

/** Drop-in for `Alert.alert` in the MANA look. Buttons run after the dialog has closed. */
export function showAlert(
  title: string,
  message?: string,
  buttons: AlertButton[] = [{ text: 'OK' }],
  options: AlertOptions = {},
): void {
  const request = { id: ++counter, title, message, buttons, options };
  listeners.forEach((l) => l(request));
}

/** On the night at the top: the icon's colour, and the soft ring it sits in. */
const TONES: Record<Tone, { fg: string; ring: string; Icon: typeof IconAlert }> = {
  info: { fg: colors.white, ring: 'rgba(155,174,245,0.2)', Icon: IconCheck },
  warning: { fg: '#FFC46B', ring: 'rgba(255,196,107,0.18)', Icon: IconCloudOff },
  danger: { fg: '#FF9C9C', ring: 'rgba(255,138,138,0.18)', Icon: IconAlert },
};

/** Words that only mean "close this": with other choices to make, they become the ✕ in the corner. */
const JUST_CLOSES = new Set(['Cancel', 'Not now', 'Close']);

/** Mounted once at the root; shows one dialog at a time and queues the rest. `sky` is the night drawn
 * behind its top. */
export function AlertHost({ sky }: { sky?: ReactNode }) {
  const [queue, setQueue] = useState<AlertRequest[]>([]);
  const anim = useRef(new Animated.Value(0)).current;
  const closing = useRef(false);
  const current = queue[0] ?? null;
  const currentId = current?.id;

  useEffect(() => {
    const listener = (r: AlertRequest) => setQueue((q) => [...q, r]);
    listeners.add(listener);
    return () => {
      listeners.delete(listener);
    };
  }, []);

  useEffect(() => {
    if (currentId == null) return;
    closing.current = false;
    anim.setValue(0);
    Animated.spring(anim, { toValue: 1, useNativeDriver: true, speed: 20, bounciness: 5 }).start();
  }, [currentId, anim]);

  if (!current) return null;

  const close = (button?: AlertButton) => {
    if (closing.current) return;
    closing.current = true;
    Animated.timing(anim, { toValue: 0, duration: 140, useNativeDriver: true }).start(() => {
      setQueue((q) => q.slice(1));
      button?.onPress?.();
    });
  };

  const { buttons, options } = current;
  const cancel = buttons.find((b) => b.style === 'cancel');
  const dismiss = () => close(cancel ?? (buttons.length === 1 ? buttons[0] : undefined));

  const tone = TONES[options.tone ?? (buttons.some((b) => b.style === 'destructive') ? 'danger' : 'info')];
  const actions = buttons.filter((b) => b !== cancel);
  const plain = options.plain === true;
  const corner = !plain && actions.length > 1 && cancel != null && JUST_CLOSES.has(cancel.text);
  const shown = corner ? actions : buttons;
  const stacked = plain || shown.length > 2 || shown.some((b) => b.icon);
  const choices = actions.filter((b) => b.style !== 'destructive').length > 1;
  const ordered = stacked ? [...actions, ...(cancel && !corner ? [cancel] : [])] : [...(cancel && !corner ? [cancel] : []), ...actions.filter((b) => !b.main), ...actions.filter((b) => b.main)];
  const icon = options.icon ?? <tone.Icon size={30} color={tone.fg} />;

  return (
    <Modal visible transparent animationType="none" statusBarTranslucent onRequestClose={dismiss}>
      <View style={styles.center}>
        <Animated.View style={[StyleSheet.absoluteFill, { opacity: anim }]}>
          <Pressable style={styles.backdrop} onPress={dismiss} accessibilityLabel="Close" />
        </Animated.View>
        <Animated.View
          style={[
            styles.card,
            plain && styles.cardPlain,
            shadow('lg'),
            {
              opacity: anim,
              transform: [{ scale: anim.interpolate({ inputRange: [0, 1], outputRange: [0.94, 1] }) }, { translateY: anim.interpolate({ inputRange: [0, 1], outputRange: [28, 0] }) }],
            },
          ]}
          accessibilityRole="alert"
        >
          {plain ? null : (
            <View style={styles.top}>
              {sky}
              {options.picture ?? (
                <View style={[styles.ring, { backgroundColor: tone.ring }]}>
                  {isValidElement(icon) ? cloneElement(icon as ReactElement<{ size?: number; color?: string }>, { size: 30, color: tone.fg }) : icon}
                </View>
              )}
              {corner ? (
                <Pressable
                  onPress={dismiss}
                  hitSlop={8}
                  style={({ pressed }) => [styles.corner, pressed && styles.pressed]}
                  accessibilityRole="button"
                  accessibilityLabel={cancel?.text}
                >
                  <IconClose size={16} color={colors.white} />
                </Pressable>
              ) : null}
            </View>
          )}
          <Text style={[styles.title, plain && styles.plainText]}>{current.title}</Text>
          {current.message ? <Text style={[styles.message, plain && styles.plainText]}>{current.message}</Text> : null}
          <View style={[styles.actions, plain && styles.actionsPlain, stacked ? styles.actionsStacked : styles.actionsRow]}>
            {ordered.map((b) => (
              <DialogButton
                key={b.text}
                button={b}
                stretch={!stacked}
                soft={choices}
                plain={plain}
                onPress={() => close(b)}
              />
            ))}
          </View>
        </Animated.View>
      </View>
    </Modal>
  );
}

function DialogButton({
  button,
  stretch,
  soft,
  plain,
  onPress,
}: {
  button: AlertButton;
  stretch: boolean;
  /** Several equal choices (gallery / camera) read better as light buttons than stacked gradients. */
  soft: boolean;
  /** The customer app's dialog: a red destructive button and an outlined cancel. */
  plain: boolean;
  onPress: () => void;
}) {
  const isCancel = button.style === 'cancel';
  const isDanger = button.style === 'destructive';
  const isSoft = soft && !isCancel && !isDanger && !button.main;
  const label = (
    <View style={styles.buttonRow}>
      {button.icon}
      <Text
        style={[
          styles.buttonLabel,
          isCancel ? (plain ? styles.plainCancelLabel : styles.cancelLabel) : isSoft ? styles.softLabel : styles.solidLabel,
        ]}
        numberOfLines={1}
        adjustsFontSizeToFit
      >
        {button.text}
      </Text>
    </View>
  );

  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      style={({ pressed }) => [
        styles.button,
        stretch && styles.stretch,
        pressed && styles.pressed,
      ]}
    >
      <ButtonSkin tone={isDanger ? 'red' : isCancel || isSoft ? 'light' : 'deep'} />
      {label}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: spacing.lg },
  backdrop: { flex: 1, backgroundColor: 'rgba(8, 14, 43, 0.5)' },
  card: {
    width: '100%',
    maxWidth: 400,
    backgroundColor: colors.white,
    borderRadius: 30,
    overflow: 'hidden',
    alignItems: 'center',
    paddingBottom: 20,
  },
  cardPlain: { paddingTop: spacing.lg + 4, paddingHorizontal: spacing.lg },
  // Rounded itself: Android doesn't clip a child drawn with its own layer.
  top: {
    alignSelf: 'stretch',
    height: 148,
    paddingBottom: 22,
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
    borderTopLeftRadius: 30,
    borderTopRightRadius: 30,
    backgroundColor: colors.nightMid,
  },
  ring: { width: 68, height: 68, borderRadius: 24, alignItems: 'center', justifyContent: 'center' },
  corner: {
    position: 'absolute',
    top: 14,
    right: 14,
    width: 38,
    height: 38,
    borderRadius: 19,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgba(155,174,245,0.18)',
  },
  title: {
    ...typography.heading,
    fontSize: 22,
    lineHeight: 28,
    letterSpacing: -0.4,
    fontWeight: '800',
    color: colors.ink,
    textAlign: 'center',
    marginTop: 10,
    paddingHorizontal: 22,
  },
  message: {
    ...typography.body,
    fontSize: 15,
    lineHeight: 22,
    color: colors.slateDeep,
    textAlign: 'center',
    marginTop: 6,
    paddingHorizontal: 24,
  },
  actions: { alignSelf: 'stretch', marginTop: 20, paddingHorizontal: 18, gap: 10 },
  actionsPlain: { paddingHorizontal: 0 },
  actionsRow: { flexDirection: 'row' },
  actionsStacked: { flexDirection: 'column' },
  button: { height: 56, borderRadius: BUTTON_RADIUS, justifyContent: 'center' },
  stretch: { flex: 1 },
  plainText: { textAlign: 'left', alignSelf: 'stretch', paddingHorizontal: 0 },
  plainCancelLabel: { color: colors.ink },
  buttonRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: spacing.sm,
    paddingHorizontal: spacing.md,
  },
  buttonLabel: { fontSize: 16.5, fontWeight: '600', letterSpacing: 0.1 },
  solidLabel: { color: colors.white },
  cancelLabel: { color: colors.ink },
  softLabel: { color: colors.ink },
  pressed: { opacity: 0.8 },
});
