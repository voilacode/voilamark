# VoilaMark

**Good marketing. Real business.** Powered by Voilacode Technologies.

VoilaMark is the platform Voilacode uses to run marketing and customer acquisition for enrolled businesses:

| Stage | What VoilaMark does |
|---|---|
| Create | AI content concepts, image art direction, a layered Konva design editor and FFmpeg video |
| Publish | Customer approval, then scheduled LinkedIn publishing through the official API |
| Capture | Branded public enquiry forms that put leads straight into the customer's workspace |
| Publish | LinkedIn, Facebook Pages and Instagram through their official APIs |
| Connect | Lead Finder discovery and verification, approved email campaigns sent through one agency mail server from each customer's own address, and an IMAP inbox |
| Convert | A simple CRM: leads, pipeline, meetings, deals and reports |

## Stack

- Helix / VoilaJSX conventions: `@voilajsx/appkit` 1.2.8 on the backend and `@voilajsx/uikit` 1.3.0 on the frontend, with FBCA auto-routing for both.
- React 18 and TypeScript, Vite and Tailwind 4.
- PostgreSQL with Prisma 6.19.3. Migrations are committed.
- A separate API process (`src/api/server.ts`) and worker process (`src/api/worker.ts`). They share a durable Postgres job queue.
- Integrations:
  - OpenAI (server-side only)
  - LinkedIn (official OAuth and the Posts, Images and Videos APIs)
  - Serper for discovery
  - Nodemailer for SMTP; ImapFlow and mailparser for IMAP
  - Sharp and FFmpeg for media
  - AppKit object storage: local disk, S3 or R2
- Every dependency version is pinned (`save-exact`).

## Quick start (development)

```bash
npm install
cp .env.example .env               # fill in values: see docs/ENVIRONMENT.md
createdb voilamark_next_dev && createdb voilamark_next_test
npx prisma migrate deploy          # applies the committed migrations
npm run db:seed                    # platform accounts (see prisma/seed.ts)
npm run db:seed -- --demo          # optional synthetic demo workspace
npm run dev                        # API :3020, worker, web :5192
npm test                           # 78 automated tests on voilamark_next_test
```

## Documentation

- [docs/SETUP.md](docs/SETUP.md): setup, test accounts and day-to-day commands
- [docs/ENVIRONMENT.md](docs/ENVIRONMENT.md): every environment variable
- [docs/DEPLOYMENT.md](docs/DEPLOYMENT.md): production deployment, backups and recovery
- [docs/STATUS.md](docs/STATUS.md): integration status, acceptance tests, test results, credentials still needed and known limitations
- [docs/screenshots/](docs/screenshots/): browser screenshots at 1440, 1280, 1024, 768 and 390 px, in light and dark mode
- [docs/framework/](docs/framework/): Helix, AppKit and UIKit reference guides
