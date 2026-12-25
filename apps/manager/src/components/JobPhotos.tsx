import React, { useEffect, useState } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, Text, View } from 'react-native';
import type { ImagePickerResponse } from 'react-native-image-picker';
import { MAX_PHOTO_BYTES, MAX_PHOTOS_PER_KIND, type PhotoKind } from '@mana/domain';
import { colors, typography, IconCamera, IconCloudOff, IconTrash, showToast, showAlert } from '@mana/ui';
import { api, apiErrorMessage, imageHeaders } from '../api/client';
import { NetworkError } from '../api/network';
import { useSync } from '../offline/SyncProvider';
import { keepLocalCopy } from '../offline/photoFiles';
import { newId } from '../utils/id';
import { formatDateTime } from '../utils/format';
import { pickPhotos } from '../utils/photoPicker';
import { PhotoThumb, PhotoViewer, type ViewerPhoto } from './PhotoViewer';

export interface JobPhoto {
  id: string;
  kind: PhotoKind;
  createdAt: string;
  takenBy?: { id: string; name: string } | null;
}

interface Tile {
  id: string;
  kind: PhotoKind;
  uri: string;
  /** Still on this phone, waiting to upload. */
  local: boolean;
  failed?: boolean;
  createdAt: string;
  takenBy?: string;
}

interface JobPhotosProps {
  jobId: string;
  photos: JobPhoto[];
  canAdd: boolean;
  /** Narrows `canAdd` per kind (before photos only until the wash starts). */
  canAddKind?: (kind: PhotoKind) => boolean;
  /** Shown under a kind that can't be added to any more. */
  closedNote?: (kind: PhotoKind) => string | null;
  canDelete: boolean;
  baseUrl: string;
  onChanged: () => void;
}

const KINDS: { kind: PhotoKind; label: string }[] = [
  { kind: 'before', label: 'Before' },
  { kind: 'after', label: 'After' },
];

/** Optional before/after photos. Taken photos queue on the phone and upload when there's signal. */
export function JobPhotos({
  jobId,
  photos,
  canAdd,
  canAddKind,
  closedNote,
  canDelete,
  baseUrl,
  onChanged,
}: JobPhotosProps) {
  const { shopItems: items, submit } = useSync();
  /** The session and this phone's key: a photo without both is refused (and stays blank). */
  const [headers, setHeaders] = useState<Record<string, string> | null>(null);
  const [adding, setAdding] = useState<PhotoKind | null>(null);
  const [viewing, setViewing] = useState<string | null>(null);

  useEffect(() => {
    void imageHeaders().then(setHeaders);
  }, []);

  const queued: Tile[] = items.flatMap((i) =>
    i.op.kind === 'photo.upload' && i.op.payload.jobId === jobId
      ? [
          {
            id: i.op.payload.id,
            kind: i.op.payload.kind,
            uri: i.op.payload.uri,
            local: true,
            failed: i.state === 'failed',
            createdAt: i.op.payload.occurredAt,
            takenBy: i.userName,
          },
        ]
      : [],
  );
  const tiles: Tile[] = [
    ...photos
      .filter((p) => !queued.some((q) => q.id === p.id))
      .map((p) => ({
        id: p.id,
        kind: p.kind,
        uri: `${baseUrl}/photos/${p.id}`,
        local: false,
        createdAt: p.createdAt,
        takenBy: p.takenBy?.name,
      })),
    ...queued,
  ];

  const handlePicked = async (kind: PhotoKind, res: ImagePickerResponse, room: number) => {
    if (res.didCancel) return;
    const assets = (res.assets ?? []).filter((a) => a.uri).slice(0, room);
    if (res.errorCode || assets.length === 0) {
      showToast(res.errorMessage ?? 'Couldn’t get that photo.', 'error');
      return;
    }
    setAdding(kind);
    let saved = 0;
    let queued = 0;
    let tooBig = 0;
    let problem: string | null = null;
    try {
      // One at a time, so the server's per-job limit is checked against each upload in order.
      for (const asset of assets) {
        if (asset.fileSize && asset.fileSize > MAX_PHOTO_BYTES) {
          tooBig += 1;
          continue;
        }
        const contentType = asset.type === 'image/png' ? 'image/png' : 'image/jpeg';
        const id = newId();
        const uri = await keepLocalCopy(asset.uri!, id, contentType === 'image/png' ? 'png' : 'jpg');
        const result = await submit({
          kind: 'photo.upload',
          payload: { id, jobId, kind, uri, contentType, occurredAt: new Date().toISOString() },
        });
        if (result.status === 'rejected') {
          problem = result.message;
          break;
        }
        if (result.status === 'queued') queued += 1;
        else saved += 1;
      }
    } catch {
      problem = 'Couldn’t save that photo.';
    } finally {
      setAdding(null);
    }
    if (saved > 0) onChanged();
    if (problem) showToast(problem, 'error');
    else if (tooBig > 0) {
      showToast(
        `${tooBig === 1 ? 'A photo was' : `${tooBig} photos were`} too large even after shrinking and skipped.`,
        'error',
      );
    } else if (queued > 0) {
      showToast(
        `${queued === 1 ? 'Photo' : `${queued} photos`} saved on this phone — uploads when there’s signal`,
        'offline',
      );
    }
  };

  const add = async (kind: PhotoKind, room: number) => {
    const picked = await pickPhotos(
      `${kind === 'before' ? 'Before' : 'After'} photo`,
      `You can add ${room} more.`,
      room,
    );
    if (picked) await handlePicked(kind, picked, room);
  };

  const deletePhoto = async (tile: Tile) => {
    try {
      const res = await api.photos[':id'].$delete({ param: { id: tile.id } });
      if (!res.ok) return showToast(await apiErrorMessage(res, 'Couldn’t delete the photo.'), 'error');
      setViewing(null);
      showToast('Photo deleted');
      onChanged();
    } catch (e) {
      showToast(e instanceof NetworkError ? 'Deleting needs a connection.' : 'Couldn’t delete the photo.', 'error');
    }
  };

  const remove = (tile: Tile) => {
    showAlert(
      'Delete this photo?',
      'It’s removed for everyone. This can’t be undone.',
      [
        { text: 'Cancel', style: 'cancel' },
        { text: 'Delete', style: 'destructive', onPress: () => void deletePhoto(tile) },
      ],
      { icon: <IconTrash size={26} color={colors.danger} /> },
    );
  };

  const shown: ViewerPhoto[] = KINDS.flatMap(({ kind, label }) =>
    tiles
      .filter((t) => t.kind === kind)
      .map((t) => ({
        id: t.id,
        uri: t.uri,
        headers: t.local ? undefined : (headers ?? undefined),
        title: label,
        note: [t.takenBy, formatDateTime(t.createdAt), t.local ? 'not uploaded yet' : null].filter(Boolean).join(' · '),
        canDelete: canDelete && !t.local,
      })),
  );
  const photo = (t: Tile, label: string, style: object) => (
    <Pressable
      key={t.id}
      onPress={() => setViewing(t.id)}
      style={({ pressed }) => [style, pressed && styles.pressed]}
      accessibilityRole="imagebutton"
      accessibilityLabel={`${label} photo, open`}
    >
      {t.local || headers ? <PhotoThumb photo={{ uri: t.uri, headers: t.local ? undefined : headers! }} /> : null}
      {t.local ? (
        <View style={[styles.badge, t.failed && styles.badgeFailed]}>
          <IconCloudOff size={13} color={t.failed ? colors.danger : colors.amberDeep} />
        </View>
      ) : null}
    </Pressable>
  );

  return (
    <View style={styles.wrap}>
      {KINDS.map(({ kind, label }) => {
        const mine = tiles.filter((t) => t.kind === kind);
        const left = MAX_PHOTOS_PER_KIND - mine.length;
        const open = canAdd && (canAddKind?.(kind) ?? true);
        const room = open && left > 0;
        const [first, ...rest] = mine;
        const addButton = (style: object, big: boolean) => (
          <Pressable
            onPress={() => void add(kind, left)}
            disabled={adding != null}
            style={({ pressed }) => [style, styles.add, pressed && styles.pressed]}
            accessibilityRole="button"
            accessibilityLabel={`Add ${label.toLowerCase()} photo`}
          >
            {adding === kind ? (
              <ActivityIndicator color={colors.indigoTile} />
            ) : (
              <View style={big ? styles.shutter : null}>
                <IconCamera size={big ? 26 : 21} color={colors.indigo} />
              </View>
            )}
            {big ? <Text style={styles.addText}>Take photo</Text> : null}
          </Pressable>
        );
        return (
          <View key={kind} style={styles.side}>
            <Text style={styles.label}>
              {label}
              {mine.length > 1 ? <Text style={styles.count}>{`  ${mine.length}`}</Text> : null}
            </Text>
            {first ? (
              photo(first, label, styles.big)
            ) : room ? (
              addButton(styles.big, true)
            ) : (
              <View style={[styles.big, styles.empty]}>
                <Text style={styles.none}>{(!open && closedNote?.(kind)) || 'No photo'}</Text>
              </View>
            )}
            {first && (rest.length || room) ? (
              <View style={styles.strip}>
                {rest.map((t) => photo(t, label, styles.small))}
                {room ? addButton(styles.small, false) : null}
              </View>
            ) : null}
          </View>
        );
      })}

      <PhotoViewer
        photos={shown}
        openId={viewing}
        onClose={() => setViewing(null)}
        onDelete={(id) => {
          const tile = tiles.find((t) => t.id === id);
          if (tile) remove(tile);
        }}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { flexDirection: 'row', gap: 12, paddingTop: 4, paddingBottom: 12 },
  side: { flex: 1, gap: 8 },
  label: { ...typography.bodyStrong, fontSize: 15, fontWeight: '700', color: colors.ink },
  count: { fontSize: 14, fontWeight: '600', color: colors.slateDeep },
  big: { width: '100%', aspectRatio: 1, borderRadius: 18, overflow: 'hidden', backgroundColor: colors.surface },
  strip: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  small: { width: 46, height: 46, borderRadius: 13, overflow: 'hidden', backgroundColor: colors.surface },
  add: {
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    backgroundColor: colors.indigoPale,
  },
  shutter: { width: 58, height: 58, borderRadius: 29, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.white },
  addText: { ...typography.label, fontSize: 14.5, letterSpacing: 0, fontWeight: '600', color: colors.ink },
  empty: { alignItems: 'center', justifyContent: 'center', padding: 14 },
  none: { ...typography.body, fontSize: 13.5, lineHeight: 19, textAlign: 'center', color: colors.slateDeep },
  badge: {
    position: 'absolute',
    right: 6,
    bottom: 6,
    width: 24,
    height: 24,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#FFFBEB',
  },
  badgeFailed: { backgroundColor: colors.dangerPale },
  pressed: { opacity: 0.7 },
});
