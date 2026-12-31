import crypto from 'crypto';
import bcrypt from 'bcryptjs';
import { prisma } from './prisma.js';
import { MAIN_LAB, MAIN_LAB_ID } from './labs.js';

// Runs on every server start, so it only ADDS accounts that are missing. An existing account
// keeps its password, name, cabin and active state.
//
// Passwords come from OWNER_PASSWORD, ADMIN_PASSWORD, PROFESSOR_PASSWORD and CABIN_PASSWORD (see .env.example).
// Without them, a new account gets a random password that is shown once in this log.

const STUDENT_NAMES = [
  'Zayd Al-Farsi', 'Layla Hassan', 'Omar Farooq', 'Fatima Zahra', 'Bilal Ahmed',
  'Maryam Khalid', 'Hamza Idris', 'Aisha Siddiqui', 'Yusuf Qasim', 'Noor Al-Huda',
  'Ibrahim Malik', 'Sana Tariq', 'Ali Raza', 'Hafsa Bint-Umar', 'Mustafa Karim',
  'Khadijah Noor', 'Salman Farsi', 'Zainab Qureshi', 'Haroon Rasheed', 'Asmahan Begum',
  'Tariq Ziyad', 'Sumayya Ammar', 'Adnan Sami', 'Rania Bashir', 'Mahmood Ghaznavi',
];

/** Easy to read out and type: no 0/o, 1/l/i. */
function randomPassword(): string {
  const letters = 'abcdefghjkmnpqrstuvwxyz23456789';
  return Array.from({ length: 12 }, () => letters[crypto.randomInt(letters.length)]).join('');
}

class PasswordSetting {
  /** From the settings, or null when it is not (usefully) set. */
  readonly chosen: string | null;
  private generated: string | null = null;

  constructor(
    readonly envName: string,
    /** Was shown on the sign-in page of older versions: everybody may know it. */
    readonly oldPublic?: string,
  ) {
    const value = process.env[envName] || '';
    this.chosen = value.length >= 6 && value !== oldPublic ? value : null;
    if (value && !this.chosen) {
      console.error(`❌ ${envName} is not used: it needs at least 6 characters and must not be an old public password.`);
    }
  }

  forNewAccount(username: string): string {
    if (this.chosen) return this.chosen;
    if (!this.generated) {
      this.generated = randomPassword();
      console.log(`🔑 Password for new ${this.envName === 'CABIN_PASSWORD' ? 'cabin accounts' : `account "${username}"`}: ${this.generated}   (write it down, it is shown only once)`);
    }
    return this.generated;
  }
}

const stillPublic: string[] = [];

async function ensureAccount(account: { labId: string | null; username: string; name: string; role: string; cabinNumber?: number }, password: PasswordSetting) {
  const existing = await prisma.user.findUnique({ where: { username: account.username } });
  if (existing) {
    // The only change ever made to an existing account: its old public password is replaced
    // once a new one is set. A password somebody already changed is left alone.
    if (!password.oldPublic || !(await bcrypt.compare(password.oldPublic, existing.passwordHash))) return;
    if (!password.chosen) {
      stillPublic.push(account.username);
      return;
    }
    await prisma.user.update({ where: { id: existing.id }, data: { passwordHash: await bcrypt.hash(password.chosen, 10) } });
    console.log(`🔑 ${account.username}: old public password replaced by ${password.envName}`);
    return;
  }

  if (account.cabinNumber) {
    const holder = await prisma.user.findFirst({ where: { labId: account.labId, cabinNumber: account.cabinNumber } });
    if (holder) {
      console.log(`ℹ️ ${account.username} not created: cabin ${account.cabinNumber} belongs to ${holder.username}`);
      return;
    }
  }
  const passwordHash = await bcrypt.hash(password.forNewAccount(account.username), 10);
  await prisma.user.create({ data: { ...account, passwordHash, isActive: true } });
  console.log(`✅ Account created: ${account.username}`);
}

/** For a forgotten admin or professor password, run by hand (see PRODUCTION-NOTES.md). */
async function resetPassword(username = '') {
  const user = await prisma.user.findUnique({ where: { username: username.toLowerCase().trim() } });
  if (!user) throw new Error(`There is no account "${username}".`);
  const password = randomPassword();
  await prisma.user.update({ where: { id: user.id }, data: { passwordHash: await bcrypt.hash(password, 10) } });
  console.log(`🔑 New password for ${user.username}: ${password}`);
}

async function main() {
  const [command, username] = process.argv.slice(2);
  if (command === '--reset-password') return resetPassword(username);

  // The app owner hands out licence keys and belongs to no lab. Kept apart from the lab's "admin".
  await ensureAccount({ labId: null, username: 'owner', name: 'App owner', role: 'OWNER' }, new PasswordSetting('OWNER_PASSWORD'));

  // The first lab. Its cabins work once a licence key was entered, like in every other lab.
  const labId = MAIN_LAB_ID;
  await prisma.lab.upsert({ where: { id: labId }, update: {}, create: { id: labId, ...MAIN_LAB } });
  await ensureAccount({ labId, username: 'professor', name: 'Prof. MOHD FAIZAN BEG', role: 'PROFESSOR' }, new PasswordSetting('PROFESSOR_PASSWORD', 'Prof@Lab2026'));
  await ensureAccount({ labId, username: 'admin', name: 'Lab System Administrator', role: 'ADMIN' }, new PasswordSetting('ADMIN_PASSWORD', 'Admin@Lab2026'));

  const cabinPassword = new PasswordSetting('CABIN_PASSWORD', 'Student@Lab2026');
  for (let i = 1; i <= 25; i++) {
    const pad = String(i).padStart(2, '0');
    await ensureAccount({ labId, username: `cabin${pad}`, name: `${STUDENT_NAMES[i - 1]} (Cabin ${pad})`, role: 'STUDENT', cabinNumber: i }, cabinPassword);
  }

  if (stillPublic.length) {
    console.warn(`⚠️ These accounts still use the OLD PUBLIC password: ${stillPublic.join(', ')}. Set new ones in .env (see .env.example) or change them in the app.`);
  }
}

main()
  .catch((e) => {
    console.error('❌ Error preparing the accounts:', e);
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
