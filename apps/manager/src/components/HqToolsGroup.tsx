import React from 'react';
import { useNavigation } from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import {
  IconBug,
  IconBuilding,
  IconCarSide,
  IconFilter,
  IconRupee,
  IconSettings,
  IconSparkle,
} from '@mana/ui';
import { Tile, TileCard } from './TileCard';
import { useShop } from '../offline/ShopProvider';
import type { RootStackParamList } from '../navigation/RootNavigator';

/**
 * Mana Wash HQ's tools, the same on More (HQ who also run a branch) and on the HQ home (HQ who
 * work at no branch). `errorLog`: the signed-in branch's app and server errors, so only where
 * there is a branch. `title`: on the card itself, where no heading stands above it.
 */
export function HqToolsGroup({
  title,
  errorLog = false,
  sizeGuide = false,
}: {
  title?: string;
  errorLog?: boolean;
  sizeGuide?: boolean;
}) {
  const navigation = useNavigation<NativeStackNavigationProp<RootStackParamList>>();
  const { unseenErrors } = useShop();
  return (
    <TileCard title={title}>
      <Tile
        Icon={IconBuilding}
        label="All branches"
        hint="Today’s numbers, open, pause or close, owners"
        onPress={() => navigation.navigate('BusinessBranches')}
      />
      <Tile
        Icon={IconSparkle}
        label="Services and plans"
        hint="What every branch can sell, and wash plans"
        onPress={() => navigation.navigate('BusinessServices')}
      />
      <Tile
        Icon={IconRupee}
        label="Base prices"
        hint="Hub, community and doorstep prices, price books"
        onPress={() => navigation.navigate('BusinessPrices')}
      />
      <Tile
        Icon={IconFilter}
        label="Pricing rules"
        hint="How much branch owners may change prices"
        onPress={() => navigation.navigate('BusinessRules')}
      />
      <Tile
        Icon={IconSettings}
        label="HQ settings"
        hint="Business name, admins, update every branch"
        onPress={() => navigation.navigate('Business')}
      />
      {sizeGuide ? (
        <Tile
          Icon={IconCarSide}
          label="Size guide"
          hint="Which size every car and bike is priced as"
          onPress={() => navigation.navigate('VehicleGuide')}
        />
      ) : null}
      {errorLog ? (
        <Tile
          Icon={IconBug}
          label="Error log"
          hint="App crashes and server errors"
          badge={unseenErrors}
          onPress={() => navigation.navigate('ErrorLog')}
        />
      ) : null}
    </TileCard>
  );
}
