import React from 'react';
import { Image, type ImageSourcePropType } from 'react-native';

// eslint-disable-next-line @typescript-eslint/no-var-requires
const DROP = require('../../assets/drop.png') as ImageSourcePropType;

/** The logo's glass drop, as printed on the membership cards: the same on every card colour. */
export function LogoDrop({ height }: { height: number }) {
  return (
    <Image
      source={DROP}
      style={{ height, width: height * (92 / 120) }}
      resizeMode="contain"
      resizeMethod="resize"
      fadeDuration={0}
    />
  );
}
