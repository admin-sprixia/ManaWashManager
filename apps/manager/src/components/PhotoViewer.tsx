import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Animated,
  Image,
  Modal,
  PanResponder,
  Pressable,
  StatusBar,
  StyleSheet,
  Text,
  View,
  useWindowDimensions,
  type GestureResponderEvent,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { IconCamera, IconClose, IconMinus, IconPlus, IconTrash, colors, spacing, typography } from '@mana/ui';

export interface ViewerPhoto {
  id: string;
  uri: string;
  headers?: Record<string, string>;
  title: string;
  note?: string;
  canDelete?: boolean;
}

const MAX_ZOOM = 5;
const TAP_ZOOM = 2.5;

/**
 * Photos full screen: pinch or double-tap to zoom, drag to look around, swipe for the next one. The
 * + and − buttons zoom too, for one hand.
 */
export function PhotoViewer({
  photos,
  openId,
  onClose,
  onDelete,
}: {
  photos: readonly ViewerPhoto[];
  /** The photo to show; null keeps the viewer shut. */
  openId: string | null;
  onClose: () => void;
  onDelete?: (id: string) => void;
}) {
  const insets = useSafeAreaInsets();
  const [id, setId] = useState(openId);
  useEffect(() => setId(openId), [openId]);
  const at = Math.max(
    0,
    photos.findIndex((p) => p.id === id),
  );
  const photo = openId ? photos[at] : undefined;
  const zoom = useRef<((by: 1 | -1) => void) | null>(null);
  const go = useCallback(
    (by: 1 | -1) => {
      const next = photos[at + by];
      if (next) setId(next.id);
    },
    [photos, at],
  );
  return (
    <Modal
      visible={photo != null}
      animationType="fade"
      onRequestClose={onClose}
      statusBarTranslucent
      transparent={false}
    >
      <View style={styles.viewer}>
        {photo ? (
          <>
            <ZoomPhoto
              key={photo.id}
              photo={photo}
              zoomRef={zoom}
              hasNext={at < photos.length - 1}
              hasPrevious={at > 0}
              onGo={go}
              onClose={onClose}
            />
            <View style={[styles.top, { paddingTop: Math.max(insets.top, StatusBar.currentHeight ?? 0) + spacing.sm }]}>
              <View style={styles.flex}>
                <Text style={styles.title}>
                  {photo.title}
                  {photos.length > 1 ? `  ${at + 1} of ${photos.length}` : ''}
                </Text>
                {photo.note ? <Text style={styles.note}>{photo.note}</Text> : null}
              </View>
              {photo.canDelete && onDelete ? (
                <Pressable
                  onPress={() => onDelete(photo.id)}
                  style={styles.btn}
                  accessibilityRole="button"
                  accessibilityLabel="Delete photo"
                >
                  <IconTrash size={20} color={colors.white} />
                </Pressable>
              ) : null}
              <Pressable onPress={onClose} style={styles.btn} accessibilityRole="button" accessibilityLabel="Close">
                <IconClose size={20} color={colors.white} />
              </Pressable>
            </View>
            <View style={[styles.zoom, { bottom: insets.bottom + spacing.lg }]}>
              <Pressable
                onPress={() => zoom.current?.(-1)}
                style={styles.btn}
                accessibilityRole="button"
                accessibilityLabel="Zoom out"
              >
                <IconMinus size={20} color={colors.white} />
              </Pressable>
              <Pressable
                onPress={() => zoom.current?.(1)}
                style={styles.btn}
                accessibilityRole="button"
                accessibilityLabel="Zoom in"
              >
                <IconPlus size={20} color={colors.white} />
              </Pressable>
            </View>
          </>
        ) : null}
      </View>
    </Modal>
  );
}

interface View3 {
  s: number;
  x: number;
  y: number;
}

function ZoomPhoto({
  photo,
  zoomRef,
  hasNext,
  hasPrevious,
  onGo,
  onClose,
}: {
  photo: ViewerPhoto;
  zoomRef: React.MutableRefObject<((by: 1 | -1) => void) | null>;
  hasNext: boolean;
  hasPrevious: boolean;
  onGo: (by: 1 | -1) => void;
  onClose: () => void;
}) {
  const win = useWindowDimensions();
  const [state, setState] = useState<'loading' | 'shown' | 'failed'>('loading');
  const scale = useRef(new Animated.Value(1)).current;
  const x = useRef(new Animated.Value(0)).current;
  const y = useRef(new Animated.Value(0)).current;
  /** Where the photo is now: how big, and how far its middle is from the screen's. */
  const now = useRef<View3>({ s: 1, x: 0, y: 0 });
  const box = useRef({ w: win.width, h: win.height });
  const picture = useRef<{ w: number; h: number } | null>(null);
  const live = useRef({ hasNext, hasPrevious, onGo, onClose });
  live.current = { hasNext, hasPrevious, onGo, onClose };

  const tools = useMemo(() => {
    /** Kept so the photo's edge never comes inside the screen's. */
    const fit = (v: View3): View3 => {
      const { w, h } = box.current;
      const p = picture.current ?? { w, h };
      const k = Math.min(w / p.w, h / p.h);
      const s = Math.min(MAX_ZOOM, Math.max(1, v.s));
      const mx = Math.max(0, (p.w * k * s - w) / 2);
      const my = Math.max(0, (p.h * k * s - h) / 2);
      return { s, x: Math.min(mx, Math.max(-mx, v.x)), y: Math.min(my, Math.max(-my, v.y)) };
    };
    const set = (v: View3) => {
      now.current = v;
      scale.setValue(v.s);
      x.setValue(v.x);
      y.setValue(v.y);
    };
    const glide = (v: View3) => {
      now.current = v;
      const to = { useNativeDriver: true, speed: 20, bounciness: 0 };
      Animated.parallel([
        Animated.spring(scale, { toValue: v.s, ...to }),
        Animated.spring(x, { toValue: v.x, ...to }),
        Animated.spring(y, { toValue: v.y, ...to }),
      ]).start();
    };
    /** Zooms to `s` with the point under the finger staying put. */
    const about = (from: View3, s: number, px: number, py: number): View3 => {
      const k = s / from.s;
      return { s, x: px - (px - from.x) * k, y: py - (py - from.y) * k };
    };
    return { fit, set, glide, about };
  }, [scale, x, y]);

  useEffect(() => {
    zoomRef.current = (by) => {
      const v = now.current;
      tools.glide(tools.fit(tools.about(v, by > 0 ? v.s * 1.6 : v.s / 1.6, 0, 0)));
    };
    return () => {
      zoomRef.current = null;
    };
  }, [zoomRef, tools]);

  const pan = useMemo(() => {
    let start: View3 = now.current;
    let origin = { x: 0, y: 0 };
    let pinch: { d: number; x: number; y: number } | null = null;
    let pinched = false;
    let moved = false;
    let lastTap = { at: 0, x: 0, y: 0 };
    const middle = (e: GestureResponderEvent) => {
      const [a, b] = e.nativeEvent.touches;
      const { w, h } = box.current;
      return {
        d: Math.max(1, Math.hypot(a!.pageX - b!.pageX, a!.pageY - b!.pageY)),
        x: (a!.pageX + b!.pageX) / 2 - w / 2,
        y: (a!.pageY + b!.pageY) / 2 - h / 2,
      };
    };
    const settle = () => {
      const v = now.current;
      if (v.s < 1.05) tools.glide({ s: 1, x: 0, y: 0 });
      else tools.glide(tools.fit(v));
    };
    return PanResponder.create({
      onStartShouldSetPanResponder: () => true,
      onMoveShouldSetPanResponder: () => true,
      onPanResponderTerminationRequest: () => false,
      onPanResponderGrant: (e) => {
        scale.stopAnimation();
        x.stopAnimation();
        y.stopAnimation();
        tools.set(now.current);
        start = now.current;
        pinch = null;
        pinched = false;
        moved = false;
        const t = e.nativeEvent.touches[0] ?? e.nativeEvent;
        origin = { x: t.pageX, y: t.pageY };
      },
      onPanResponderMove: (e) => {
        const touches = e.nativeEvent.touches;
        if (touches.length >= 2) {
          const m = middle(e);
          if (!pinch) {
            pinch = m;
            start = now.current;
            pinched = true;
            return;
          }
          const s = Math.min(MAX_ZOOM * 1.2, Math.max(0.8, (start.s * m.d) / pinch.d));
          const v = tools.about(start, s, pinch.x, pinch.y);
          tools.set({ s, x: v.x + m.x - pinch.x, y: v.y + m.y - pinch.y });
          return;
        }
        const t = touches[0];
        if (!t) return;
        if (pinch) {
          // One finger lifted after a pinch: carry on from here.
          pinch = null;
          start = now.current;
          origin = { x: t.pageX, y: t.pageY };
          return;
        }
        const dx = t.pageX - origin.x;
        const dy = t.pageY - origin.y;
        if (Math.hypot(dx, dy) > 8) moved = true;
        if (!moved) return;
        if (start.s > 1.02) tools.set(tools.fit({ s: start.s, x: start.x + dx, y: start.y + dy }));
        // Not zoomed: the photo follows the finger, sideways to the next one or down to close.
        else if (!pinched)
          tools.set(Math.abs(dx) > Math.abs(dy) ? { s: 1, x: dx, y: 0 } : { s: 1, x: 0, y: Math.max(0, dy) });
      },
      onPanResponderRelease: (e) => {
        const { pageX, pageY } = e.nativeEvent;
        if (pinched) return settle();
        if (!moved) {
          const at = Date.now();
          const twice = at - lastTap.at < 320 && Math.hypot(pageX - lastTap.x, pageY - lastTap.y) < 40;
          lastTap = twice ? { at: 0, x: 0, y: 0 } : { at, x: pageX, y: pageY };
          if (!twice) return;
          const { w, h } = box.current;
          if (now.current.s > 1.05) tools.glide({ s: 1, x: 0, y: 0 });
          else tools.glide(tools.fit(tools.about(now.current, TAP_ZOOM, pageX - w / 2, pageY - h / 2)));
          return;
        }
        if (start.s > 1.02) return settle();
        const v = now.current;
        const c = live.current;
        if (v.x < -70 && c.hasNext) return c.onGo(1);
        if (v.x > 70 && c.hasPrevious) return c.onGo(-1);
        if (v.y > 130) return c.onClose();
        settle();
      },
      onPanResponderTerminate: settle,
    });
  }, [scale, x, y, tools]);

  return (
    <View
      style={styles.stage}
      onLayout={(e) => {
        box.current = { w: e.nativeEvent.layout.width, h: e.nativeEvent.layout.height };
      }}
      {...pan.panHandlers}
      accessibilityLabel={`${photo.title} photo. Double tap to zoom.`}
    >
      <Animated.Image
        source={{ uri: photo.uri, ...(photo.headers ? { headers: photo.headers } : {}) }}
        style={[styles.image, { transform: [{ translateX: x }, { translateY: y }, { scale }] }]}
        resizeMode="contain"
        // The whole photo is read, not a copy shrunk to the screen, so it stays sharp when zoomed.
        resizeMethod="scale"
        onLoad={(e) => {
          const { width, height } = e.nativeEvent.source;
          if (width && height) picture.current = { w: width, h: height };
          setState('shown');
        }}
        onError={() => setState('failed')}
      />
      {state === 'loading' ? (
        <ActivityIndicator color={colors.white} size="large" style={StyleSheet.absoluteFill} />
      ) : state === 'failed' ? (
        <View style={[StyleSheet.absoluteFill, styles.failed]} pointerEvents="none">
          <IconCamera size={34} color="#B4C2FF" />
          <Text style={styles.failedText}>Couldn’t load this photo. Check the internet.</Text>
        </View>
      ) : null}
    </View>
  );
}

/** One photo in a page; tap it for the viewer. */
export function PhotoThumb({ photo, style }: { photo: Pick<ViewerPhoto, 'uri' | 'headers'>; style?: object }) {
  const [failed, setFailed] = useState(false);
  if (failed)
    return (
      <View style={[styles.thumb, styles.failed, style]}>
        <IconCamera size={22} color={colors.slate} />
      </View>
    );
  return (
    <Image
      source={{ uri: photo.uri, ...(photo.headers ? { headers: photo.headers } : {}) }}
      style={[styles.thumb, style]}
      onError={() => setFailed(true)}
    />
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  viewer: { flex: 1, backgroundColor: '#04071A' },
  stage: { flex: 1, overflow: 'hidden' },
  image: { flex: 1 },
  failed: { alignItems: 'center', justifyContent: 'center', gap: 10 },
  failedText: { ...typography.body, fontSize: 15, color: '#B4C2FF' },
  thumb: { width: '100%', height: '100%' },
  top: {
    position: 'absolute',
    left: 0,
    right: 0,
    top: 0,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingHorizontal: spacing.md,
    paddingBottom: 12,
    backgroundColor: 'rgba(4,7,26,0.55)',
  },
  title: { ...typography.bodyStrong, fontSize: 17, color: colors.white },
  note: { ...typography.caption, fontSize: 13, letterSpacing: 0, color: '#B4C2FF', marginTop: 1 },
  btn: {
    width: 46,
    height: 46,
    borderRadius: 999,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgba(60,76,160,0.75)',
  },
  zoom: { position: 'absolute', right: spacing.md, flexDirection: 'row', gap: 10 },
});
