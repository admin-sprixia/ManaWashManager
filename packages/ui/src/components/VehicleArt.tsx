import React, { memo, useState } from 'react';
import { StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native';
import { priceSizeOfBody, type PriceSizeKey } from '@mana/domain';
import { colors } from '../theme';
import { catalogVehicleForType } from '../vehicleCatalog';
import { IconCarSide } from './Icons';
import { VehiclePicture } from './VehiclePicture';

const BIKE_WORDS = /bike|scoot|moped|cruiser|activa|two.?wheeler/i;

/** Two-wheeler or car, from a vehicle type's body type (or its name). */
export function vehicleKind(type: { name: string; bodyKey?: string | null; category?: string | null }): 'bike' | 'car' {
  if (type.category === 'bike' || type.category === 'car') return type.category;
  const known = catalogVehicleForType({ name: type.name, bodyKey: type.bodyKey });
  if (known) return known.category;
  return BIKE_WORDS.test(type.name) ? 'bike' : 'car';
}

/** The size a vehicle is priced as, from its type; null for one that has none (a van, a truck). */
export function vehicleSizeKey(type: { name: string; bodyKey?: string | null; category?: string | null }): PriceSizeKey | null {
  if (vehicleKind(type) === 'bike') return 'bike';
  return priceSizeOfBody(type.bodyKey ?? catalogVehicleForType(type)?.key)?.key ?? null;
}

/**
 * A vehicle's size drawn on a soft tile (hatchback, sedan, SUV or bike), filling the space a picture
 * would. It scales to the tile: from its style's width and height when they're numbers (drawn
 * once — lists have hundreds of these), else measured.
 */
export const VehicleArt = memo(function VehicleArt({
  name,
  bodyKey,
  category,
  style,
  tone = 'light',
}: {
  name: string;
  bodyKey?: string | null;
  category?: string | null;
  style?: StyleProp<ViewStyle>;
  /** 'dark' for tiles with white text over them. */
  tone?: 'light' | 'dark';
}) {
  const flat = StyleSheet.flatten(style) ?? {};
  const fixed =
    typeof flat.width === 'number' && typeof flat.height === 'number' ? { w: flat.width, h: flat.height } : null;
  const [measured, setMeasured] = useState<{ w: number; h: number } | null>(null);
  const box = fixed ?? measured;
  const size = vehicleSizeKey({ name, bodyKey, category });
  const dark = tone === 'dark';
  return (
    <View
      style={[styles.tile, tone === 'dark' ? styles.dark : styles.light, style]}
      onLayout={fixed == null ? (e) => setMeasured({ w: e.nativeEvent.layout.width, h: e.nativeEvent.layout.height }) : undefined}
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
    >
      {!box ? null : size ? (
        <VehiclePicture
          size={size}
          width={Math.round(Math.min(box.w * 0.84, box.h * 1.5))}
          tone={tone}
          behind={dark ? colors.indigoMid : colors.indigoPale}
        />
      ) : (
        <IconCarSide size={Math.round(Math.min(box.w, box.h) * 0.55)} color={dark ? colors.white : colors.indigo} />
      )}
    </View>
  );
});

const styles = StyleSheet.create({
  tile: { alignItems: 'center', justifyContent: 'center', overflow: 'hidden' },
  light: { backgroundColor: colors.indigoPale },
  dark: { backgroundColor: colors.indigoMid },
});
