# Environment variables

`.env.example` lists the variable names only. Never commit `.env`.

The backend reads configuration only through `src/api/lib/env.ts`, using AppKit's `configClass`.

## Core (required)

| Variable | Description |
|---|---|
| `NODE_ENV` | `development`, `production` or `test`. Production turns on secure cookies, CSP, `trust proxy`, and serving the built web app. |
| `DATABASE_URL` | PostgreSQL connection string. |
| `VOILA_AUTH_SECRET` | Signs session tokens. At least 32 random characters. |
| `VOILA_SECURITY_ENCRYPTION_KEY` | 64 hex characters (AES-256-GCM). Encrypts OAuth tokens and mailbox passwords. **Changing it makes stored credentials unreadable.** |
| `VOILA_SECURITY_CSRF_SECRET` | 32+ characters. Reserved for AppKit's CSRF helpers. |
| `VM_HASH_SECRET` | 32+ characters. Keyed hashes for IPs, unsubscribe tokens and form tokens. |
| `APP_BASE_URL` | Public URL of the web app. Used in form links and emails. |
| `PUBLIC_API_URL` | Public URL of the API. Used for one-click unsubscribe. |
| `VM_API_PORT` | API port (default 3020). |
| `VM_WEB_PORT` | Vite dev-server port (default 5173). |

## Behaviour

| Variable | Description |
|---|---|
| `VM_PROVIDER_MODE` | `live` (default) or `mock`. `mock` simulates providers and labels their output "Test mode". It is ignored in production and always on in tests. |
| `VM_API_RATE_LIMIT` | Requests per IP per 15 minutes on `/api` (default 600). Raise it locally, where every request comes from 127.0.0.1. |

## Providers

| Variable | Description |
|---|---|
| `OPENAI_API_KEY` | Server-side only. Also needs Super Admin approval and a budget in the app. |
| `GEMINI_API_KEY` | Optional second image provider. Needs approval and a budget. |
| `SERPER_API_KEY` | Lead Finder search. Needs approval and a budget. |
| `LINKEDIN_CLIENT_ID`, `LINKEDIN_CLIENT_SECRET` | From the LinkedIn developer app. |
| `LINKEDIN_REDIRECT_URI` | Must match the app exactly, e.g. `https://app.example.com/api/connections/linkedin/callback`. |
| `META_APP_ID`, `META_APP_SECRET` | Meta developer app (Business type) with **Facebook Login for Business**. Needed to connect Facebook Pages and Instagram professional accounts. Permissions: `pages_show_list`, `pages_read_engagement`, `pages_manage_posts`, `business_management`, `instagram_basic`, `instagram_content_publish`. Publishing for customers outside your own business needs Meta App Review. |
| `META_REDIRECT_URI` | Optional. Defaults to `APP_BASE_URL/api/connections/meta/callback`. Add the same URL under Facebook Login → Valid OAuth Redirect URIs. |
| `META_CONFIG_ID` | Optional. Facebook Login for Business configuration ID. When set, the sign-in uses it instead of a scope list. |
| `META_API_VERSION` | Optional. Graph API version, default `v23.0`. |
| `LINKEDIN_API_VERSION` | Optional `YYYYMM` value. Default: two months before today. |
| `LINKEDIN_ORG_SCOPES` | `true` requests company-page scopes. Needs the Community Management API product. |
| `SYSTEM_SMTP_URL`, `SYSTEM_MAIL_FROM` | Optional fallback for the agency mail server. The normal place to set it is **Settings → Integrations → Agency mail server**, where the password is stored encrypted. One server sends email for every customer (campaigns, replies, notifications and password resets). Each customer only has a sender email. `SYSTEM_MAIL_FROM` is the default From address. It must be on a domain verified on the relay. Customers on other domains send from it in their own name, with Reply-To set to their address. Resend: `smtps://resend:<API key>@smtp.resend.com:465`. |
| `PEXELS_API_KEY`, `RUNWAY_API_KEY` | Optional adapters. Off until approved. |
| `FFMPEG_PATH` | Defaults to `ffmpeg`. |

## Storage

Configured by AppKit storage:

| Variable | Description |
|---|---|
| `VOILA_STORAGE_DIR` | Local disk directory (development or a single server with a persistent volume). |
| `VOILA_STORAGE_STRATEGY` | Optional: `local`, `s3` or `r2`. |
| `AWS_S3_BUCKET`, `AWS_REGION`, `AWS_ACCESS_KEY_ID`, `AWS_SECRET_ACCESS_KEY`, `S3_ENDPOINT` | S3-compatible storage (e.g. Wasabi). |
| `CLOUDFLARE_R2_BUCKET`, `CLOUDFLARE_R2_ACCOUNT_ID`, `CLOUDFLARE_R2_ACCESS_KEY_ID`, `CLOUDFLARE_R2_SECRET_ACCESS_KEY` | Cloudflare R2. |

Files are never served publicly. They are streamed through `/api/assets/:id/file` after a tenant check.
