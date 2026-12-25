import React, { useEffect, useState } from 'react';
import { ActivityIndicator, StatusBar, StyleSheet, View, type ImageSourcePropType } from 'react-native';
import { SafeAreaProvider, initialWindowMetrics } from 'react-native-safe-area-context';
import { LoginScreen } from './src/screens/LoginScreen';
import { CreatePinScreen } from './src/screens/CreatePinScreen';
import { RootNavigator } from './src/navigation/RootNavigator';
import { AuthProvider, useAuth } from './src/api/auth';
import { SyncProvider } from './src/offline/SyncProvider';
import { DirectoryProvider } from './src/offline/DirectoryProvider';
import { ShopProvider } from './src/offline/ShopProvider';
import { ToastHost, AlertHost, SplashIntro, colors } from '@mana/ui';
import { NightArt } from './src/components/art/NightArt';
import { ErrorBoundary } from './src/components/ErrorBoundary';
import { showNavigationBar } from './src/utils/systemBars';
import { installGlobalErrorHandler } from './src/utils/errorReporter';

// eslint-disable-next-line @typescript-eslint/no-var-requires
const DROP = require('./src/assets/drop.png') as ImageSourcePropType;

installGlobalErrorHandler();

function AppBody() {
  const { checking, loggedIn, user, bootstrap } = useAuth();

  useEffect(() => {
    void bootstrap();
  }, [bootstrap]);

  if (checking) {
    return (
      <View style={styles.loading}>
        <ActivityIndicator color={colors.indigoSoft} size="large" />
      </View>
    );
  }

  if (!loggedIn) return <LoginScreen />;
  // A PIN is the only way back in, so it's set (or lengthened to 6 digits) before anything else opens.
  if (!user?.hasPin || user.pinUpgradeRequired) return <CreatePinScreen />;
  return <RootNavigator />;
}

/** Everything inside holds one shop's data, so opening another branch (a new account) starts it fresh. */
function ShopScope({ children }: { children: React.ReactNode }) {
  const { user } = useAuth();
  return <React.Fragment key={user?.id ?? 'signed-out'}>{children}</React.Fragment>;
}

export default function App() {
  // The opening animation plays once per launch. The app mounts underneath once its big moves are
  // over (see SplashIntro), and the splash then fades away over it.
  const [splash, setSplash] = useState(true);
  const [revealed, setRevealed] = useState(false);
  return (
    // initialMetrics lets the first frame render at once, so nothing blank shows before the splash.
    <SafeAreaProvider style={styles.root} initialMetrics={initialWindowMetrics}>
      {/* The whole app draws behind the status bar: white icons, unless a light screen asks for dark ones. */}
      <StatusBar barStyle="light-content" backgroundColor="transparent" translucent />
      {revealed ? (
        <AuthProvider>
          <ShopScope>
            <SyncProvider>
              <DirectoryProvider>
                <ShopProvider>
                  <ErrorBoundary>
                    <AppBody />
                  </ErrorBoundary>
                </ShopProvider>
              </DirectoryProvider>
            </SyncProvider>
          </ShopScope>
          <ToastHost />
          <AlertHost sky={<NightArt lotus={{ x: 0.5, foot: 138, h: 150 }} soft wave={{ color: colors.white, depth: 0.42 }} />} />
        </AuthProvider>
      ) : null}
      {splash ? (
        <SplashIntro
          mark={DROP}
          onReveal={() => setRevealed(true)}
          onDone={() => {
            setSplash(false);
            showNavigationBar();
          }}
        />
      ) : null}
    </SafeAreaProvider>
  );
}

const styles = StyleSheet.create({
  // The launch window is the splash's indigo gradient; screens sit on white.
  root: { backgroundColor: colors.white },
  // Dark like the splash that fades into it.
  loading: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.nightMid,
  },
});
