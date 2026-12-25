import React, { useState } from 'react';
import {
  ActivityIndicator,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import {
  Avatar,
  Button,
  IconPlus,
  IconSync,
  IconTrash,
  IconWhatsApp,
  PhoneField,
  ScreenContainer,
  TextField,
  colors,
  showAlert,
  showToast,
  spacing,
  typography,
} from '@mana/ui';
import { PageHero } from '../../components/page/PageHero';
import { look } from '../../components/page/look';
import { PageHeader } from '../../components/page/PageHeader';
import { isValidPhone, normalizePhone } from '@mana/domain';
import { api } from '../../api/client';
import { useAuth } from '../../api/auth';
import type { RootStackParamList } from '../../navigation/RootNavigator';
import { sendInvite } from '../../utils/teamInvite';
import { NameSheet, plural, useCatalog } from './shared';
import { rowTile } from '../../components/ScreenChrome';

type Props = NativeStackScreenProps<RootStackParamList, 'Business'>;

const formatPhone = (p: string) => (p.length === 10 ? `${p.slice(0, 5)} ${p.slice(5)}` : p);

function NavRow({
  icon,
  iconBg,
  title,
  subtitle,
  right,
  last,
  disabled,
  onPress,
}: {
  icon: React.ReactNode;
  iconBg?: string;
  title: string;
  subtitle: string;
  right?: React.ReactNode;
  last?: boolean;
  disabled?: boolean;
  onPress?: () => void;
}) {
  return (
    <Pressable
      onPress={onPress}
      disabled={disabled || !onPress}
      android_ripple={onPress ? { color: colors.waterPale } : undefined}
      style={({ pressed }) => [
        styles.row,
        !last && styles.rowDivider,
        pressed && onPress && styles.pressedRow,
        disabled && styles.btnOff,
      ]}
      accessibilityRole={onPress ? 'button' : undefined}
    >
      {rowTile(icon, iconBg)}
      <View style={styles.rowCopy}>
        <Text style={styles.rowTitle} numberOfLines={1}>
          {title}
        </Text>
        <Text style={styles.rowMeta} numberOfLines={2}>
          {subtitle}
        </Text>
      </View>
      {right}
    </Pressable>
  );
}

/**
 * HQ settings: the business behind every branch, who may change its services and prices, and
 * tools to rebuild every branch's menu.
 */
export function BusinessScreen({ navigation }: Props) {
  const { user, signOut } = useAuth();
  const { catalog, error, load, run } = useCatalog();
  const [renaming, setRenaming] = useState(false);
  const [adminPhone, setAdminPhone] = useState('');
  const [adminName, setAdminName] = useState('');
  /** The number is on no branch team: they need a name for an HQ-only sign-in. */
  const [needName, setNeedName] = useState(false);
  const [adminError, setAdminError] = useState<string | null>(null);
  const [addingAdmin, setAddingAdmin] = useState(false);
  const [busy, setBusy] = useState<'publish' | 'import' | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [refreshing, setRefreshing] = useState(false);

  if (!catalog) {
    return (
      <ScreenContainer noPadding edges={['bottom']}>
        <PageHeader title="HQ settings" onBack={() => navigation.goBack()} />
        {error ? (
          <View style={styles.centerPad}>
            <Text style={styles.error}>{error}</Text>
            <Button label="Try again" variant="secondary" onPress={() => void load()} />
          </View>
        ) : (
          <ActivityIndicator color={colors.indigo} style={styles.loading} />
        )}
      </ScreenContainer>
    );
  }

  const updating = catalog.branches.filter((b) => !b.upToDate).length;
  const activeServices = catalog.services.filter((s) => s.active);
  const hqOnlyOf = (phone: string) => catalog.hqOnly.find((p) => p.phone === phone);
  const branchNameOf = (phone: string) => {
    for (const b of catalog.branches) {
      const owner = b.owners.find((o) => o.phone === phone);
      if (owner) return { name: owner.name, branch: b.name };
    }
    return null;
  };

  const resetAddAdmin = () => {
    setAdminPhone('');
    setAdminName('');
    setNeedName(false);
    setAdminError(null);
  };

  const addAdmin = async () => {
    const phone = normalizePhone(adminPhone);
    if (!isValidPhone(phone)) return setAdminError('Enter a valid 10-digit mobile number.');
    if (catalog.admins.includes(phone)) return setAdminError('Already an admin.');
    const name = adminName.trim();
    if (needName && name.length < 2) return setAdminError('Enter their full name.');
    setAddingAdmin(true);
    try {
      const res = await api.business.admins.$post({ json: needName ? { phone, name } : { phone } });
      if (!res.ok) {
        const body = (await res.json().catch(() => null)) as { error?: string; message?: string } | null;
        if (body?.error === 'needs_name') {
          setNeedName(true);
          setAdminError(null);
        } else {
          setAdminError(body?.message ?? 'Couldn’t add this admin.');
        }
        return;
      }
      const added = await res.json();
      resetAddAdmin();
      await load();
      if (!added.hqOnly) {
        showToast('Admin added', 'success');
        return;
      }
      const invitee = { name, phone, role: 'owner' as const, hasPin: added.hasPin, hq: true };
      if (await sendInvite(invitee, null)) showToast(`${name} added to HQ — press send in WhatsApp`);
      else showToast(`${name} added, but WhatsApp didn’t open. Tap ${name.split(/\s+/)[0]} below to send the invite.`, 'error');
    } catch {
      setAdminError('Adding an admin needs a connection.');
    } finally {
      setAddingAdmin(false);
    }
  };

  const removeAdmin = (phone: string) => {
    const self = phone === user?.phone;
    const hqOnly = hqOnlyOf(phone);
    showAlert(
      self ? 'Stop being an admin?' : `Remove ${hqOnly?.name ?? branchNameOf(phone)?.name ?? `+91 ${formatPhone(phone)}`}?`,
      self
        ? hqOnly
          ? 'You work at no branch, so you’ll be signed out on every phone and can’t sign in any more. Another admin can add you back.'
          : 'You won’t see Mana Wash HQ or change services and prices any more. Another admin can add you back.'
        : hqOnly
          ? 'They work at no branch, so they’re signed out on every phone and can’t sign in any more.'
          : 'They keep running their branch, but can’t change services and prices for every branch any more.',
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Remove',
          style: 'destructive',
          onPress: () => {
            void (async () => {
              const message = await run(
                () => api.business.admins[':phone'].$delete({ param: { phone } }),
                'Admin removed',
              );
              if (message) setActionError(message);
              else if (self && hqOnly) void signOut();
              else if (self) navigation.goBack();
            })();
          },
        },
      ],
      { icon: <IconTrash size={26} color={colors.danger} /> },
    );
  };

  const openAdmin = (phone: string) => {
    const hqOnly = hqOnlyOf(phone);
    if (!hqOnly || hqOnly.pinSet) return removeAdmin(phone);
    showAlert(
      hqOnly.name,
      'Hasn’t signed in yet. Send the invite again so they have the app link and their steps.',
      [
        { text: 'Close', style: 'cancel' },
        { text: 'Remove', style: 'destructive', onPress: () => removeAdmin(phone) },
        {
          text: 'Send invite again',
          onPress: () => void sendInvite({ name: hqOnly.name, phone, role: 'owner', hasPin: false, hq: true }, null),
        },
      ],
    );
  };

  const publish = async () => {
    setBusy('publish');
    setActionError(null);
    const message = await run(() => api.business.publish.$post(), 'Every branch’s menu is being updated');
    setBusy(null);
    if (message) setActionError(message);
  };


  const importMenu = () => {
    showAlert(
      'Copy this branch’s menu into the price list?',
      'Each service here that the price list doesn’t have yet is added, with this branch’s prices as base prices for sizes that have none. Every branch then gets them.',
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Copy',
          onPress: () => {
            void (async () => {
              setBusy('import');
              setActionError(null);
              const message = await run(
                () => api.business.import.$post({ json: {} }),
                'Menu copied into the price list',
              );
              setBusy(null);
              if (message) setActionError(message);
            })();
          },
        },
      ],
    );
  };

  return (
    <ScreenContainer noPadding edges={['bottom']}>
      <PageHeader title="HQ settings" onBack={() => navigation.goBack()} />

      <ScrollView
        contentContainerStyle={styles.scroll}
        keyboardShouldPersistTaps="handled"
        showsVerticalScrollIndicator={false}
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={() => {
              setRefreshing(true);
              void load().finally(() => setRefreshing(false));
            }}
            tintColor={colors.indigo}
            colors={[colors.indigo]}
          />
        }
      >
        <PageHero
          label="Mana Wash business"
          value={catalog.business.name}
          pill={
            updating > 0
              ? { label: `Updating ${plural(updating, 'branch')}`, tone: 'warn' }
              : { label: 'Menus up to date', tone: 'good' }
          }
          stats={[
            { label: 'Branches', value: catalog.branches.length },
            { label: 'Services', value: activeServices.length },
            { label: 'Price books', value: catalog.priceBooks.length },
            { label: 'Admins', value: catalog.admins.length },
          ]}
        />

        <Text style={styles.sectionLabel}>Admins</Text>
        <Text style={styles.help}>
          Admins can change services, prices and rules for every branch.
        </Text>
        <View style={styles.band}>
          {catalog.admins.map((phone, i) => {
            const self = phone === user?.phone;
            const canRemove = catalog.admins.length > 1;
            const hqOnly = hqOnlyOf(phone);
            const atBranch = hqOnly ? null : branchNameOf(phone);
            const name = hqOnly?.name ?? atBranch?.name ?? null;
            const tappable = canRemove || (hqOnly != null && !hqOnly.pinSet);
            const meta = [
              self ? 'You' : null,
              `+91 ${formatPhone(phone)}`,
              hqOnly ? (hqOnly.pinSet ? null : 'hasn’t signed in yet') : atBranch ? `owner at ${atBranch.branch}` : null,
            ]
              .filter(Boolean)
              .join(' · ');
            return (
              <Pressable
                key={phone}
                onPress={tappable ? () => openAdmin(phone) : undefined}
                disabled={!tappable}
                style={({ pressed }) => [
                  styles.adminRow,
                  i < catalog.admins.length - 1 && styles.rowDivider,
                  pressed && tappable && styles.pressedRow,
                ]}
                accessibilityRole={tappable ? 'button' : undefined}
                accessibilityLabel={tappable ? `${name ?? `+91 ${formatPhone(phone)}`}. ${meta}` : undefined}
              >
                <Avatar name={name ?? phone} id={phone} size={42} />
                <View style={styles.rowCopy}>
                  <View style={styles.adminTitleRow}>
                    <Text style={styles.rowTitle} numberOfLines={1}>
                      {name ?? `+91 ${formatPhone(phone)}`}
                    </Text>
                    {hqOnly ? (
                      <View style={styles.hqTag}>
                        <Text style={styles.hqTagText}>HQ only</Text>
                      </View>
                    ) : null}
                  </View>
                  <Text style={styles.rowMeta} numberOfLines={1}>
                    {name ? meta : self ? 'You' : 'Business admin'}
                  </Text>
                </View>
                {hqOnly && !hqOnly.pinSet ? (
                  <IconWhatsApp size={20} />
                ) : canRemove ? (
                  <IconTrash size={16} color={colors.danger} />
                ) : null}
              </Pressable>
            );
          })}
        </View>

        <View style={styles.addAdmin}>
          <PhoneField
            label="Add an admin"
            digits={adminPhone}
            onChangeDigits={(d) => {
              setAdminPhone(d);
              if (needName) setNeedName(false);
              if (adminError) setAdminError(null);
            }}
            normalize={normalizePhone}
            error={needName ? null : adminError}
            onSubmit={() => void addAdmin()}
          />
          {needName ? (
            <View style={styles.hqOnlyBox}>
              <Text style={styles.hqOnlyTitle}>Not on any branch team</Text>
              <Text style={styles.hqOnlyText}>
                They’ll get an HQ-only sign-in: the app opens straight on Mana Wash HQ, with no branch screens. They
                confirm their number with a WhatsApp code and choose their own PIN.
              </Text>
              <TextField
                label="Their full name"
                value={adminName}
                onChangeText={(t) => {
                  setAdminName(t);
                  if (adminError) setAdminError(null);
                }}
                autoCapitalize="words"
                autoFocus
                maxLength={60}
                error={adminError}
                onSubmitEditing={() => void addAdmin()}
              />
            </View>
          ) : null}
          <Button
            label={needName ? 'Add and send invite on WhatsApp' : 'Add admin'}
            variant={needName ? 'primary' : 'secondary'}
            icon={
              needName ? <IconWhatsApp size={20} variant="mono" color={colors.white} /> : <IconPlus size={18} color={colors.indigo} />
            }
            loading={addingAdmin}
            onPress={() => void addAdmin()}
          />
          {needName ? <Button label="Cancel" variant="ghost" onPress={resetAddAdmin} /> : null}
        </View>

        <Text style={styles.sectionLabel}>Tools</Text>
        <View style={styles.band}>
          <NavRow
            icon={
              busy === 'publish' ? (
                <ActivityIndicator color={colors.indigo} />
              ) : (
                <IconSync size={18} color={colors.indigo} />
              )
            }
            title="Update every branch now"
            subtitle="Menus update by themselves — use this if one looks out of date"
            disabled={busy != null}
            onPress={() => void publish()}
          />
          <NavRow
            icon={
              busy === 'import' ? (
                <ActivityIndicator color={colors.indigo} />
              ) : (
                <IconPlus size={18} color={colors.indigo} />
              )
            }
            title="Copy this branch’s menu in"
            subtitle="Adds this branch’s own services to the price list"
            last
            disabled={busy != null}
            onPress={importMenu}
          />
        </View>

        {actionError ? <Text style={styles.error}>{actionError}</Text> : null}
        <View style={styles.bottomPad} />
      </ScrollView>

      <NameSheet
        visible={renaming}
        title="Business name"
        label="Name"
        initial={catalog.business.name}
        maxLength={80}
        onClose={() => setRenaming(false)}
        onSave={async (name) => {
          const message = await run(() => api.business.$patch({ json: { name } }), 'Name saved');
          if (!message) setRenaming(false);
          return message;
        }}
      />
    </ScreenContainer>
  );
}

const styles = StyleSheet.create({
  adminRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm + 4,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm + 6,
    backgroundColor: colors.white,
  },
  band: look.card,
  sectionLabel: look.section,
  rowMeta: look.rowMeta,
  rowTitle: look.rowTitle,
  rowCopy: { flex: 1, gap: 3, minWidth: 0 },
  rowDivider: look.divider,
  row: look.row,
  scroll: { paddingBottom: spacing.xxl, gap: spacing.md },
  centerPad: { padding: spacing.lg, gap: spacing.md, alignItems: 'center' },
  loading: { marginTop: spacing.xl },
  pressedRow: { backgroundColor: colors.surface },
  btnOff: { opacity: 0.45 },
  bottomPad: { height: spacing.lg },
  error: { ...typography.label, color: colors.danger, textAlign: 'center', paddingHorizontal: spacing.md },
  help: look.help,

  addAdmin: { gap: spacing.sm, paddingHorizontal: spacing.md },
  adminTitleRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.xs + 2 },
  hqTag: {
    borderRadius: 999,
    backgroundColor: colors.indigoPale,
    paddingHorizontal: 8,
    paddingVertical: 2,
  },
  hqTagText: { ...typography.label, color: colors.indigo, fontSize: 11 },
  hqOnlyBox: {
    gap: spacing.sm,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: colors.indigoMist,
    backgroundColor: colors.indigoPale,
    padding: spacing.md,
  },
  hqOnlyTitle: { ...typography.bodyStrong, color: colors.indigo, fontSize: 15 },
  hqOnlyText: { ...typography.caption, color: colors.slateDeep, letterSpacing: 0, lineHeight: 18 },
});
