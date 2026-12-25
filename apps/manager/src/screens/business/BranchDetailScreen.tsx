import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ActivityIndicator,
  Linking,
  LayoutAnimation,
  Platform,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  UIManager,
  View,
} from 'react-native';
import LinearGradient from 'react-native-linear-gradient';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import type { InferResponseType } from 'hono/client';
import {
  Avatar,
  BottomSheet,
  Button,
  IconCheck,
  IconPhone,
  IconPlus,
  IconStore,
  IconTag,
  IconUsers,
  IconWhatsApp,
  ScreenContainer,
  TextField,
  brandGradients,
  colors,
  showAlert,
  spacing,
  typography,
} from '@mana/ui';
import { HeroPill, PageHero } from '../../components/page/PageHero';
import { look } from '../../components/page/look';
import { PageHeader } from '../../components/page/PageHeader';
import {
  ALL_BRANCH_SERVICES,
  BRANCH_STATUS_LABEL,
  BRANCH_STATUS_REASON_MAX,
  BRANCH_STATUS_REASON_MIN,
  USER_ROLE_LABEL,
  isValidPhone,
  normalizePhone,
  type BranchServices,
  type BranchStatus,
} from '@mana/domain';
import { api } from '../../api/client';
import { formatDateTime, formatRupees } from '../../utils/format';
import { sendInvite } from '../../utils/teamInvite';
import type { RootStackParamList } from '../../navigation/RootNavigator';
import { plural, useCatalog, type Catalog } from './shared';
import { AgreementServices } from '../../components/AgreementServices';
import { BranchMenuPane } from './BranchMenuPane';
import { BranchVehiclesPane } from './BranchVehiclesPane';
import { Tabs } from '../../components/page/Tabs';

if (Platform.OS === 'android' && UIManager.setLayoutAnimationEnabledExperimental) {
  UIManager.setLayoutAnimationEnabledExperimental(true);
}

type Props = NativeStackScreenProps<RootStackParamList, 'BusinessBranch'>;
type Branch = Catalog['branches'][number];
type Owner = Branch['owners'][number];
type Overview = InferResponseType<(typeof api)['business']['overview']['$get'], 200>;
type TeamMember = InferResponseType<(typeof api)['business']['branches'][':id']['team']['$get'], 200>['team'][number];
type StatusEvent = InferResponseType<(typeof api)['business']['branches'][':id']['status']['$get'], 200>['history'][number];
type Workspace = 'today' | 'team' | 'menu' | 'vehicles' | 'prices' | 'services';

const DEFAULT_BOOK = 'default';

const STATUS_VERB: Record<BranchStatus, string> = {
  active: 'Reopened',
  paused: 'Paused',
  closed: 'Closed',
};

function formatPhone(p: string) {
  return p.length === 10 ? `${p.slice(0, 5)} ${p.slice(5)}` : p;
}

function animateWorkspace() {
  LayoutAnimation.configureNext({
    duration: 220,
    update: { type: LayoutAnimation.Types.easeInEaseOut },
  });
}

/**
 * One branch for Mana Wash HQ — a command surface for the day, the people who run it,
 * and the prices it sells at.
 */
export function BranchDetailScreen({ navigation, route }: Props) {
  const { branchId } = route.params;
  const { catalog, error, load, run } = useCatalog();
  const [overview, setOverview] = useState<Overview | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const [workspace, setWorkspace] = useState<Workspace>('today');
  const [bookId, setBookId] = useState(DEFAULT_BOOK);
  const [addingOwner, setAddingOwner] = useState(false);
  const [ownerName, setOwnerName] = useState('');
  const [ownerPhone, setOwnerPhone] = useState('');
  const [busy, setBusy] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [statusSheet, setStatusSheet] = useState<'paused' | 'closed' | null>(null);
  const [history, setHistory] = useState<StatusEvent[] | null>(null);
  const [team, setTeam] = useState<TeamMember[] | null>(null);
  const [agreement, setAgreement] = useState<BranchServices>(ALL_BRANCH_SERVICES);

  const reloadOverview = useCallback(async () => {
    try {
      const res = await api.business.overview.$get();
      if (res.ok) setOverview(await res.json());
    } catch {
      // Offline.
    }
  }, []);

  const loadHistory = useCallback(async () => {
    try {
      const res = await api.business.branches[':id'].status.$get({ param: { id: branchId } });
      if (res.ok) setHistory((await res.json()).history);
    } catch {
      // Offline.
    }
  }, [branchId]);

  const loadTeam = useCallback(async () => {
    try {
      const res = await api.business.branches[':id'].team.$get({ param: { id: branchId } });
      if (res.ok) setTeam((await res.json()).team);
    } catch {
      // Offline.
    }
  }, [branchId]);

  useEffect(() => {
    void reloadOverview();
    void loadHistory();
    void loadTeam();
  }, [reloadOverview, loadHistory, loadTeam]);

  const branch = catalog?.branches.find((b) => b.id === branchId) ?? null;
  const numbers = overview?.branches.find((b) => b.id === branchId);
  const signedInHere = branchId === overview?.currentShopId;

  const allowed = branch?.services.allowed;
  useEffect(() => {
    if (allowed) setAgreement(allowed);
  }, [allowed]);

  useEffect(() => {
    if (!branch) return;
    setBookId(branch.priceBookId ?? DEFAULT_BOOK);
    setFormError(null);
  }, [branch?.id, branch?.priceBookId]);

  useEffect(() => {
    void loadHistory();
  }, [branch?.status, loadHistory]);

  const bookOptions = useMemo(() => {
    if (!catalog) return [];
    const using = (id: string | null) => catalog.branches.filter((br) => (br.priceBookId ?? null) === id).length;
    const fallback = catalog.priceBooks.find((b) => b.isDefault);
    return [
      {
        value: DEFAULT_BOOK,
        label: fallback?.name ?? 'Standard',
        hint: `The business’s main prices · ${plural(using(null) + (fallback ? using(fallback.id) : 0), 'branch')}`,
      },
      ...catalog.priceBooks
        .filter((b) => !b.isDefault)
        .map((b) => ({ value: b.id, label: b.name, hint: `Any branch can use it · ${plural(using(b.id), 'branch')}` })),
    ];
  }, [catalog]);


  if (!catalog) {
    return (
      <ScreenContainer noPadding edges={['bottom']}>
        <PageHeader title="Branch" onBack={() => navigation.goBack()} />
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

  if (!branch) {
    return (
      <ScreenContainer noPadding edges={['bottom']}>
        <PageHeader title="Branch" onBack={() => navigation.goBack()} />
        <View style={styles.centerPad}>
          <Text style={styles.emptyTitle}>Branch not found</Text>
          <Button label="Back" onPress={() => navigation.goBack()} />
        </View>
      </ScreenContainer>
    );
  }

  const selectedBook = bookOptions.find((b) => b.value === bookId) ?? bookOptions[0]!;
  const phone = normalizePhone(ownerPhone);

  const onStatus = async (status: BranchStatus, reason?: string) => {
    const message = await run(
      () =>
        api.business.branches[':id'].status.$patch({
          param: { id: branch.id },
          json: reason ? { status, reason } : { status },
        }),
      `${branch.name} is now ${BRANCH_STATUS_LABEL[status].toLowerCase()}`,
    );
    if (!message) {
      void reloadOverview();
      void loadHistory();
    }
    return message;
  };

  const addOwner = async () => {
    if (!ownerName.trim()) return setFormError('Enter the owner’s name.');
    if (!isValidPhone(phone)) return setFormError('Enter a 10-digit mobile number.');
    setBusy(true);
    setFormError(null);
    const out: { owner?: { name: string; hasPin: boolean } } = {};
    const message = await run(async () => {
      const res = await api.business.branches[':id'].owners.$post({
        param: { id: branch.id },
        json: { name: ownerName.trim(), phone },
      });
      if (res.status === 201) out.owner = await res.json();
      return res;
    }, `${ownerName.trim()} is now an owner`);
    setBusy(false);
    if (message) return setFormError(message);
    setOwnerName('');
    setOwnerPhone('');
    setAddingOwner(false);
    void sendInvite(
      { name: out.owner?.name ?? ownerName.trim(), phone, role: 'owner', hasPin: out.owner?.hasPin ?? false },
      branch.name,
    );
  };

  const removeOwner = (owner: Owner) => {
    showAlert(`Remove ${owner.name} as owner?`, 'They’re signed out of this branch straight away.', [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Remove',
        style: 'destructive',
        onPress: () => {
          void (async () => {
            setBusy(true);
            const message = await run(
              () =>
                api.business.branches[':id'].owners[':userId'].$delete({
                  param: { id: branch.id, userId: owner.id },
                }),
              `${owner.name} removed`,
            );
            setBusy(false);
            if (message) setFormError(message);
          })();
        },
      },
    ]);
  };

  const resetPin = (person: { id: string; name: string }, done?: () => void) => {
    showAlert(
      `Reset ${person.name}’s PIN?`,
      'They’re signed out everywhere. They confirm by WhatsApp and choose a new PIN.',
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Reset PIN',
          style: 'destructive',
          onPress: () => {
            void (async () => {
              setBusy(true);
              const message = await run(
                () =>
                  api.business.branches[':id'].team[':userId']['reset-pin'].$post({
                    param: { id: branch.id, userId: person.id },
                  }),
                `${person.name}’s PIN reset`,
              );
              setBusy(false);
              if (message) setFormError(message);
              else done?.();
            })();
          },
        },
      ],
    );
  };

  const savePrices = async () => {
    setBusy(true);
    setFormError(null);
    const message = await run(
      () =>
        api.business.branches[':id'].$patch({
          param: { id: branch.id },
          json: {
            priceBookId: bookId === DEFAULT_BOOK ? null : bookId,
            priceZoneId: null,
          },
        }),
      `${branch.name} prices updated`,
    );
    setBusy(false);
    if (message) setFormError(message);
  };

  const saveServices = async () => {
    setBusy(true);
    setFormError(null);
    const message = await run(
      () => api.business.branches[':id'].services.$put({ param: { id: branch.id }, json: agreement }),
      `${branch.name} services updated`,
    );
    setBusy(false);
    if (message) setFormError(message);
  };

  const refresh = async () => {
    setRefreshing(true);
    await Promise.all([load(), reloadOverview(), loadHistory(), loadTeam()]);
    setRefreshing(false);
  };

  const switchWorkspace = (next: Workspace) => {
    if (next === workspace) return;
    animateWorkspace();
    setWorkspace(next);
  };

  return (
    <ScreenContainer noPadding edges={['bottom']}>
      <PageHeader title="Branch" onBack={() => navigation.goBack()} />

      <ScrollView
        contentContainerStyle={styles.scroll}
        keyboardShouldPersistTaps="handled"
        showsVerticalScrollIndicator={false}
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={() => void refresh()}
            tintColor={colors.indigo}
            colors={[colors.indigo]}
          />
        }
      >
        <PageHero
          label={[branch.city || 'Mana Wash', branch.code].join(' · ')}
          value={branch.name}
          note={branch.status !== 'active' ? branch.statusReason : null}
          pill={{
            label: BRANCH_STATUS_LABEL[branch.status],
            tone: branch.status === 'active' ? 'good' : branch.status === 'paused' ? 'warn' : 'plain',
          }}
          stats={[
            { label: 'Paid today', value: numbers ? formatRupees(numbers.today.takings) : '—' },
            { label: 'Washes', value: numbers ? numbers.today.washes : '—' },
            { label: 'In bay', value: numbers ? numbers.openWashes : '—' },
            { label: 'This month', value: numbers ? formatRupees(numbers.month.takings) : '—' },
          ]}
        >
          {!branch.upToDate || signedInHere ? (
            <View style={styles.heroPills}>
              {!branch.upToDate ? <HeroPill label="Menu updating" tone="warn" /> : null}
              {signedInHere ? <HeroPill label="You’re here" /> : null}
            </View>
          ) : null}
        </PageHero>

        <Tabs scroll inset
          items={[
            { key: 'today' as const, label: 'Today' },
            { key: 'team' as const, label: 'Team' },
            { key: 'menu' as const, label: 'Services' },
            { key: 'vehicles' as const, label: 'Vehicles' },
            { key: 'prices' as const, label: 'Prices' },
            { key: 'services' as const, label: 'Agreement' },
          ]}
          value={workspace}
          onChange={switchWorkspace}
        />

        {workspace === 'today' ? (
          <TodayPane
            branch={branch}
            busy={busy}
            signedInHere={signedInHere}
            history={history}
            owners={branch.owners}
            teamCount={numbers?.team ?? team?.length ?? 0}
            bookLabel={selectedBook.label}
            bookHint={selectedBook.hint}
            onReopen={() =>
              showAlert(`Reopen ${branch.name}?`, 'The team can sign in and start washes again.', [
                { text: 'Cancel', style: 'cancel' },
                { text: 'Reopen', onPress: () => void onStatus('active') },
              ])
            }
            onPause={() => setStatusSheet('paused')}
            onClose={() => setStatusSheet('closed')}
            onTeam={() => switchWorkspace('team')}
            onPrices={() => switchWorkspace('prices')}
          />
        ) : null}

        {workspace === 'team' ? (
          <TeamPane
            owners={branch.owners}
            team={team}
            busy={busy}
            onAddOwner={() => {
              setFormError(null);
              setAddingOwner(true);
            }}
            onRemoveOwner={removeOwner}
            onResetPin={resetPin}
            onReloadTeam={() => void loadTeam()}
          />
        ) : null}

        {workspace === 'menu' ? <BranchMenuPane catalog={catalog} branch={branch} run={run} /> : null}
        {workspace === 'vehicles' ? (
          <BranchVehiclesPane
            catalog={catalog}
            branchName={branch.name}
            value={branch.vehicles}
            onSave={(next, what) =>
              run(
                () => api.business.branches[':id'].vehicles.$put({ param: { id: branch.id }, json: { bodyTypeIds: next } }),
                `${what} at ${branch.name}`,
              )
            }
          />
        ) : null}

        {workspace === 'prices' ? (
          <PricesPane
            bookId={bookId}
            bookOptions={bookOptions}
            busy={busy}
            error={formError}
            ownPrices={branch.ownPrices}
            onBook={setBookId}
            onSave={() => void savePrices()}
          />
        ) : null}

        {workspace === 'services' ? (
          <View style={styles.pane}>
            <Text style={styles.sectionTitle}>Services in the agreement</Text>
            <Text style={styles.hint}>What this branch may offer. Its owner switches these on and off; never anything outside them.</Text>
            <AgreementServices value={agreement} onChange={setAgreement} disabled={busy} live={branch.services.live} />
            {formError ? <Text style={styles.error}>{formError}</Text> : null}
            <Pressable
              onPress={() => void saveServices()}
              disabled={busy || (agreement.hub === branch.services.allowed.hub && agreement.community === branch.services.allowed.community && agreement.doorstep === branch.services.allowed.doorstep)}
              style={({ pressed }) => [pressed && styles.pressed]}
            >
              <LinearGradient
                colors={brandGradients.primary.colors as unknown as string[]}
                start={brandGradients.primary.start}
                end={brandGradients.primary.end}
                style={styles.saveBtn}
              >
                {busy ? <ActivityIndicator color={colors.white} /> : <Text style={styles.saveBtnText}>Save services</Text>}
              </LinearGradient>
            </Pressable>
          </View>
        ) : null}

        {formError && workspace !== 'prices' && workspace !== 'services' ? <Text style={styles.error}>{formError}</Text> : null}
        <View style={styles.bottomPad} />
      </ScrollView>

      <StatusReasonSheet
        target={statusSheet}
        branchName={branch.name}
        busy={busy}
        onClose={() => setStatusSheet(null)}
        onConfirm={async (status, reason) => {
          setBusy(true);
          const message = await onStatus(status, reason);
          setBusy(false);
          if (!message) setStatusSheet(null);
          return message;
        }}
      />

      <BottomSheet
        visible={addingOwner}
        onClose={() => setAddingOwner(false)}
        dismissable={!busy}
        title="Add an owner"
        subtitle="We’ll open WhatsApp with an invite and the steps for them."
        footer={
          <Button
            label="Add owner and send invite"
            size="lg"
            icon={<IconWhatsApp size={20} variant="mono" color={colors.white} />}
            loading={busy}
            onPress={() => void addOwner()}
          />
        }
      >
        <TextField
          label="Name"
          placeholder="Ravi Kumar"
          value={ownerName}
          onChangeText={setOwnerName}
          maxLength={60}
          autoCapitalize="words"
        />
        <TextField
          label="Mobile number"
          placeholder="98765 43210"
          value={ownerPhone}
          onChangeText={setOwnerPhone}
          keyboardType="phone-pad"
          maxLength={14}
        />
        {formError ? <Text style={styles.error}>{formError}</Text> : null}
      </BottomSheet>
    </ScreenContainer>
  );
}

function TodayPane({
  branch,
  busy,
  signedInHere,
  history,
  owners,
  teamCount,
  bookLabel,
  bookHint,
  onReopen,
  onPause,
  onClose,
  onTeam,
  onPrices,
}: {
  branch: Branch;
  busy: boolean;
  signedInHere: boolean;
  history: StatusEvent[] | null;
  owners: Owner[];
  teamCount: number;
  bookLabel: string;
  bookHint: string;
  onReopen: () => void;
  onPause: () => void;
  onClose: () => void;
  onTeam: () => void;
  onPrices: () => void;
}) {
  return (
    <View style={styles.pane}>
      {/* Command row */}
      <View style={styles.command}>
        {branch.status !== 'active' ? (
          <Pressable
            onPress={onReopen}
            disabled={busy}
            style={({ pressed }) => [styles.commandPrimary, busy && styles.btnOff, pressed && styles.pressed]}
          >
            <LinearGradient
              colors={brandGradients.primary.colors as unknown as string[]}
              start={brandGradients.primary.start}
              end={brandGradients.primary.end}
              style={styles.commandPrimaryFill}
            >
              <IconCheck size={16} color={colors.white} />
              <Text style={styles.commandPrimaryText}>Reopen branch</Text>
            </LinearGradient>
          </Pressable>
        ) : (
          <Pressable
            onPress={onPause}
            disabled={busy}
            style={({ pressed }) => [styles.commandSecondary, busy && styles.btnOff, pressed && styles.pressed]}
          >
            <Text style={styles.commandSecondaryText}>Pause this branch</Text>
          </Pressable>
        )}
        {branch.status !== 'closed' && !signedInHere ? (
          <Pressable
            onPress={onClose}
            disabled={busy}
            style={({ pressed }) => [styles.commandGhost, busy && styles.btnOff, pressed && styles.pressed]}
          >
            <Text style={styles.commandGhostText}>Close</Text>
          </Pressable>
        ) : null}
      </View>
      {signedInHere && branch.status !== 'closed' ? (
        <Text style={styles.hint}>Switch to another branch before you can close this one.</Text>
      ) : null}

      {/* Snapshot cards */}
      <View style={styles.snapRow}>
        <Pressable onPress={onTeam} style={({ pressed }) => [styles.snapCard, pressed && styles.pressed]}>
          <View style={styles.snapTop}>
            <Text style={styles.snapLabel}>Team</Text>
            <IconUsers size={16} color={colors.indigo} />
          </View>
          <View style={styles.facePile}>
            {owners.slice(0, 3).map((o, i) => (
              <View key={o.id} style={[styles.face, { marginLeft: i === 0 ? 0 : -10, zIndex: 3 - i }]}>
                <Avatar name={o.name} id={o.id} size={34} />
              </View>
            ))}
            {owners.length === 0 ? (
              <View style={styles.faceEmpty}>
                <IconPlus size={14} color={colors.indigo} />
              </View>
            ) : null}
          </View>
          <Text style={styles.snapValue}>
            {plural(owners.length, 'owner')}
            {teamCount ? ` · ${teamCount === 1 ? '1 person' : `${teamCount} people`}` : ''}
          </Text>
        </Pressable>

        <Pressable onPress={onPrices} style={({ pressed }) => [styles.snapCard, pressed && styles.pressed]}>
          <View style={styles.snapTop}>
            <Text style={styles.snapLabel}>Selling at</Text>
            <IconTag size={16} color={colors.indigo} />
          </View>
          <Text style={styles.snapBook} numberOfLines={1}>
            {bookLabel}
          </Text>
          <Text style={styles.snapValue} numberOfLines={1}>
            {bookHint}
          </Text>
        </Pressable>
      </View>

      {history && history.length > 0 ? (
        <View style={styles.story}>
          <Text style={styles.sectionTitle}>Status story</Text>
          {history.slice(0, 4).map((h, i, arr) => (
            <View key={h.createdAt} style={styles.storyRow}>
              <View style={styles.storyRail}>
                <View
                  style={[
                    styles.storyDot,
                    {
                      backgroundColor:
                        h.status === 'active' ? colors.teal : h.status === 'paused' ? colors.amber : colors.slate,
                    },
                  ]}
                />
                {i < arr.length - 1 ? <View style={styles.storyLine} /> : null}
              </View>
              <View style={styles.storyBody}>
                <Text style={styles.storyTitle}>{STATUS_VERB[h.status as BranchStatus] ?? h.status}</Text>
                <Text style={styles.storyMeta}>
                  {formatDateTime(h.createdAt)} · +91 {formatPhone(h.changedByPhone)}
                </Text>
                {h.reason ? <Text style={styles.storyReason}>{h.reason}</Text> : null}
              </View>
            </View>
          ))}
        </View>
      ) : null}
    </View>
  );
}

function TeamPane({
  owners,
  team,
  busy,
  onAddOwner,
  onRemoveOwner,
  onResetPin,
  onReloadTeam,
}: {
  owners: Owner[];
  team: TeamMember[] | null;
  busy: boolean;
  onAddOwner: () => void;
  onRemoveOwner: (owner: Owner) => void;
  onResetPin: (person: { id: string; name: string }, done?: () => void) => void;
  onReloadTeam: () => void;
}) {
  return (
    <View style={styles.pane}>
      <View style={styles.sectionHead}>
        <Text style={styles.sectionTitle}>Owners</Text>
        <Pressable onPress={onAddOwner} style={({ pressed }) => [styles.addPill, pressed && styles.pressed]}>
          <IconPlus size={14} color={colors.white} />
          <Text style={styles.addPillText}>Add</Text>
        </Pressable>
      </View>

      {owners.length === 0 ? (
        <Pressable onPress={onAddOwner} style={({ pressed }) => [styles.emptyInvite, pressed && styles.pressed]}>
          <IconStore size={22} color={colors.indigo} />
          <View style={styles.flex}>
            <Text style={styles.emptyInviteTitle}>No owner yet</Text>
            <Text style={styles.emptyInviteBody}>Add someone who can run this branch day to day.</Text>
          </View>
        </Pressable>
      ) : (
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.portraitRow}>
          {owners.map((o) => (
            <View key={o.id} style={styles.portrait}>
              <Avatar name={o.name} id={o.id} size={64} />
              <Text style={styles.portraitName} numberOfLines={1}>
                {o.name}
              </Text>
              <Text style={styles.portraitMeta} numberOfLines={1}>
                +91 {formatPhone(o.phone)}
              </Text>
              <View style={styles.portraitActions}>
                <Pressable
                  onPress={() => void Linking.openURL(`tel:+91${o.phone}`)}
                  style={({ pressed }) => [styles.portraitBtn, pressed && styles.pressed]}
                >
                  <IconPhone size={14} color={colors.indigo} />
                </Pressable>
                {o.pinSet ? (
                  <Pressable
                    onPress={() => onResetPin(o)}
                    disabled={busy}
                    style={({ pressed }) => [styles.portraitBtn, busy && styles.btnOff, pressed && styles.pressed]}
                  >
                    <Text style={styles.portraitBtnText}>PIN</Text>
                  </Pressable>
                ) : null}
                <Pressable
                  onPress={() => onRemoveOwner(o)}
                  disabled={busy}
                  style={({ pressed }) => [styles.portraitBtnDanger, busy && styles.btnOff, pressed && styles.pressed]}
                >
                  <Text style={styles.portraitBtnDangerText}>Remove</Text>
                </Pressable>
              </View>
            </View>
          ))}
        </ScrollView>
      )}

      {team && team.length > 0 ? (
        <>
          <Text style={[styles.sectionTitle, styles.sectionGap]}>Managers & staff</Text>
          <Text style={styles.hint}>Reset a PIN here when they also work at another branch.</Text>
          <View style={styles.listCard}>
            {team.map((m, i) => (
              <View key={m.id} style={[styles.listRow, i > 0 && styles.listDivider]}>
                <Avatar name={m.name} id={m.id} size={44} muted={!m.active} />
                <View style={styles.flex}>
                  <Text style={styles.listName}>{m.name}</Text>
                  <Text style={styles.listMeta}>
                    {USER_ROLE_LABEL[m.role]} · +91 {formatPhone(m.phone)}
                    {!m.pinSet ? ' · no PIN' : ''}
                  </Text>
                </View>
                <Pressable
                  onPress={() => void Linking.openURL(`tel:+91${m.phone}`)}
                  style={({ pressed }) => [styles.roundBtn, pressed && styles.pressed]}
                >
                  <IconPhone size={15} color={colors.indigo} />
                </Pressable>
                {m.pinSet ? (
                  <Pressable
                    onPress={() => onResetPin(m, onReloadTeam)}
                    disabled={busy}
                    style={({ pressed }) => [styles.textBtn, busy && styles.btnOff, pressed && styles.pressed]}
                  >
                    <Text style={styles.textBtnIndigo}>Reset PIN</Text>
                  </Pressable>
                ) : null}
              </View>
            ))}
          </View>
        </>
      ) : null}
    </View>
  );
}

function PricesPane({
  bookId,
  bookOptions,
  busy,
  error,
  ownPrices,
  onBook,
  onSave,
}: {
  bookId: string;
  bookOptions: { value: string; label: string; hint: string }[];
  busy: boolean;
  error: string | null;
  /** Shop prices (per vehicle) the branch's owner set themselves. */
  ownPrices: number;
  onBook: (id: string) => void;
  onSave: () => void;
}) {
  const book = bookOptions.find((o) => o.value === bookId) ?? bookOptions[0]!;

  return (
    <View style={styles.pane}>
      <Text style={styles.sectionTitle}>How this branch prices</Text>
      <Text style={styles.hint}>The price book its menu is built from, for New Wash and WhatsApp.</Text>
      <Text style={styles.hint}>
        {ownPrices > 0
          ? `Its owner set their own shop price for ${ownPrices} ${ownPrices === 1 ? 'vehicle' : 'vehicles'}, within your pricing rules; the rest are the book’s.`
          : 'Every shop price is the book’s: its owner hasn’t changed any.'}
      </Text>

      {/* Equation preview */}
      <View style={styles.equation}>
        <View style={[styles.ticket, styles.ticketBook]}>
          <Text style={styles.ticketEyebrow}>Book</Text>
          <Text style={styles.ticketTitle} numberOfLines={2}>
            {book.label}
          </Text>
          <Text style={styles.ticketHint}>{book.hint}</Text>
        </View>
      </View>

      <Text style={[styles.sectionTitle, styles.sectionGap]}>Price book</Text>
      <View style={styles.listCard}>
        {bookOptions.map((o, i) => {
          const on = o.value === bookId;
          return (
            <Pressable
              key={o.value}
              onPress={() => onBook(o.value)}
              style={({ pressed }) => [styles.pickRow, i > 0 && styles.listDivider, on && styles.pickRowOn, pressed && styles.pressed]}
            >
              <View style={styles.flex}>
                <Text style={[styles.pickLabel, on && styles.pickLabelOn]}>{o.label}</Text>
                <Text style={styles.pickHint}>{o.hint}</Text>
              </View>
              <View style={[styles.radio, on && styles.radioOn]}>
                {on ? <IconCheck size={12} color={colors.white} /> : null}
              </View>
            </Pressable>
          );
        })}
      </View>


      {error ? <Text style={styles.error}>{error}</Text> : null}
      <Pressable onPress={onSave} disabled={busy} style={({ pressed }) => [pressed && styles.pressed]}>
        <LinearGradient
          colors={brandGradients.primary.colors as unknown as string[]}
          start={brandGradients.primary.start}
          end={brandGradients.primary.end}
          style={styles.saveBtn}
        >
          {busy ? (
            <ActivityIndicator color={colors.white} />
          ) : (
            <Text style={styles.saveBtnText}>Save prices</Text>
          )}
        </LinearGradient>
      </Pressable>
    </View>
  );
}

function StatusReasonSheet({
  target,
  branchName,
  busy,
  onClose,
  onConfirm,
}: {
  target: 'paused' | 'closed' | null;
  branchName: string;
  busy: boolean;
  onClose: () => void;
  onConfirm: (status: BranchStatus, reason: string) => Promise<string | null>;
}) {
  const [reason, setReason] = useState('');
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!target) return;
    setReason('');
    setError(null);
  }, [target]);

  const confirm = () => {
    if (!target) return;
    const why = reason.trim();
    if (why.length < BRANCH_STATUS_REASON_MIN) return setError('Say why, so the branch team knows.');
    showAlert(
      target === 'paused' ? `Pause ${branchName}?` : `Close ${branchName}?`,
      target === 'paused'
        ? 'No new washes can start. Open washes today can still be finished and paid.'
        : 'Everyone is signed out and can’t sign in. You can reopen later.',
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: target === 'paused' ? 'Pause' : 'Close',
          style: 'destructive',
          onPress: () => {
            void (async () => {
              const message = await onConfirm(target, why);
              if (message) setError(message);
            })();
          },
        },
      ],
    );
  };

  return (
    <BottomSheet
      visible={target != null}
      onClose={onClose}
      dismissable={!busy}
      title={target === 'paused' ? 'Pause branch' : 'Close branch'}
      subtitle="The branch team sees this reason."
      footer={
        <Button
          label={target === 'paused' ? 'Pause branch' : 'Close branch'}
          variant="danger"
          size="lg"
          loading={busy}
          onPress={confirm}
        />
      }
    >
      <TextField
        label={target === 'paused' ? 'Why pause it?' : 'Why close it?'}
        placeholder={target === 'paused' ? 'Water supply repair, back Monday' : 'Lease ended'}
        value={reason}
        onChangeText={setReason}
        maxLength={BRANCH_STATUS_REASON_MAX}
      />
      {error ? <Text style={styles.error}>{error}</Text> : null}
    </BottomSheet>
  );
}

const styles = StyleSheet.create({
  scroll: { paddingBottom: spacing.xxl },
  centerPad: { padding: spacing.lg, gap: spacing.md, alignItems: 'center' },
  loading: { marginTop: spacing.xl },
  pressed: { opacity: 0.78 },
  btnOff: { opacity: 0.45 },
  flex: { flex: 1, minWidth: 0 },
  bottomPad: { height: spacing.xl },
  error: { ...typography.label, color: colors.danger, textAlign: 'center', marginHorizontal: spacing.md },
  emptyTitle: look.emptyTitle,
  hint: {
    ...typography.caption,
    fontSize: 13,
    color: colors.slateDeep,
    letterSpacing: 0,
    lineHeight: 18,
    paddingHorizontal: spacing.md,
  },

  heroPills: { flexDirection: 'row', gap: 8 },

  pane: { gap: spacing.md, paddingTop: spacing.md },
  sectionHead: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingRight: spacing.md,
  },
  sectionTitle: look.section,
  sectionGap: { marginTop: spacing.sm },

  command: { flexDirection: 'row', gap: 10, paddingHorizontal: spacing.md },
  commandPrimary: { flex: 1 },
  commandPrimaryFill: {
    height: 52,
    borderRadius: 18,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
  },
  commandPrimaryText: { ...typography.bodyStrong, color: colors.white, fontSize: 15.5 },
  commandSecondary: {
    flex: 1,
    height: 50,
    borderRadius: 16,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.white,
    borderWidth: 1.5,
    borderColor: '#CBD3F5',
  },
  commandSecondaryText: { ...typography.bodyStrong, color: colors.indigo, fontSize: 15.5 },
  commandGhost: {
    height: 52,
    paddingHorizontal: 18,
    borderRadius: 18,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.dangerPale,
  },
  commandGhostText: { ...typography.bodyStrong, color: colors.danger, fontSize: 15 },

  snapRow: { flexDirection: 'row', gap: 10, paddingHorizontal: spacing.md },
  snapCard: {
    flex: 1,
    backgroundColor: colors.white,
    borderRadius: 22,
    padding: spacing.md,
    gap: 8,
    borderWidth: 1,
    borderColor: colors.border,
    minHeight: 132,
  },
  snapTop: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  snapLabel: { ...typography.caption, fontSize: 12, color: colors.slate, letterSpacing: 0.3, fontWeight: '700' },
  snapBook: { ...typography.heading, fontSize: 18, color: colors.ink, letterSpacing: -0.3 },
  snapValue: { ...typography.caption, fontSize: 12.5, color: colors.slateDeep, letterSpacing: 0, lineHeight: 17 },
  facePile: { flexDirection: 'row', alignItems: 'center', height: 34 },
  face: { borderRadius: 18, borderWidth: 2, borderColor: colors.white },
  faceEmpty: {
    width: 34,
    height: 34,
    borderRadius: 17,
    backgroundColor: colors.indigoPale,
    alignItems: 'center',
    justifyContent: 'center',
  },

  story: { gap: 2, paddingHorizontal: spacing.md },
  storyRow: { flexDirection: 'row', gap: spacing.sm },
  storyRail: { width: 14, alignItems: 'center' },
  storyDot: { width: 10, height: 10, borderRadius: 5, marginTop: 5 },
  storyLine: { flex: 1, width: 2, backgroundColor: colors.border, marginVertical: 2 },
  storyBody: { flex: 1, paddingBottom: spacing.md, gap: 2 },
  storyTitle: { ...typography.bodyStrong, fontSize: 14.5, color: colors.ink, fontWeight: '700' },
  storyMeta: { ...typography.caption, fontSize: 12, color: colors.slate, letterSpacing: 0 },
  storyReason: { ...typography.caption, fontSize: 12.5, color: colors.slateDeep, letterSpacing: 0, marginTop: 2 },

  addPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 12,
    height: 32,
    borderRadius: 16,
    backgroundColor: colors.indigoTile,
  },
  addPillText: { ...typography.label, color: colors.white, fontWeight: '800', fontSize: 13 },
  emptyInvite: {
    marginHorizontal: spacing.md,
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    padding: spacing.md,
    borderRadius: 22,
    backgroundColor: colors.indigoPale,
  },
  emptyInviteTitle: { ...typography.bodyStrong, fontSize: 15, color: colors.ink, fontWeight: '800' },
  emptyInviteBody: { ...typography.caption, fontSize: 12.5, color: colors.slateDeep, letterSpacing: 0 },

  portraitRow: { paddingHorizontal: spacing.md, gap: 12 },
  portrait: {
    width: 148,
    backgroundColor: colors.white,
    borderRadius: 22,
    padding: spacing.md,
    alignItems: 'center',
    gap: 6,
    borderWidth: 1,
    borderColor: colors.border,
  },
  portraitName: { ...typography.bodyStrong, fontSize: 14.5, color: colors.ink, fontWeight: '800', textAlign: 'center' },
  portraitMeta: { ...typography.caption, fontSize: 11.5, color: colors.slate, letterSpacing: 0, textAlign: 'center' },
  portraitActions: { flexDirection: 'row', gap: 6, marginTop: 4 },
  portraitBtn: {
    height: 30,
    minWidth: 30,
    paddingHorizontal: 8,
    borderRadius: 15,
    backgroundColor: colors.white, borderWidth: 1, borderColor: '#D3DBF5',
    alignItems: 'center',
    justifyContent: 'center',
  },
  portraitBtnText: { ...typography.label, fontSize: 11.5, color: colors.indigo, fontWeight: '800' },
  portraitBtnDanger: {
    height: 30,
    paddingHorizontal: 8,
    borderRadius: 15,
    backgroundColor: colors.dangerPale,
    alignItems: 'center',
    justifyContent: 'center',
  },
  portraitBtnDangerText: { ...typography.label, fontSize: 11.5, color: colors.danger, fontWeight: '700' },

  listCard: {
    marginHorizontal: spacing.md,
    backgroundColor: colors.white,
    borderRadius: 22,
    borderWidth: 1,
    borderColor: colors.border,
    overflow: 'hidden',
  },
  listRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm + 4,
  },
  listDivider: { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.border },
  listName: { ...typography.bodyStrong, fontSize: 15, color: colors.ink, fontWeight: '800' },
  listMeta: { ...typography.caption, fontSize: 12.5, color: colors.slate, letterSpacing: 0 },
  roundBtn: {
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: colors.indigoPale,
    alignItems: 'center',
    justifyContent: 'center',
  },
  textBtn: { paddingHorizontal: 4, paddingVertical: 8 },
  textBtnIndigo: { ...typography.label, color: colors.indigo, fontWeight: '800', fontSize: 12.5 },

  equation: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: spacing.md,
  },
  ticket: {
    flex: 1,
    borderRadius: 20,
    padding: spacing.md,
    gap: 4,
    minHeight: 110,
  },
  ticketBook: { backgroundColor: colors.indigoPale },
  ticketEyebrow: {
    ...typography.caption,
    fontSize: 11,
    fontWeight: '800',
    letterSpacing: 0.8,
    color: colors.slateDeep,
  },
  ticketTitle: { ...typography.heading, fontSize: 17, color: colors.ink, letterSpacing: -0.3 },
  ticketHint: { ...typography.caption, fontSize: 12, color: colors.slateDeep, letterSpacing: 0 },

  pickRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm + 6,
  },
  pickRowOn: { backgroundColor: colors.indigoPale },
  pickLabel: { ...typography.bodyStrong, fontSize: 15, color: colors.ink, fontWeight: '700' },
  pickLabelOn: { color: colors.indigo },
  pickHint: { ...typography.caption, fontSize: 12.5, color: colors.slate, letterSpacing: 0 },
  radio: {
    width: 22,
    height: 22,
    borderRadius: 11,
    borderWidth: 2,
    borderColor: colors.border,
    alignItems: 'center',
    justifyContent: 'center',
  },
  radioOn: { backgroundColor: colors.indigoTile, borderColor: colors.indigoTile },
  saveBtn: {
    marginHorizontal: spacing.md,
    height: 54,
    borderRadius: 18,
    alignItems: 'center',
    justifyContent: 'center',
  },
  saveBtnText: { ...typography.bodyStrong, color: colors.white, fontSize: 16 },
});
