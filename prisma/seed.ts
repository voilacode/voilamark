/**
 * Development seed. Creates the platform accounts used for local sign-in and browser checks.
 * Refuses to run in production. Safe to re-run: existing users are left as they are.
 *
 * Local test credentials (development database only, never production):
 *   Super Admin  admin@voilamark.test      VoilaMark-Admin-2026
 *   Employee     priya@voilamark.test      VoilaMark-Staff-2026
 *   Employee     arjun@voilamark.test      VoilaMark-Staff-2026
 *   Customer users are created during enrollment (see the demo seed: npm run db:seed -- --demo).
 */
import 'dotenv/config';
import { PrismaClient } from '@prisma/client';
import bcrypt from 'bcrypt';
import { seedDemo } from './seed-demo.js';

if (process.env.NODE_ENV === 'production') {
  console.error('Refusing to seed a production database.');
  process.exit(1);
}

const prisma = new PrismaClient();

export const SEED_USERS = [
  { email: 'admin@voilamark.test', name: 'Anupam Rao', role: 'SUPER_ADMIN' as const, password: 'VoilaMark-Admin-2026' },
  { email: 'priya@voilamark.test', name: 'Priya Menon', role: 'EMPLOYEE' as const, password: 'VoilaMark-Staff-2026' },
  { email: 'arjun@voilamark.test', name: 'Arjun Shah', role: 'EMPLOYEE' as const, password: 'VoilaMark-Staff-2026' },
];

async function main() {
  for (const u of SEED_USERS) {
    const exists = await prisma.user.findUnique({ where: { email: u.email } });
    if (exists) continue;
    await prisma.user.create({ data: { email: u.email, name: u.name, role: u.role, passwordHash: await bcrypt.hash(u.password, 10), passwordChangedAt: new Date() } });
    console.log(`created ${u.role} ${u.email}`);
  }
  if (process.argv.includes('--demo')) await seedDemo(prisma);
}

main().then(() => prisma.$disconnect()).then(() => process.exit(0)).catch(async (e) => { console.error(e); await prisma.$disconnect(); process.exit(1); });
