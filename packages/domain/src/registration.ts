/** Vehicle registration numbers and makes, as New Wash stores them. */

/** "ap 39 ab 1234" → "AP39AB1234", the shape New Wash stores. */
export function normalizeRegistration(input: string): string {
  return input.trim().toUpperCase().replace(/\s+/g, '');
}

export function isValidRegistration(registration: string): boolean {
  return /^[A-Z0-9-]{4,15}$/.test(registration);
}

export const VEHICLE_MAKE_MAX = 40;

/** A whole Indian plate, down to its last character: AP39AB1234 or 22BH1234AA. Never a mobile or a name. */
export function isFullPlate(registration: string): boolean {
  return /^([A-Z]{2}\d{1,2}[A-Z]{1,3}\d{4}|\d{2}BH\d{4}[A-Z]{1,2})$/.test(registration);
}
