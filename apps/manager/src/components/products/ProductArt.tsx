import React, { memo } from 'react';
import Svg, { Circle, G, Path, Rect } from 'react-native-svg';
import { colors } from '@mana/ui';

type Kind = 'can' | 'bottle' | 'trigger' | 'perfume' | 'gel' | 'cloth' | 'box';

const INDIGO = colors.indigoTile;
const DARK = colors.ink;
const PALE = '#C6D1FF';
const WHITE = '#FFFFFF';

/** What the thing looks like, told from its name. */
function kindOf(name: string): Kind {
  const n = name.toLowerCase();
  if (/cloth|towel|gsm|microfib/.test(n)) return 'cloth';
  if (/chain|lube|foam|rust/.test(n)) return 'can';
  if (/additive|fuel|oil|coolant|shampoo|polish|wax/.test(n)) return 'bottle';
  if (/glass|cleaner|dresser|tyre/.test(n)) return 'trigger';
  if (/gel|clima|\bac\b/.test(n)) return 'gel';
  if (/perfume|fresh|scent/.test(n)) return 'perfume';
  return 'box';
}

/** Its own colour where the name gives one, so two alike aren't mixed up. */
function tintOf(name: string): string {
  const n = name.toLowerCase();
  if (/gr[ea]y/.test(n)) return '#8E96AD';
  if (/diesel/.test(n)) return '#E0A030';
  if (/petrol/.test(n)) return '#2E9E77';
  if (/cleaner/.test(n)) return '#3E9BD6';
  if (/gsm/.test(n)) return '#7C6BD6';
  return '#6F86F0';
}

/** A product drawn as what it is: a spray can, a bottle, a freshener, a folded cloth. */
export const ProductArt = memo(function ProductArt({ name, size }: { name: string; size: number }) {
  const tint = tintOf(name);
  const art: Record<Kind, React.ReactNode> = {
    can: (
      <G>
        <Path d="M50 13L64 8M50 16H65M50 19L64 24" stroke={PALE} strokeWidth={2.4} strokeLinecap="round" />
        <Rect x={33} y={10} width={13} height={10} rx={2.5} fill={DARK} />
        <Path d="M27 28C27 23 30 21 34 21H46C50 21 53 23 53 28Z" fill={PALE} />
        <Rect x={26} y={27} width={28} height={45} rx={5} fill={INDIGO} />
        <Rect x={26} y={37} width={28} height={23} fill={tint} />
        <Path d="M40 41C44 46 45.5 48.5 45.5 51A5.5 5.5 0 0 1 34.5 51C34.5 48.5 36 46 40 41Z" fill={WHITE} />
      </G>
    ),
    bottle: (
      <G>
        <Rect x={33} y={8} width={14} height={10} rx={3} fill={DARK} />
        <Path
          d="M34 18H46V23C46 27 55 29 55 37V66C55 70 53 72 49 72H31C27 72 25 70 25 66V37C25 29 34 27 34 23Z"
          fill={INDIGO}
        />
        <Rect x={25} y={40} width={30} height={22} fill={tint} />
        <Path d="M40 43.5C43.6 48 45 50 45 52.5A5 5 0 0 1 35 52.5C35 50 36.4 48 40 43.5Z" fill={WHITE} />
      </G>
    ),
    trigger: (
      <G>
        <Path d="M15 12L8 9M15 16H7M15 20L8 24" stroke={PALE} strokeWidth={2.4} strokeLinecap="round" />
        <Path
          d="M20 11H46C50 11 52 13 52 17V22H36L33 31H28L30 22H20C18.5 22 18 21 18 20V13C18 12 18.5 11 20 11Z"
          fill={DARK}
        />
        <Rect x={38} y={22} width={12} height={9} fill={PALE} />
        <Path
          d="M36 30H52C57 33 60 38 60 45V67C60 70 58 72 55 72H33C30 72 28 70 28 67V45C28 38 31 33 36 30Z"
          fill={INDIGO}
        />
        <Rect x={28} y={46} width={32} height={17} fill={tint} />
        <Path d="M34 58L42 50M42 59L51 50" stroke={WHITE} strokeWidth={2.8} strokeLinecap="round" />
      </G>
    ),
    perfume: (
      <G>
        <Path d="M56 13L68 8M56 17H69M56 21L68 26" stroke={PALE} strokeWidth={2.4} strokeLinecap="round" />
        <Rect x={32} y={10} width={18} height={14} rx={3} fill={DARK} />
        <Rect x={35} y={24} width={12} height={6} fill={PALE} />
        <Rect x={22} y={30} width={38} height={42} rx={9} fill={INDIGO} />
        <Path d="M22 48H60V63A9 9 0 0 1 51 72H31A9 9 0 0 1 22 63Z" fill={tint} />
        <Path d="M41 62C34 60 32 54 33 49C38 50 41 54 41 62ZM41 62C48 60 50 54 49 49C44 50 41 54 41 62Z" fill={WHITE} />
      </G>
    ),
    gel: (
      <G>
        <Path
          d="M29 24C25 19 33 16 29 10M40 24C36 19 44 16 40 10M51 24C47 19 55 16 51 10"
          stroke={PALE}
          strokeWidth={2.8}
          strokeLinecap="round"
          fill="none"
        />
        <Rect x={18} y={30} width={44} height={11} rx={4} fill={DARK} />
        <Path d="M21 41H59L56 67C55.6 70 53.5 72 50.5 72H29.5C26.5 72 24.4 70 24 67Z" fill={INDIGO} />
        <Path d="M22 50H58L56.6 62H23.4Z" fill={tint} />
        <Circle cx={33} cy={56} r={2.4} fill={WHITE} />
        <Circle cx={40} cy={56} r={2.4} fill={WHITE} />
        <Circle cx={47} cy={56} r={2.4} fill={WHITE} />
      </G>
    ),
    cloth: (
      <G>
        <Rect x={12} y={51} width={56} height={17} rx={6} fill={tint} />
        <Rect x={12} y={34} width={56} height={17} rx={6} fill={tint} opacity={0.72} />
        <Rect x={12} y={17} width={56} height={17} rx={6} fill={tint} />
        <Path
          d="M20 25.5H56M20 42.5H56M20 59.5H56"
          stroke={WHITE}
          strokeOpacity={0.75}
          strokeWidth={2.2}
          strokeDasharray="4 4"
          strokeLinecap="round"
        />
      </G>
    ),
    box: (
      <G>
        <Path d="M40 11L67 24V56L40 70L13 56V24Z" fill={INDIGO} />
        <Path d="M40 11L67 24L40 38L13 24Z" fill={PALE} />
        <Path d="M40 38V70" stroke={WHITE} strokeOpacity={0.5} strokeWidth={2} />
      </G>
    ),
  };
  return (
    <Svg width={size} height={size} viewBox="0 0 80 80">
      {art[kindOf(name)]}
    </Svg>
  );
});
