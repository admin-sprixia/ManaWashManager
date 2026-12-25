import React, { useRef, useState } from 'react';
import { RefreshControl, ScrollView, StyleSheet } from 'react-native';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import { IconPlus, ScreenContainer, colors, spacing } from '@mana/ui';
import { HeaderButton, PageHeader } from '../../components/page/PageHeader';
import type { RootStackParamList } from '../../navigation/RootNavigator';
import { CommunitiesPanel, type CommunitiesPanelHandle } from './CommunitiesPanel';

type Props = NativeStackScreenProps<RootStackParamList, 'Communities'>;

/** The Communities tab on its own screen (the home screen shows the same panel in a tab). */
export function CommunitiesScreen({ navigation }: Props) {
  const panel = useRef<CommunitiesPanelHandle>(null);
  const [refreshing, setRefreshing] = useState(false);

  const refresh = async () => {
    setRefreshing(true);
    await panel.current?.refresh();
    setRefreshing(false);
  };

  return (
    <ScreenContainer noPadding edges={['bottom']}>
      <PageHeader foot
        title="Communities"
        onBack={() => navigation.goBack()}
        right={
          <HeaderButton Icon={IconPlus} label="Add a community" onPress={() => navigation.navigate('CommunitySetup')} />
        }
      />
      <ScrollView
        contentContainerStyle={styles.scroll}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => void refresh()} tintColor={colors.teal} />}
      >
        <CommunitiesPanel ref={panel} />
      </ScrollView>
    </ScreenContainer>
  );
}

const styles = StyleSheet.create({
  scroll: { paddingBottom: spacing.xxl },
});
