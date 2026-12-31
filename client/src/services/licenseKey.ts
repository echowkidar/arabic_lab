// The shape of a licence key: ALAB-XXXXX-XXXXX-XXXXX-XXXXX
const PREFIX = 'ALAB';
const BODY = 20;

export const keyChars = (v: string) => v.toUpperCase().replace(/[^A-Z0-9]/g, '');

export function formatLicenseKey(value: string): string {
  let raw = keyChars(value);
  if (PREFIX.startsWith(raw)) return raw; // the prefix is still being typed
  if (raw.startsWith(PREFIX)) raw = raw.slice(PREFIX.length);
  // pasted behind a prefix that was already there
  if (raw.length > BODY && raw.startsWith(PREFIX)) raw = raw.slice(PREFIX.length);
  const groups = raw.slice(0, BODY).match(/.{1,5}/g) || [];
  return [PREFIX, ...groups].join('-');
}

export const isCompleteKey = (v: string) => /^ALAB(-[A-Z0-9]{5}){4}$/.test(v);
