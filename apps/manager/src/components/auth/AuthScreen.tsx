import React, { useState, type PropsWithChildren, type ReactNode } from 'react';
import {
  ActivityIndicator,
  Image,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
  type ImageSourcePropType,
} from 'react-native';
import LinearGradient from 'react-native-linear-gradient';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import {
  BrandName,
  IconAlert,
  IconChevronLeft,
  colors,
  radius,
  spacing,
  typography,
} from '@mana/ui';
import { useDarkNavigationBar } from '../../utils/systemBars';
import { NightArt } from '../art/NightArt';

// eslint-disable-next-line @typescript-eslint/no-var-requires
const DROP = require('../../assets/drop.png') as ImageSourcePropType;

/** Links and the field in use, on white. */
export const AUTH_INDIGO = '#3446B4';
/** Text on the night screens. */
export const onNight = {
  text: colors.white,
  soft: '#AEB8E0',
  link: '#B4C2FF',
  error: '#FF9C92',
  good: '#74E0C4',
} as const;

interface ScreenProps extends PropsWithChildren {
  title: string;
  subtitle?: ReactNode;
  onBack?: () => void;
  /** Something that happened (signed out, PIN reset), above the form. */
  notice?: string | null;
}

/** The first screen: the splash's night indigo and lotus on top, ending in a wave, and a white form. */
export function WelcomeScreen({ title, subtitle, notice, children }: Omit<ScreenProps, 'onBack'>) {
  const insets = useSafeAreaInsets();
  const [height, setHeight] = useState(0);
  // The keyboard is up, or it's a small phone: a smaller logo, so the button stays in view.
  const short = height > 0 && height < 680;
  return (
    <KeyboardAvoidingView
      style={styles.white}
      behavior={Platform.OS === 'ios' ? 'padding' : undefined}
    >
      <ScrollView
        contentContainerStyle={styles.grow}
        keyboardShouldPersistTaps="handled"
        showsVerticalScrollIndicator={false}
        bounces={false}
        onLayout={(e) => setHeight(e.nativeEvent.layout.height)}
      >
        <View
          style={[
            styles.header,
            { paddingTop: insets.top + (short ? 4 : spacing.lg) },
            height > 0 && !short && { maxHeight: height * 0.64 },
          ]}
        >
          {/* The splash's logo glides to exactly here (SplashIntro.tsx): change both together. */}
          <NightArt
            wave={{ color: colors.white }}
            lotus={{ x: 0.5, foot: short ? -146 : -224, h: short ? 190 : 300 }}
          />
          <Image
            source={DROP}
            style={short ? styles.dropSmall : styles.drop}
            resizeMode="contain"
          />
          <BrandName width={short ? 150 : 206} />
          <View style={[styles.headerCopy, { marginTop: short ? spacing.sm : spacing.lg }]}>
            <Text
              style={[styles.headerTitle, short && styles.headerTitleSmall]}
              accessibilityRole="header"
            >
              {title}
            </Text>
            {subtitle ? <Text style={styles.headerSubtitle}>{subtitle}</Text> : null}
          </View>
        </View>
        <View style={[styles.form, { paddingBottom: insets.bottom + spacing.md }]}>
          {notice ? (
            <View style={styles.notice}>
              <IconAlert size={17} color={colors.amberDeep} />
              <Text style={styles.noticeText}>{notice}</Text>
            </View>
          ) : null}
          {children}
        </View>
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

/** The steps after it (code, PIN): all night indigo, with the drop and lotus beside the heading. */
export function NightAuthScreen({ title, subtitle, onBack, notice, children }: ScreenProps) {
  const insets = useSafeAreaInsets();
  useDarkNavigationBar(colors.nightDeep);
  const foot = insets.top + 210; // just under the drop
  return (
    <View style={styles.night}>
      <NightArt lotus={{ x: -76, foot, h: 230 }} water={[foot + 12, foot + 62]} />
      <ScrollView
        contentContainerStyle={[
          styles.grow,
          styles.nightBody,
          { paddingTop: insets.top + spacing.md, paddingBottom: insets.bottom + spacing.md },
        ]}
        keyboardShouldPersistTaps="handled"
        showsVerticalScrollIndicator={false}
        bounces={false}
      >
        <View style={styles.nightBrand}>
          {onBack ? (
            <Pressable
              onPress={onBack}
              hitSlop={12}
              style={({ pressed }) => [styles.back, pressed && styles.pressed]}
              accessibilityRole="button"
              accessibilityLabel="Back"
            >
              <IconChevronLeft size={24} color={colors.white} />
            </Pressable>
          ) : null}
          <BrandName width={150} />
        </View>
        <View style={styles.greeting}>
          <View style={styles.greetingCopy}>
            <Text style={styles.nightTitle} accessibilityRole="header">
              {title}
            </Text>
            {subtitle}
          </View>
          <Image source={DROP} style={styles.nightDrop} resizeMode="contain" />
        </View>
        {notice ? <Text style={styles.nightNotice}>{notice}</Text> : null}
        {children}
      </ScrollView>
    </View>
  );
}

/** The one button, in the logo's indigo. */
export function AuthButton({
  label,
  onPress,
  disabled,
  loading,
}: {
  label: string;
  onPress: () => void;
  disabled?: boolean;
  loading?: boolean;
}) {
  return (
    <Pressable
      onPress={onPress}
      disabled={disabled || loading}
      style={({ pressed }) => [
        styles.button,
        disabled && !loading && styles.buttonOff,
        pressed && styles.pressed,
      ]}
      accessibilityRole="button"
      accessibilityState={{ disabled: !!disabled, busy: !!loading }}
      accessibilityLabel={label}
    >
      <LinearGradient
        colors={disabled && !loading ? ['#EBEEF9', '#EBEEF9'] : ['#2C3C9F', '#18246F']}
        start={{ x: 0, y: 0 }}
        end={{ x: 0, y: 1 }}
        style={styles.buttonFill}
      >
        {loading ? (
          <ActivityIndicator color={colors.white} />
        ) : (
          <Text style={[styles.buttonText, disabled && styles.buttonTextOff]}>{label}</Text>
        )}
      </LinearGradient>
    </Pressable>
  );
}

/** A plain text button. */
export function AuthLink({
  label,
  onPress,
  disabled,
  dark,
}: {
  label: string;
  onPress: () => void;
  disabled?: boolean;
  dark?: boolean;
}) {
  return (
    <Pressable
      onPress={onPress}
      disabled={disabled}
      hitSlop={10}
      style={({ pressed }) => [styles.link, pressed && styles.pressed]}
      accessibilityRole="button"
    >
      <Text style={[styles.linkText, dark && styles.linkDark, disabled && styles.linkOff]}>
        {label}
      </Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  white: { flex: 1, backgroundColor: colors.white },
  night: { flex: 1, backgroundColor: colors.nightMid },
  grow: { flexGrow: 1 },
  pressed: { opacity: 0.7 },
  header: {
    flexGrow: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingBottom: 72,
    paddingHorizontal: spacing.lg,
  },
  drop: { width: 112, height: 146, marginBottom: 6 },
  dropSmall: { width: 54, height: 70 },
  headerCopy: { alignItems: 'center', gap: 4 },
  headerTitle: {
    ...typography.title,
    fontSize: 30,
    lineHeight: 37,
    color: colors.white,
    textAlign: 'center',
  },
  headerTitleSmall: { fontSize: 24, lineHeight: 30 },
  headerSubtitle: {
    ...typography.body,
    fontSize: 15.5,
    lineHeight: 22,
    color: '#C9D2F7',
    textAlign: 'center',
  },
  back: { width: 36, height: 30, marginLeft: -3, justifyContent: 'center' },
  form: { paddingHorizontal: spacing.lg, paddingTop: spacing.md, gap: spacing.md },
  notice: {
    flexDirection: 'row',
    gap: 10,
    padding: spacing.sm + 4,
    borderRadius: radius.md,
    backgroundColor: colors.amberPale,
  },
  noticeText: {
    ...typography.label,
    fontSize: 13.5,
    lineHeight: 19,
    letterSpacing: 0,
    color: colors.amberDeep,
    flex: 1,
  },
  nightBody: { paddingHorizontal: spacing.lg },
  // The lettering has a margin of its own: pulled out to line up with the text below.
  nightBrand: { flexDirection: 'row', alignItems: 'center', marginLeft: -5 },
  greeting: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacing.md,
    marginTop: spacing.lg,
  },
  greetingCopy: { flex: 1, gap: 10 },
  nightTitle: { ...typography.display, lineHeight: 41, color: onNight.text },
  nightDrop: { width: 104, height: 135 },
  nightNotice: {
    ...typography.body,
    fontSize: 14,
    lineHeight: 20,
    color: '#F2D9A0',
    marginTop: spacing.sm,
  },
  button: {
    borderRadius: 18,
    backgroundColor: '#2E3FA8',
    shadowColor: '#2E3FA8',
    shadowOpacity: 0.3,
    shadowRadius: 12,
    shadowOffset: { width: 0, height: 6 },
    elevation: 6,
  },
  buttonOff: { backgroundColor: '#E8ECFF', elevation: 0, shadowOpacity: 0 },
  buttonTextOff: { color: '#6673BE' },
  buttonFill: { height: 56, borderRadius: 18, alignItems: 'center', justifyContent: 'center' },
  buttonText: { ...typography.bodyStrong, fontSize: 17, fontWeight: '600', color: colors.white },
  link: { minHeight: 44, justifyContent: 'center', alignSelf: 'center' },
  linkText: { ...typography.bodyStrong, fontSize: 15, color: AUTH_INDIGO },
  linkDark: { color: onNight.link },
  linkOff: { color: colors.slate, fontWeight: '500' },
});
