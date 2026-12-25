import React, { memo } from 'react';
import Svg, { Circle, G, Path } from 'react-native-svg';
import type { PriceSizeKey } from '@mana/domain';
import { colors } from '../theme';

const LAMP = '#FFC94D';

/** The three car sizes from the side, facing right, on a 120 × 60 board with the ground at 53. */
const CARS: Record<
  Exclude<PriceSizeKey, 'bike'>,
  { body: string; glass: readonly string[]; lamp: string; rail?: string; wheels: readonly number[]; r: number }
> = {
  small: {
    body: 'M22 44C18 44 16 42 16 38V32C16 28 17 26 19 23L25 13.5C27 10.5 29 9.5 33 9.5H58C62 9.5 65 10.5 68 13L82 25L96 28C101 29 104 32 104 37V40C104 43 102 44 99 44Z',
    glass: ['M27 25L31.5 17C32.3 15.6 33.2 15 35 15H45V25Z', 'M49 15H57.5C60 15 61.8 15.6 63.6 17.2L72.5 25H49Z'],
    lamp: 'M97.5 31.5L103 34V36.5H98C96.5 36.5 95.5 35 96 33Z',
    wheels: [34, 85],
    r: 9,
  },
  mid: {
    body: 'M12 44C8.5 44 7 42.5 7 39V32C7 28.5 8.5 26.5 12 26L28 24L40 14.5C43 12 46 11 50 11H64C68 11 71 12 74 14.5L87 25L104 28C110 29 113 32 113 37V40C113 43 111.5 44 108 44Z',
    glass: ['M35 25L43.5 18C45.2 16.6 47 16 49.5 16H54V25Z', 'M58 16H64C66.5 16 68.5 16.7 70.3 18.2L78.5 25H58Z'],
    lamp: 'M106 31.5L112 34V36.5H106.5C105 36.5 104 35 104.5 33Z',
    wheels: [29, 92],
    r: 9,
  },
  large: {
    body: 'M14 43C10.5 43 9 41.5 9 38V13C9 8 11 6 16 6H68C72 6 74.5 7 77 10L87 22L104 24.5C109.5 25.5 112 28.5 112 33V38C112 41.5 110.5 43 107 43Z',
    glass: [
      'M15 22V14.5C15 12.3 16 11.5 18 11.5H31V22Z',
      'M35 11.5H51V22H35Z',
      'M55 11.5H66.5C69 11.5 70.5 12 72 14L78.5 22H55Z',
    ],
    lamp: 'M105 28L111.3 30.5V33.5H105.5C104 33.5 103 32 103.5 30Z',
    rail: 'M18 3H64',
    wheels: [31, 91],
    r: 11,
  },
};

/**
 * One of the four sizes the menu is priced by, drawn so it's known at a glance: a short hatchback, a
 * sedan with its boot, a tall SUV, a bike. `behind`: the colour it stands on, seen through the windows.
 */
export const VehiclePicture = memo(function VehiclePicture({
  size,
  width,
  tone = 'light',
  behind = colors.indigoPale,
}: {
  size: PriceSizeKey;
  width: number;
  /** 'dark' on the night indigo. */
  tone?: 'light' | 'dark';
  behind?: string;
}) {
  const dark = tone === 'dark';
  const body = dark ? '#FFFFFF' : colors.indigoTile;
  const tyre = dark ? '#8FA1EE' : colors.ink;
  if (size === 'bike') {
    return (
      <Svg width={width} height={width / 2} viewBox="0 0 120 60">
        <G fill="none" stroke={tyre} strokeWidth={4}>
          <Circle cx={31} cy={41} r={12.5} />
          <Circle cx={91} cy={41} r={12.5} />
        </G>
        <Circle cx={31} cy={41} r={3} fill={tyre} />
        <Circle cx={91} cy={41} r={3} fill={tyre} />
        <G fill="none" strokeLinecap="round" strokeLinejoin="round">
          <Path d="M91 41L79 14" stroke={body} strokeWidth={4.5} />
          <Path d="M71 11.5H79.5L84 9" stroke={tyre} strokeWidth={3.5} />
          <Path d="M31 41L46 30M52 43H31" stroke={body} strokeWidth={4} />
        </G>
        <Path d="M44 27H72L78 24L74 36C73 41 70 45 65 45H54C49 45 46.5 42 45.5 37Z" fill={body} />
        <Path d="M54 25C55 19 60 16 66 16H74C78 16 80 19 79 22C78 25.5 75 27 71 27H56Z" fill={body} />
        <Path d="M23 21.5C28 20 35 21.5 41 21.5H54C55.5 21.5 56 27 53 27H40C33 27 27 26 23 21.5Z" fill={tyre} />
        <Circle cx={59.5} cy={36.5} r={5} fill={behind} />
        <Circle cx={83} cy={18.5} r={4} fill={LAMP} />
      </Svg>
    );
  }
  const car = CARS[size];
  const axle = 53 - car.r;
  return (
    <Svg width={width} height={width / 2} viewBox="0 0 120 60">
      <Path d={car.body} fill={body} />
      {car.rail ? <Path d={car.rail} stroke={body} strokeWidth={2.5} strokeLinecap="round" /> : null}
      {car.glass.map((d) => (
        <Path key={d} d={d} fill={behind} />
      ))}
      <Path d={car.lamp} fill={LAMP} />
      {car.wheels.map((x) => (
        <G key={x}>
          <Circle cx={x} cy={axle} r={car.r + 2.3} fill={behind} />
          <Circle cx={x} cy={axle} r={car.r} fill={tyre} />
          <Circle cx={x} cy={axle} r={car.r * 0.42} fill={behind} />
        </G>
      ))}
    </Svg>
  );
});
