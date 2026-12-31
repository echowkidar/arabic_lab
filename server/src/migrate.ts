import fs from 'fs';
import path from 'path';
import './config.js'; // loads .env
import { prisma } from './prisma.js';
import { MAIN_LAB_ID, MAIN_LAB } from './labs.js';

// Runs before "prisma db push" on every start. It prepares databases from the time when the app
// had a single lab: db push refuses those changes, and the server would not start. Everything
// that exists then belongs to the first lab. On a new or an already prepared database it does nothing.

const columnsOf = async (table: string) =>
  (await prisma.$queryRawUnsafe<{ name: string }[]>(`PRAGMA table_info("${table}")`)).map((c) => c.name);

/** A complete copy next to the database, made before anything is changed. */
async function backup() {
  const [main] = await prisma.$queryRawUnsafe<{ file: string }[]>('PRAGMA database_list');
  const dir = main?.file ? path.dirname(main.file) : path.resolve(process.cwd(), './prisma');
  const file = path.join(dir, `backup-before-labs-${new Date().toISOString().replace(/[:.]/g, '-')}.db`);
  await prisma.$executeRawUnsafe(`VACUUM INTO '${file.replace(/'/g, "''")}'`);
  if (!fs.existsSync(file) || fs.statSync(file).size === 0) throw new Error(`The backup ${file} was not written.`);
  console.log(`💾 Database copied to ${file}`);
}

async function main() {
  const user = await columnsOf('User');
  if (user.length === 0 || user.includes('labId')) return;
  await backup();

  const steps = [
    `CREATE TABLE IF NOT EXISTS "Lab" (
      "id" TEXT NOT NULL PRIMARY KEY,
      "name" TEXT NOT NULL,
      "code" TEXT NOT NULL,
      "department" TEXT,
      "contact" TEXT,
      "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
    )`,
    'CREATE UNIQUE INDEX IF NOT EXISTS "Lab_code_key" ON "Lab"("code")',
    `INSERT OR IGNORE INTO "Lab" ("id", "name", "code", "department", "createdAt")
      VALUES ('${MAIN_LAB_ID}', '${MAIN_LAB.name}', '${MAIN_LAB.code}', '${MAIN_LAB.department}', ${Date.now()})`,
    'ALTER TABLE "User" ADD COLUMN "labId" TEXT',
    `UPDATE "User" SET "labId" = '${MAIN_LAB_ID}'`,
    // A cabin number and a Roll No are unique within their lab from now on.
    'DROP INDEX IF EXISTS "User_cabinNumber_key"',
    'CREATE UNIQUE INDEX "User_labId_cabinNumber_key" ON "User"("labId", "cabinNumber")',
  ];
  // Tables that very old versions did not have yet are made by db push.
  if ((await columnsOf('Learner')).length) {
    steps.push(
      `ALTER TABLE "Learner" ADD COLUMN "labId" TEXT NOT NULL DEFAULT '${MAIN_LAB_ID}'`,
      'DROP INDEX IF EXISTS "Learner_rollNo_key"',
      'CREATE UNIQUE INDEX "Learner_labId_rollNo_key" ON "Learner"("labId", "rollNo")',
    );
  }
  if ((await columnsOf('MediaItem')).length) {
    steps.push(`ALTER TABLE "MediaItem" ADD COLUMN "labId" TEXT NOT NULL DEFAULT '${MAIN_LAB_ID}'`);
  }
  await prisma.$transaction(steps.map((sql) => prisma.$executeRawUnsafe(sql))); // all or nothing
  console.log('✅ Database prepared for several labs: everything so far belongs to the first lab.');
}

main()
  .catch((e) => {
    console.error('❌ The database could not be prepared, nothing was changed:', e);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
