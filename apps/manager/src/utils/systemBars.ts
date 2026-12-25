import { useEffect } from 'react';
import { NativeModules } from 'react-native';

const native = NativeModules.SystemBars as { setNavigationBar(color: string, darkButtons: boolean): void } | undefined;

/** The app's screens are white at the bottom; a dark screen asks for its own colour while it's open. */
let wanted = { color: '#FFFFFF', darkButtons: true };
/** The opening animation keeps the bar black until it has faded. */
let splashOver = false;
const apply = () => {
  if (splashOver) native?.setNavigationBar(wanted.color, wanted.darkButtons);
};

export function showNavigationBar(): void {
  splashOver = true;
  apply();
}

/** A dark screen's bottom bar, back to white when it closes. */
export function useDarkNavigationBar(color: string | null): void {
  useEffect(() => {
    if (!color) return;
    wanted = { color, darkButtons: false };
    apply();
    return () => {
      wanted = { color: '#FFFFFF', darkButtons: true };
      apply();
    };
  }, [color]);
}
