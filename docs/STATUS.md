# Status: integrations, acceptance tests, credentials and limitations

As of 22 December 2026. Repository: `voilamark-next`, local git with no remote yet.

## Integration status

Key:

- **Mock-tested:** covered by automated tests against a faithful mock of the provider.
- **Live-verified:** exercised against the real service.
- **Unavailable:** not built for this release, or blocked by an external permission.

| Integration | Status | Notes |
|---|---|---|
| PostgreSQL + Prisma migrations | **Live-verified** | 3 committed migrations; dev and test databases created with `migrate`, never `db push`. |
| Durable job queue and worker | **Live-verified** (local) | Leases, retries, dead letters, dedupe keys, cancellation; restart test passes. |
| Website analysis (fetch + robots.txt) | Mock-tested | The fetcher blocks private addresses and obeys robots.txt. Live fetching runs only as part of an approved AI analysis. |
| OpenAI: text (concepts, profile, summaries, classification, personalisation) | Mock-tested | Not called live; no live spend approved yet. The model is chosen from the account's live model list, by preference order. |
| OpenAI: images | **Live-verified** (22 Dec 2026) | One 1024×1024 image generated live with `gpt-image-2.6-sunburst`, chosen from the account's model list. Metered as one call (2 credits, about $0.07 at the configured price). Reference images supported. |
| Google Gemini: images (alternative provider) | Mock-tested | Choose OpenAI or Gemini in the Image studio. Key configured in `.env`; needs Super Admin approval and a budget. Model verified from the key's model list (preferred `gemini-2.5-flash-image`). Not called live. |
| FFmpeg video rendering | **Live-verified** (local) | Real H.264 render: image motion, subtitles drawn from real Plus Jakarta Sans glyph outlines, logo end card. |
| Your own images and video for posts | **Live-verified** (browser) + mock-tested publishing | Upload up to nine images, or one MP4/MOV video of up to 10 minutes and 200 MB. Videos are checked with ffprobe and get a poster frame. Published as a LinkedIn multi-image or video post. |
| Konva design editor and export | **Live-verified** (browser) | Export validated by Sharp and attached to the post. |
| LinkedIn OAuth and publishing (Posts, Images, Videos APIs) | Mock-tested; app configured | Client ID and secret are set and the sign-in link is valid. You still need to add `http://localhost:5192/api/connections/linkedin/callback` as an authorized redirect URL in the LinkedIn app, then connect. |
| LinkedIn company pages and engagement metrics | Unavailable until approved | Needs the Community Management API product (`w_organization_social`, `r_organization_admin`, `r_organization_social`). |
| LinkedIn Lead Sync (native lead forms) | Unavailable | Needs the Lead Sync API. Hosted VoilaMark forms work without it. |
| Public enquiry forms | **Live-verified** (browser) | A submission from a real browser landed in the correct workspace. |
| Serper discovery | Mock-tested | Not called live; no live spend approved yet. Rules from the previous app are kept: google.com/goto results dropped, LinkedIn activity-id dates, no date filter on general searches. |
| Native LinkedIn search | Unavailable | Not offered by LinkedIn to this app. Never simulated; shown as unavailable in Lead Finder. |
| Licensed business-data provider | Unavailable | Adapter slot documented; needs a contract and key. |
| Agency mail server (SMTP, Nodemailer) | Mock-tested | One shared server for every customer, set in Settings → Integrations and tested before it is saved. Each customer has only a sender email, a sender name and an optional reply-to. Covers sending, bounce on rejection, auth failure pausing the campaign, and uncertain outcomes. Needs the real server details to verify live. |
| IMAP (ImapFlow + mailparser) | Mock-tested | UID sync, Message-ID dedupe, quoted-text stripping, bounce DSN detection, auto-reply detection. Needs a real mailbox to verify live. |
| Unsubscribe (RFC 8058 one-click + page) | Mock-tested | Signed tokens; tampering rejected. |
| System notification email | Unavailable until configured | Uses the agency mail server once it is set; until then notifications are in-app only. |
| Object storage | **Live-verified** (local disk) | S3 and R2 work through AppKit storage once bucket credentials are set. |
| Pexels stock footage, Runway generative video | Unavailable | Adapters disabled until a key and budget are approved. |
| Facebook Pages and Instagram (Graph API) | Mock-tested; needs a Meta app | One Facebook login connects the customer's Pages and linked Instagram professional accounts. Each post chooses LinkedIn, Facebook or Instagram, with the same approval and exactly-once publishing. Needs `META_APP_ID` and `META_APP_SECRET`, and Meta App Review for customers' Pages. Instagram fetches media from VoilaMark, so it only works once the app is on a public HTTPS address. |
| Agency mail server (Resend) | Live login verified | `smtp.resend.com` accepted the login. Default sender `noreply+voilamark@mail.bloomneo.com`. No email has been sent yet. |

## Acceptance tests (brief §23)

| # | Test | Result |
|---|---|---|
| 1 | Admin enrolls a customer, creates its login, configures the brand, assigns an employee | Pass (`tests/03-enrollment.test.ts`); also walked through in the browser |
| 2 | AI content → image → approval → scheduled LinkedIn post | Pass with mocked OpenAI and LinkedIn (`04-content`, `05-publishing`). Not live: needs approved OpenAI spend and LinkedIn app credentials. |
| 3 | Visitor submits a public form; the correct customer receives it immediately | Pass (`06-enquiries`); also verified from a real browser |
| 4 | Customer opens the enquiry and replies through the configured mailbox | Pass with mocked SMTP (`09-inbox`). Not live: needs a real SMTP mailbox. |
| 5 | Lead Finder retrieves real results, verifies them, creates prospects without fabrication | Pass with mocked Serper and web pages (`07-discovery`). **Real results not yet demonstrated:** needs approval for live Serper and OpenAI use. |
| 6 | Verified prospects → template campaign → review → approved scheduled execution | Pass with mocked SMTP (`08-campaigns`) |
| 7 | Replies synchronised through IMAP, classified, shown in the inbox | Pass with mocked IMAP (`09-inbox`) |
| 8 | Interested lead qualified and moved into the customer's CRM | Pass (`10-crm`) |
| 9 | A customer cannot see another customer's posts, enquiries, conversations, assets, leads or reports | Pass. Checks are spread across tests 01, 04, 06, 09, 10 and 11; all return 404 for other workspaces. |
| 10 | Scheduled jobs survive worker restarts without repeated publishing, duplicate emails or wrong billing | Pass (`12-restart`; also `05` and `08` crash cases) |

## Automated test results

`npm test`: **13 files, 78 tests, all passing**, run against `voilamark_next_test`:

- Providers are always mocked in tests. Real keys are blanked in `tests/setup-env.ts`.
- Typecheck is clean for both web and API.

## Credentials and permissions still needed

1. **Approval and budget for live OpenAI and Serper use.** The keys are present in `.env`; spend needs your decision. Then approve them in Settings → Integrations & AI.
2. **LinkedIn developer app for this deployment's domain.**
   - Redirect URI: `/api/connections/linkedin/callback`
   - Products: OpenID Connect and Share on LinkedIn
   - Optional: Community Management API, for company pages and engagement metrics
   - Optional: Lead Sync API, for native lead forms
3. **The agency mail server (for example Mailgun) and a verified sending domain per customer.** Needed for live campaigns, replies, notifications and password resets. Customers' sending domains need SPF and DKIM records on that server.
4. **IMAP details for each customer mailbox (optional).** Needed only to read replies into the Inbox.
5. **Production storage bucket (S3, R2 or Wasabi) and a hosting target.** Also a git remote, which is not created yet; this waits for your go-ahead.
6. **Optional:** Pexels or Runway keys and budgets, and a licensed business-data provider.

## Known limitations

- **AI output quality not yet reviewed live.** OpenAI has not been called live, so the generated copy and images have only been checked against the mocks.
- **Video has no voice-over.** Videos are built from images with motion, subtitles and a logo end card; cinematic generative video needs Runway, which is disabled. A voice-over could be added with OpenAI text-to-speech once AI spend is approved.
- **LinkedIn engagement metrics are only readable for company pages.** Member profiles do not expose them, and company pages need the Community Management API. Reports say so instead of showing estimates.
- **Carousels publish as multi-image posts.** LinkedIn document (PDF) carousels are not generated.
- **The campaign daily limit is a rolling 24 hours per campaign.** There is no per-mailbox cap across several campaigns yet.
- **Rate limiting is in memory, per API process.** With several API instances, put a shared limiter at the proxy.
- **The inbox imports only some mail.** It takes only replies to VoilaMark threads and mail from known leads or prospects, by design (privacy). Other mail in the customer's mailbox is never shown.
- **Gmail and Microsoft 365 mailboxes connect with app passwords.** There is no Google or Microsoft OAuth connection yet.
- **AppKit's development mode logs the database URL to the console.** Use a password-less local URL in development; production mode does not log it.
- **The demo seed is synthetic.** It creates no connected accounts, no published posts and no sent emails, so screenshots of those states are shown empty or pending.
