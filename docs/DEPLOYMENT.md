# Deployment

VoilaMark is one monolith that runs as two processes from the same build:

- **API** (`node dist/api/server.js`): serves `/api` and the built web app from `dist/web`. In production it never serves server code or source maps.
- **Worker** (`node dist/api/worker.js`): runs jobs and the scheduler. You may run more than one worker; jobs are claimed with `FOR UPDATE SKIP LOCKED`.

## Steps

1. **Provision.** Set up PostgreSQL 14 or later, persistent object storage (S3, R2 or Wasabi), and a container host such as Fly.io, Render or a VM. The provided `Dockerfile` includes FFmpeg.
2. **Set the environment.** Use [ENVIRONMENT.md](ENVIRONMENT.md):
   - `NODE_ENV=production`
   - all required secrets, generated fresh (e.g. `openssl rand -hex 32`)
   - `APP_BASE_URL` and `PUBLIC_API_URL` set to the public HTTPS origin
3. **Build:** `docker build -t voilamark .`, or `npm ci && npm run build`.
4. **Migrate (release step):** `npx prisma migrate deploy`. This applies only committed migrations and never resets data.
5. **Run.** One API process behind HTTPS (`trust proxy` is set to 1 hop) and at least one worker process. The `Procfile` shows the process types.
6. **Create the first Super Admin.** Either run `node -e` with bcrypt against the users table, or adapt `prisma/seed.ts` with production values. The seed scripts themselves refuse to run in production.
7. **LinkedIn.**
   - In the LinkedIn developer portal, add the redirect URI `https://<app>/api/connections/linkedin/callback`.
   - Add the "Sign In with LinkedIn using OpenID Connect" and "Share on LinkedIn" products.
   - For company pages, also request the Community Management API and set `LINKEDIN_ORG_SCOPES=true`.
8. **Providers.** In **Settings → Integrations & AI**, approve OpenAI and Serper with monthly budgets. Then set each customer's limits.

## Backups and recovery

**Backups:**

- `scripts/backup.sh` writes a compressed `pg_dump` and, for local-disk storage, a tar of the files. It keeps the last 14 of each. Schedule it daily, e.g. with cron or a platform job.
- Also enable the database provider's point-in-time recovery where available.
- For S3 or R2 storage, enable bucket versioning.

**Restore:**

1. Create an empty database.
2. Run `pg_restore --clean --if-exists --no-owner -d "$NEW_DATABASE_URL" backups/voilamark-<stamp>.dump`.
3. Run `npx prisma migrate deploy` (a no-op when the dump is current).
4. Check the restored data, then point `DATABASE_URL` at it.

Keep `VOILA_SECURITY_ENCRYPTION_KEY` with the backup in a secrets manager. Without it, stored OAuth and mailbox credentials cannot be decrypted, and customers will need to reconnect.

## Operations

| Area | What to watch |
|---|---|
| Health | `GET /health` |
| Jobs | **Settings → Audit log & jobs** shows queued, running and dead jobs, with retry and cancel. |
| Uncertain publishes and emails | A person confirms what happened before anything is retried. |
| Retention | Runs daily. Each customer's retention days are set on its record (defaults: enquiries 730 days, discovery results 180 days). |
