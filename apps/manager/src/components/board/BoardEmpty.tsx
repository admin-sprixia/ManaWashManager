import React from 'react';
import { Image, StyleSheet, Text, View, type ImageSourcePropType } from 'react-native';
import Svg, { Path } from 'react-native-svg';
import { LOTUS_PETALS, colors, lotusPetal, spacing, typography } from '@mana/ui';

// eslint-disable-next-line @typescript-eslint/no-var-requires
const DROP = require('../../assets/drop.png') as ImageSourcePropType;

/** Nothing on the board yet: the drop in a pale lotus, and one line on what to do. */
export function BoardEmpty({
  title,
  body,
  children,
}: {
  title: string;
  body: string;
  children?: React.ReactNode;
}) {
  return (
    <View style={styles.wrap}>
      <View style={styles.art}>
        <Svg width={190} height={132} style={StyleSheet.absoluteFill}>
          {LOTUS_PETALS.map(([angle, l, w]) => (
            <Path
              key={angle}
              d={lotusPetal(116 * l, 116 * w)}
              transform={`translate(95 122) rotate(${angle})`}
              fill="#DCE3FF"
              fillOpacity={0.45}
              stroke="#B9C5F5"
              strokeOpacity={0.7}
              strokeWidth={1}
              strokeLinejoin="round"
            />
          ))}
        </Svg>
        <Image source={DROP} style={styles.drop} resizeMode="contain" />
      </View>
      <Text style={styles.title}>{title}</Text>
      <Text style={styles.body}>{body}</Text>
      {children}
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { alignItems: 'center', paddingTop: spacing.xl, paddingHorizontal: spacing.lg },
  art: { width: 190, height: 132, alignItems: 'center', marginBottom: spacing.md },
  drop: { width: 52, height: 68, marginTop: 38 },
  title: { ...typography.heading, fontSize: 18, color: colors.ink },
  body: {
    ...typography.body,
    fontSize: 15,
    color: colors.slateDeep,
    textAlign: 'center',
    marginTop: 4,
  },
});
