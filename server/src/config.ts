import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import dotenv from 'dotenv';

dotenv.config();

// SHA-256 of the key that was part of older versions. It is known to others, so it is
// refused even when an old .env still contains it.
const PUBLISHED_KEY_SHA256 = '3db934ce8dc6e77878292ecaa26ddaeec79824062c016e78dc2651d063b21672';
const MIN_KEY_LENGTH = 32;

function loadJwtSecret(): string {
  const fromEnv = (process.env.JWT_SECRET || '').trim();
  if (fromEnv) {
    const published = crypto.createHash('sha256').update(fromEnv).digest('hex') === PUBLISHED_KEY_SHA256;
    if (!published && fromEnv.length >= MIN_KEY_LENGTH) return fromEnv;
    console.warn(`⚠️ JWT_SECRET is ignored: ${published ? 'it is the old public key' : `it needs at least ${MIN_KEY_LENGTH} characters`}. Using this server's own key.`);
  }

  // Kept next to the database: the same Docker volume, so logins survive an update.
  const file = path.resolve(process.cwd(), './prisma/.jwt-secret');
  try {
    const saved = fs.existsSync(file) ? fs.readFileSync(file, 'utf8').trim() : '';
    if (saved.length >= MIN_KEY_LENGTH) return saved;
    const created = crypto.randomBytes(48).toString('base64url');
    fs.writeFileSync(file, created, { mode: 0o600 });
    return created;
  } catch (e) {
    console.error(`❌ Could not save the login key in ${file}: ${(e as Error).message}. Everyone has to sign in again after each restart.`);
    return crypto.randomBytes(48).toString('base64url');
  }
}

/** Signs every login, learner and file link of this server. */
export const JWT_SECRET = loadJwtSecret();
