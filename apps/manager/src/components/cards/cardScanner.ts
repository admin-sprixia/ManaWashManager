import { NativeModules } from 'react-native';

const scanner = NativeModules.CardScanner as { scan(): Promise<string | null> } | undefined;

/** The text of a card's QR, or null when the scanner was closed. Throws when this phone can't scan. */
export async function scanCard(): Promise<string | null> {
  if (!scanner) throw new Error('no scanner');
  return scanner.scan();
}
export const SCAN_FAILED = 'The scanner couldn’t open. Type the number on the card, like 2001.';
