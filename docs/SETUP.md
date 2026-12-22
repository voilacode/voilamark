# Setup

## Requirements

- Node.js 20.11 or later (developed on 26)
- PostgreSQL 14 or later
- FFmpeg on the `PATH`, or `FFMPEG_PATH`, for video rendering
- Google Chrome, only for the screenshot script

## First run

```bash
npm install
cp .env.example .env
```

Fill in `.env` as described in [ENVIRONMENT.md](ENVIRONMENT.md). The minimum is:

- `DATABASE_URL`
- `VOILA_AUTH_SECRET`
- `VOILA_SECURITY_ENCRYPTION_KEY` (64 hex characters)
- `VM_HASH_SECRET`

Then create the databases and load the starting data:

```bash
createdb voilamark_next_dev
createdb voilamark_next_test
npx prisma migrate deploy
npm run db:seed
npm run db:seed -- --demo   # optional: synthetic demo workspace for walkthroughs
npm run dev
```

- **Web:** http://localhost:5192. The dev server proxies `/api`, so the session cookie stays on the same origin.
- **API:** http://localhost:3020.
- **Worker:** runs in the same `npm run dev` terminal. It publishes, sends, syncs mailboxes and runs discovery.

## Test accounts (development database only)

| Role | Email | Password |
|---|---|---|
| Super Admin | admin@voilamark.test | VoilaMark-Admin-2026 |
| Employee | priya@voilamark.test | VoilaMark-Staff-2026 |
| Employee | arjun@voilamark.test | VoilaMark-Staff-2026 |
| Customer (demo seed) | kavya@sunrise-clinic.test | Sunrise-Demo-2026 |
| Customer (demo seed) | ops@northwind-labs.test | Northwind-Demo-2026 |

These are also recorded in `prisma/seed.ts` and `prisma/seed-demo.ts`. Both seed scripts refuse to run when `NODE_ENV=production`.

The demo workspace is synthetic and uses `.test` domains. It deliberately contains no connected accounts, no published posts and no sent emails. Those states only ever come from real provider confirmations.

## Commands

| Command | Purpose |
|---|---|
| `npm run dev` | API, worker and web with reload |
| `npm test` | 78 tests on `voilamark_next_test`. Migrations are applied first; providers are always mocked. |
| `npm run typecheck` | Web and API type checks |
| `npm run build` | Web goes to `dist/web` (no source maps); API goes to `dist/api` |
| `npm run db:migrate:dev -- --name <change>` | Create and apply a new migration, then commit it |
| `npm run db:migrate:deploy` | Apply committed migrations (CI and production) |
| `npm run e2e:screens` | Browser screenshots and the visual QA report (needs the dev servers and the demo seed) |
| `npm run backup` | `pg_dump` plus stored files into `./backups` |

Rules:

- Never use `prisma db push`, `migrate reset` or `--accept-data-loss` on a database that holds data.
- Tests refuse to run against any database whose name does not end in `_test`.

## Turning on paid providers

Paid providers are off until a Super Admin approves them. Go to **Settings → Integrations & AI**:

1. Approve the provider.
2. Set its monthly budget.
3. Set each customer's credits and limits on the customer's **Services & limits** tab.

Until then, AI features, image generation and Lead Finder searches report that they are blocked. Nothing is faked.
