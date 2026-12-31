import crypto from 'crypto';

// ALAB-XXXXX-XXXXX-XXXXX-XXXXX: 19 random characters (95 bits, cannot be guessed) and one check
// character, so a mistyped key is recognised as such. No 0/O and 1/I, which look alike on paper.
const LETTERS = '23456789ABCDEFGHJKLMNPQRSTUVWXYZ';
const PREFIX = 'ALAB';
const LENGTH = 20;

// Odd weights: every single wrong character changes the sum.
const checkLetter = (body: string) =>
  LETTERS[[...body].reduce((sum, c, i) => sum + LETTERS.indexOf(c) * (2 * i + 1), 0) % LETTERS.length];

const format = (body: string) => [PREFIX, ...(body.match(/.{5}/g) as string[])].join('-');

export function newLicenseKey(): string {
  const body = Array.from({ length: LENGTH - 1 }, () => LETTERS[crypto.randomInt(LETTERS.length)]).join('');
  return format(body + checkLetter(body));
}

/** The key as it is stored, whatever way it was typed; null when it cannot be a key. */
export function readLicenseKey(input: unknown): string | null {
  if (typeof input !== 'string' || input.length > 100) return null;
  let body = input.toUpperCase().replace(/[^A-Z0-9]/g, '');
  if (body.length === PREFIX.length + LENGTH && body.startsWith(PREFIX)) body = body.slice(PREFIX.length);
  if (body.length !== LENGTH || [...body].some((c) => !LETTERS.includes(c))) return null;
  return checkLetter(body.slice(0, -1)) === body.slice(-1) ? format(body) : null;
}

export const maskLicenseKey = (key: string) => key.split('-').map((part, i, all) => (i === 0 || i === all.length - 1 ? part : '•••••')).join('-');
export const licenseNumber = (id: number) => `LIC-${String(id).padStart(5, '0')}`;
