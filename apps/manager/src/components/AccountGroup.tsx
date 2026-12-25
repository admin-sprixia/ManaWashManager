import React, { useState } from 'react';
import { IconLogout, colors, showAlert, showToast, IconLock, IconPerson, IconPhone } from '@mana/ui';
import { Tile, TileCard } from './TileCard';
import { SetPinSheet } from './SetPinSheet';
import { PhonesSheet } from './PhonesSheet';
import { api, apiErrorMessage } from '../api/client';
import { NetworkError } from '../api/network';
import { useAuth } from '../api/auth';
import { useSync } from '../offline/SyncProvider';

/**
 * Edit profile, change PIN, your phones and sign out. The screen owns the profile sheet (its
 * hero opens it too). `senior`: held to a 6-digit PIN (owners, managers and HQ).
 */
export function AccountGroup({
  title,
  onEditProfile,
  senior,
}: {
  title?: string;
  onEditProfile: () => void;
  senior: boolean;
}) {
  const { user, signOut, signIn } = useAuth();
  const { myItems } = useSync();
  const [pinOpen, setPinOpen] = useState(false);
  const [phonesOpen, setPhonesOpen] = useState(false);
  if (!user) return null;

  const confirmSignOut = () => {
    const waiting = myItems.length;
    showAlert(
      'Sign out?',
      waiting > 0
        ? `${waiting} change${waiting === 1 ? '' : 's'} haven’t synced yet. They stay safely on this phone and will sync the next time you sign in here.`
        : 'You’ll sign back in with your number and PIN.',
      [
        { text: 'Cancel', style: 'cancel' },
        { text: 'Sign out', style: 'destructive', onPress: () => void signOut() },
      ],
      { icon: <IconLogout size={26} color={colors.danger} /> },
    );
  };

  return (
    <>
      <TileCard title={title}>
        <Tile
          Icon={IconPerson}
          label="Edit profile"
          hint="Your name and mobile number"
          onPress={onEditProfile}
        />
        <Tile
          Icon={IconLock}
          label="Change PIN"
          hint={senior ? 'Your 6-digit sign-in code' : 'Your sign-in code'}
          onPress={() => setPinOpen(true)}
        />
        <Tile
          Icon={IconPhone}
          label="Your phones"
          hint="See where you’re signed in, sign out other phones"
          onPress={() => setPhonesOpen(true)}
        />
        <Tile Icon={IconLogout} label="Sign out" danger onPress={confirmSignOut} />
      </TileCard>

      <PhonesSheet visible={phonesOpen} onClose={() => setPhonesOpen(false)} />
      <SetPinSheet
        visible={pinOpen}
        title="Change your PIN"
        subtitle={`For +91 ${user.phone}`}
        askCurrent={user.hasPin}
        senior={senior}
        onClose={() => setPinOpen(false)}
        onSubmit={async (pin, currentPin) => {
          try {
            const res = await api.auth.pin.$put({ json: { pin, currentPin } });
            if (!res.ok) {
              const message = await apiErrorMessage(res, 'Couldn’t save your PIN.');
              return res.status === 401 || res.status === 423 ? { currentPinError: message } : message;
            }
            const session = await res.json();
            if ('token' in session) await signIn(session.token, session.user);
            setPinOpen(false);
            showToast('PIN saved. Other phones signed in as you will need the new PIN.');
            return null;
          } catch (e) {
            return e instanceof NetworkError
              ? 'Setting a PIN needs a connection.'
              : 'Couldn’t save your PIN.';
          }
        }}
      />
    </>
  );
}
