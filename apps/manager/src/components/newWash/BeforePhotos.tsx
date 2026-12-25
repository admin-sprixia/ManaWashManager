import React, { useRef, useState } from 'react';
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { MAX_PHOTOS_PER_KIND } from '@mana/domain';
import { IconCamera, IconClose, colors, spacing } from '@mana/ui';
import { deleteLocalCopy } from '../../offline/photoFiles';
import { takePhoto, type TakenPhoto } from '../../utils/requiredPhoto';
import { PhotoThumb, PhotoViewer } from '../PhotoViewer';
import { look } from '../page/look';

/** A before photo kept on this phone until the wash is started (then it uploads with it). */
export type PendingPhoto = TakenPhoto;

/**
 * Before photos: dents and scratches on record before anyone touches the vehicle. They can
 * be skipped. A tap goes straight to the camera; they upload with the wash when there's signal.
 */
export function BeforePhotos({ photos, onChange }: { photos: PendingPhoto[]; onChange: (next: PendingPhoto[]) => void }) {
  const [adding, setAdding] = useState(false);
  const busy = useRef(false);
  const [viewing, setViewing] = useState<string | null>(null);

  const add = async () => {
    if (busy.current) return;
    busy.current = true;
    setAdding(true);
    try {
      const taken = await takePhoto();
      if (taken) onChange([...photos, taken]);
    } finally {
      busy.current = false;
      setAdding(false);
    }
  };

  const remove = (p: PendingPhoto) => {
    void deleteLocalCopy(p.uri);
    onChange(photos.filter((x) => x.id !== p.id));
  };

  return (
    <View style={styles.row}>
      {photos.length ? (
        <ScrollView horizontal showsHorizontalScrollIndicator={false} style={styles.flex} contentContainerStyle={styles.tiles}>
          {photos.map((p) => (
            <View key={p.id} style={styles.tile}>
              <Pressable onPress={() => setViewing(p.id)} style={styles.flex} accessibilityRole="imagebutton" accessibilityLabel="Before photo, open">
                <PhotoThumb photo={p} />
              </Pressable>
              <Pressable
                onPress={() => remove(p)}
                hitSlop={8}
                style={styles.remove}
                accessibilityRole="button"
                accessibilityLabel="Remove this photo"
              >
                <IconClose size={11} color={colors.white} />
              </Pressable>
            </View>
          ))}
        </ScrollView>
      ) : (
        <Text style={[styles.label, styles.flex]}>Before photo</Text>
      )}
      {photos.length < MAX_PHOTOS_PER_KIND ? (
        <Pressable
          onPress={() => void add()}
          disabled={adding}
          style={({ pressed }) => [styles.camera, pressed && styles.pressed]}
          accessibilityRole="button"
          accessibilityLabel={photos.length ? 'Add another before photo' : 'Take the before photo'}
        >
          {adding ? <ActivityIndicator color={colors.indigoTile} /> : <IconCamera size={24} color={colors.indigoTile} />}
        </Pressable>
      ) : null}
      <PhotoViewer photos={photos.map((p) => ({ id: p.id, uri: p.uri, title: 'Before' }))} openId={viewing} onClose={() => setViewing(null)} />
    </View>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  row: {
    ...look.card,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    minHeight: 76,
    paddingLeft: spacing.md,
    paddingRight: 10,
    paddingVertical: 10,
  },
  label: { fontSize: 16.5, fontWeight: '700', color: colors.ink },
  camera: { width: 84, height: 56, borderRadius: 18, alignItems: 'center', justifyContent: 'center', backgroundColor: '#DDE4FF' },
  tiles: { gap: 8 },
  tile: { width: 72, height: 56, borderRadius: 16, overflow: 'hidden', backgroundColor: colors.surface },
  pressed: { opacity: 0.7 },
  remove: {
    position: 'absolute',
    top: 4,
    right: 4,
    width: 22,
    height: 22,
    borderRadius: 11,
    backgroundColor: 'rgba(15,23,67,0.7)',
    alignItems: 'center',
    justifyContent: 'center',
  },
});
