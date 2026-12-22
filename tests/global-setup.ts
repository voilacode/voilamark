import { execSync } from 'node:child_process';

/** Applies the committed migrations to the isolated test database before any test runs. */
export default function setup() {
  const url = 'postgresql://anupam@localhost:5432/voilamark_next_test';
  if (!/_test$/.test(new URL(url).pathname)) throw new Error('Refusing to run tests against a non-test database');
  execSync('npx prisma migrate deploy', { env: { ...process.env, DATABASE_URL: url }, stdio: 'pipe' });
}
