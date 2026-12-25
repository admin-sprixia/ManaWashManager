import type { TextStyle, ViewStyle } from 'react-native';
import { colors, spacing, typography } from '@mana/ui';

/** Quiet words on the night header. */
export const SOFT = '#B4C2FF';
/** The one solid indigo for tiles, selected tabs and small buttons. */
export const TILE = '#3446B4';
/** Glass on the night header: at rest, and pressed. */
export const GLASS = 'rgba(155,174,245,0.16)';
export const GLASS_ON = 'rgba(155,174,245,0.36)';

const box: ViewStyle = { alignItems: 'center', justifyContent: 'center' };

/** The styles every page under More shares, so a change here changes them all. */
export const look = {
  /** A white card of rows; the rows bring their own padding. */
  card: {
    marginHorizontal: spacing.md,
    borderRadius: 22,
    backgroundColor: colors.white,
    borderWidth: 1,
    borderColor: colors.border,
    overflow: 'hidden',
  } as ViewStyle,
  /** The same card with its own padding, for a form or a few words. */
  panel: {
    marginHorizontal: spacing.md,
    padding: spacing.md,
    gap: spacing.sm + 2,
    borderRadius: 22,
    backgroundColor: colors.white,
    borderWidth: 1,
    borderColor: colors.border,
  } as ViewStyle,
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 13,
    paddingHorizontal: spacing.md,
    paddingVertical: 13,
    minHeight: 64,
    backgroundColor: colors.white,
  } as ViewStyle,
  divider: { borderBottomWidth: 1, borderBottomColor: '#EEF1FC' } as ViewStyle,
  dividerTop: { borderTopWidth: 1, borderTopColor: '#EEF1FC' } as ViewStyle,
  icon: { ...box, width: 42, height: 42, borderRadius: 14, backgroundColor: colors.indigoPale } as ViewStyle,
  rowTitle: {
    ...typography.bodyStrong,
    flexShrink: 1,
    fontSize: 15.5,
    fontWeight: '700',
    color: colors.ink,
  } as TextStyle,
  rowMeta: {
    ...typography.caption,
    fontSize: 13,
    lineHeight: 18,
    letterSpacing: 0,
    color: colors.slateDeep,
  } as TextStyle,
  section: {
    ...typography.heading,
    fontSize: 17,
    letterSpacing: -0.2,
    color: colors.ink,
    marginHorizontal: spacing.md + 4,
  } as TextStyle,
  help: {
    ...typography.body,
    fontSize: 13.5,
    lineHeight: 19,
    color: colors.slateDeep,
    marginHorizontal: spacing.md + 4,
  } as TextStyle,
  /** A button on the night header. */
  headerBtn: {
    ...box,
    flexDirection: 'row',
    gap: 6,
    minWidth: 44,
    height: 44,
    paddingHorizontal: 13,
    borderRadius: 22,
    backgroundColor: GLASS,
  } as ViewStyle,
  headerBtnText: {
    ...typography.label,
    fontSize: 14.5,
    letterSpacing: 0,
    fontWeight: '700',
    color: colors.white,
  } as TextStyle,
  /** Something to know, in soft amber. */
  notice: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    marginHorizontal: spacing.md,
    paddingHorizontal: 14,
    paddingVertical: 12,
    borderRadius: 18,
    backgroundColor: '#FFF6E0',
  } as ViewStyle,
  noticeText: {
    ...typography.body,
    flex: 1,
    fontSize: 13.5,
    lineHeight: 19,
    color: colors.amberDeep,
  } as TextStyle,
  emptyCard: {
    alignItems: 'center',
    gap: spacing.sm,
    marginHorizontal: spacing.md,
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.lg + 4,
    borderRadius: 22,
    backgroundColor: colors.white,
    borderWidth: 1,
    borderColor: colors.border,
  } as ViewStyle,
  emptyIcon: {
    ...box,
    width: 60,
    height: 60,
    borderRadius: 20,
    backgroundColor: TILE,
    marginBottom: 4,
  } as ViewStyle,
  emptyTitle: {
    ...typography.heading,
    fontSize: 18,
    color: colors.ink,
    textAlign: 'center',
  } as TextStyle,
  emptyBody: {
    ...typography.body,
    fontSize: 14.5,
    lineHeight: 21,
    color: colors.slateDeep,
    textAlign: 'center',
  } as TextStyle,
  /** Bar pinned to the foot of a page, holding its one main button. */
  footer: {
    paddingHorizontal: spacing.md,
    paddingTop: 12,
    paddingBottom: spacing.md,
    gap: spacing.sm,
    backgroundColor: colors.white,
    borderTopWidth: 1,
    borderTopColor: colors.border,
  } as ViewStyle,
};
