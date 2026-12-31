import { prisma } from './prisma.js';

/** The lab that existed before there were several. Its cabins keep their names "cabin01", "cabin02" ... */
export const MAIN_LAB_ID = 'main';
export const MAIN_LAB = { name: 'Arabic Language Laboratory', code: 'arabic', department: 'Department of Arabic' };

export const MAX_CABINS_PER_KEY = 100;
export const MAX_CABINS_PER_LAB = 200;
/** The professor's screen shows at least this many cabins, active or not. */
const SHOWN_CABINS = 40;
export const cabinSlots = (limit: number) => Math.max(SHOWN_CABINS, limit);

/** A whole number that can be a cabin of some lab. */
export const isCabinNumber = (n: unknown): n is number => Number.isInteger(n) && (n as number) >= 1 && (n as number) <= MAX_CABINS_PER_LAB;

export const ACTIVE_KEY = { activatedAt: { not: null }, blockedAt: null };

type Db = Pick<typeof prisma, 'license'>;

/** Cabins 1 to this number are active: the active keys of the lab added up. */
export async function cabinLimitOf(labId: string | null, db: Db = prisma): Promise<number> {
  if (!labId) return 0;
  const sum = await db.license.aggregate({ where: { labId, ...ACTIVE_KEY }, _sum: { cabins: true } });
  return Math.min(MAX_CABINS_PER_LAB, sum._sum.cabins ?? 0);
}

const pad = (n: number) => String(n).padStart(2, '0');
export const cabinUsername = (lab: { id: string; code: string }, n: number) =>
  (lab.id === MAIN_LAB_ID ? `cabin${pad(n)}` : `${lab.code}-cabin${pad(n)}`);
export const cabinName = (n: number) => `Cabin ${pad(n)}`;
