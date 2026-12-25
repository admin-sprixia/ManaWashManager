import React, { useMemo, useState } from 'react';
import { ActivityIndicator, ScrollView, StyleSheet, Text, View } from 'react-native';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import {
  Button,
  IconPlus,
  IconSparkle,
  ScreenContainer,
  colors,
  spacing,
  typography,
} from '@mana/ui';
import { look } from '../../components/page/look';
import { PageHeader } from '../../components/page/PageHeader';
import { Tabs } from '../../components/page/Tabs';
import { SERVICE_KIND_LABEL, formatDuration, servicePlacesLabel } from '@mana/domain';
import { Fab } from '../../components/Fab';
import type { RootStackParamList } from '../../navigation/RootNavigator';
import { Band, BandRow, CatalogHero, SectionTitle, useCatalog, type CatalogService } from './shared';
import { groupServices } from './servicesShared';
import { WashPlansPane } from './WashPlansPane';

type Props = NativeStackScreenProps<RootStackParamList, 'BusinessServices'>;

/**
 * What head office sells: its services (grouped by vehicle, in the order New Wash and the app
 * list them) and, on the Plans tab, its wash plans.
 */
export function CatalogServicesScreen({ navigation, route }: Props) {
  const { catalog, error, load } = useCatalog();
  const [tab, setTab] = useState<'services' | 'plans'>(route.params?.tab ?? 'services');

  const active = useMemo(() => catalog?.services.filter((s) => s.active) ?? [], [catalog]);
  const groups = useMemo(() => (catalog ? groupServices(catalog, active) : []), [catalog, active]);
  const combos = active.filter((s) => s.includes.length > 0).length;

  const row = (s: CatalogService, last: boolean) => {
    if (!catalog) return null;
    const names = s.includes.map((id) => catalog.services.find((x) => x.id === id)?.name).filter(Boolean);
    const pill =
      s.includes.length > 0
        ? { label: 'Combo', bg: colors.indigoPale, fg: colors.indigo }
        : !(s.places.shop && s.places.community && s.places.doorstep)
          ? { label: servicePlacesLabel(s.places), bg: colors.amberPale, fg: colors.amberDeep }
          : null;
    return (
      <BandRow
        key={s.id}
        icon={<IconSparkle size={18} color={colors.indigo} />}
        iconBg={colors.indigoPale}
        title={s.name}
        subtitle={[
          SERVICE_KIND_LABEL[s.kind],
          s.durationMin ? formatDuration(s.durationMin) : null,
          s.comingSoon ? 'Coming soon' : null,
          s.popular ? 'Most popular' : null,
          names.length ? names.join(' + ') : s.checklist.length ? `${s.checklist.length} things included` : null,
        ]
          .filter(Boolean)
          .join(' · ')}
        last={last}
        right={
          pill ? (
            <View style={[styles.pill, { backgroundColor: pill.bg }]}>
              <Text style={[styles.pillText, { color: pill.fg }]}>{pill.label}</Text>
            </View>
          ) : undefined
        }
        onPress={() => navigation.navigate('BusinessServiceEdit', { serviceId: s.id })}
      />
    );
  };

  return (
    <ScreenContainer noPadding edges={['bottom']}>
      <PageHeader title="Services and plans" onBack={() => navigation.goBack()}>
        <Tabs
          night
          items={[
            { key: 'services', label: 'Services' },
            { key: 'plans', label: 'Plans' },
          ]}
          value={tab}
          onChange={setTab}
        />
      </PageHeader>
      {tab === 'plans' ? (
        <WashPlansPane />
      ) : !catalog ? (
        error ? (
          <View style={styles.centerPad}>
            <Text style={styles.error}>{error}</Text>
            <Button label="Try again" variant="secondary" onPress={() => void load()} />
          </View>
        ) : (
          <ActivityIndicator color={colors.indigo} style={styles.loading} />
        )
      ) : (
        <ScrollView contentContainerStyle={styles.scroll} showsVerticalScrollIndicator={false}>
          <CatalogHero
            eyebrow="Mana Wash HQ"
            title="Services"
            chips={[
              { label: 'Services', value: active.length },
              { label: 'Combos', value: combos },
            ]}
          />

          {active.length === 0 ? (
            <View style={styles.empty}>
              <Text style={styles.emptyTitle}>No services yet</Text>
              <Text style={styles.emptyBody}>Tap Add service to create your first one.</Text>
            </View>
          ) : (
            groups.map((g) => (
              <View key={g.key} style={styles.group}>
                <SectionTitle>{`${g.title} · ${g.items.length}`}</SectionTitle>
                <Band>{g.items.map((s, i) => row(s, i === g.items.length - 1))}</Band>
              </View>
            ))
          )}

          <View style={styles.bottomPad} />
        </ScrollView>
      )}
      {catalog && tab === 'services' ? (
        <Fab
          label="Add service"
          icon={<IconPlus size={22} color={colors.white} />}
          onPress={() => navigation.navigate('BusinessServiceEdit')}
          bottom={spacing.lg}
        />
      ) : null}
    </ScreenContainer>
  );
}

const styles = StyleSheet.create({
  loading: { marginTop: spacing.xl },
  scroll: { paddingBottom: spacing.xxl, gap: spacing.md },
  centerPad: { padding: spacing.lg, gap: spacing.md, alignItems: 'center' },
  error: { ...typography.label, color: colors.danger },
  bottomPad: { height: 120 },
  empty: look.emptyCard,
  emptyTitle: look.emptyTitle,
  emptyBody: look.emptyBody,
  pill: {
    paddingHorizontal: 9,
    height: 22,
    borderRadius: 11,
    justifyContent: 'center',
  },
  pillText: { ...typography.caption, fontSize: 11, fontWeight: '800', letterSpacing: 0 },
  group: { gap: spacing.sm },
});
