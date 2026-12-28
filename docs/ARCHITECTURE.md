# Paws of Hope — Technical Architecture

> Stage 1 deliverable. This document records the architectural decisions, the options
> considered, and the implications of each choice. It is the reference for all later stages.

---

## 1. Goals that drive the architecture

| Goal | Architectural consequence |
| --- | --- |
| Transparency & financial accountability | Append-only financial tables, audit log on every privileged mutation, calculated balance kept separate from provider balance |
| Works before external credentials exist | Dual database driver (local SQLite for development, Supabase Postgres for production) behind one repository interface |
| Payments that never lie | Payment status only becomes `completed` after provider-side verification; an initiated payment is `pending` |
| No source-code editing for content | `settings` table (key/value JSON) drives branding, homepage sections, navigation, footer, SEO |
| Modular payments | `PaymentProvider` interface — Pesapal (sandbox) and a local test adapter ship now, Flutterwave can be added without touching business logic |
| Security | Server-side validation (Zod), role-based authorisation, RLS in Postgres, rate limiting, no secrets in client bundles |

---

## 2. Stack (as proposed, with one addition)

| Layer | Choice | Notes |
| --- | --- | --- |
| Framework | **Next.js 16 (App Router) + React 19 + TypeScript** | Server Components for data pages, Server Actions for mutations, Route Handlers for webhooks/CSV export |
| Styling | **Tailwind CSS v4** | Design tokens defined once in `globals.css` (`@theme`), consumed by both public site and admin |
| Database | **Supabase Postgres** (production) / **`node:sqlite`** (local development) | See §3 — this is the one addition to the proposed stack |
| Auth | **Supabase Auth** (production) / local session store (development) | See §4 — same code path for authorisation logic |
| Media | **Supabase Storage** (production) / local `public/uploads` (development) | Same `storage` port, two adapters |
| Payments | **Pesapal (sandbox)** first + **local test adapter** | See §7 |
| Deployment | **Vercel** (or any Node host) | `output` defaults; no custom server |

**Why not change anything else?** The proposed stack is a good fit: one language end-to-end,
first-class server rendering (fast on slow mobile connections), managed Postgres with row-level
security, and free-tier-friendly hosting. Alternatives considered and rejected:

* *Express/API + separate SPA* — two codebases, worse SEO, slower first paint, more deployment surface.
* *Next.js + Prisma + hosted Postgres* — loses Supabase Auth/Storage/RLS, which the requirements name explicitly.
* *Next.js + Drizzle + SQLite only* — no managed production database, no RLS, no auth service.

---

## 3. Database: one schema, two drivers

The application never talks to a database directly. It talks to **repositories**
(`src/lib/db/repositories/*`) that implement a single interface. Two drivers implement it:

```
                 ┌──────────────────────────────┐
   pages/actions │  repositories (typed API)    │
                 └──────────────┬───────────────┘
                                │  DatabaseDriver interface
              ┌─────────────────┴──────────────────┐
              │                                    │
   ┌──────────▼──────────┐             ┌───────────▼───────────┐
   │ SqliteDriver        │             │ SupabaseDriver        │
   │ node:sqlite (built  │             │ @supabase/supabase-js │
   │ into Node ≥ 22.5)   │             │ PostgREST + rpc()     │
   │ file: data/app.db   │             │ + RLS policies        │
   └─────────────────────┘             └───────────────────────┘
```

* **Driver selection** (`src/lib/db/index.ts`): `DATABASE_DRIVER=supabase` uses Supabase;
  `DATABASE_DRIVER=sqlite` (default when `SUPABASE_URL` is absent) uses the local file.
* **Local driver** exists so the entire product — including `/admin`, uploads and the payment
  test adapter — is runnable and testable *before* any external account is created. It is a
  development/test driver, not a production target.
* **Schema parity**: `db/schema.sqlite.sql` and `supabase/migrations/*.sql` describe the same
  logical model (same tables, columns, constraints, indexes). Both are checked in; a parity
  checklist lives in `docs/DATABASE.md`.
* **Aggregates** (impact page, dashboard totals) are SQL `SUM/COUNT/GROUP BY` in the SQLite
  driver and Postgres functions (`rpc`) in the Supabase driver.

### 3.1 Relational model

```
roles ─┬─< admin_users ──────────────< audit_logs
       │
dogs ──┼─< dog_photos
       ├─< dog_updates
       ├─< stories (dog_id nullable)
       ├─< campaign_dogs >── campaigns
       ├─< donations ──< payment_transactions
       ├─< expenses
       └─< (allocations are derived: donations.dog_id / expenses.dog_id)

settings (key/value) · contact_messages · newsletter_subscribers · media · fx_rates
```

Financial tables are **append-only**, enforced by database triggers
(`expenses`, `payment_transactions`, `audit_logs` raise on `UPDATE`/`DELETE`).
`donations.status` may transition (`pending → completed|failed|cancelled|refunded`) but every
transition writes an audit row. Expenses can be *corrected* only by recording a compensating
entry, never by editing history.

### 3.2 Money

* Amounts stored as **integer minor units**? No — UGX has no minor unit in practice. Amounts are
  stored as `NUMERIC(18,2)` in Postgres / `REAL`-safe `TEXT`-validated numbers in SQLite, always
  paired with an explicit `currency` code (ISO-4217).
* Cross-currency totals: each confirmed donation records `amount_ugx` using the configured FX
  rate at confirmation time (`fx_rates` table), so the dashboard total is stable even if rates
  change later. The finance page shows both the UGX total and the per-currency breakdown.
* **Calculated balance ≠ provider balance.** The dashboard labels the calculated figure as
  "recorded available balance" and shows the provider-side figure only when an admin manually
  reconciles it (stored in settings with a timestamp).

---

## 4. Authentication & authorisation

* `/admin/**` is protected in three layers:
  1. `src/proxy.ts` (Next 16 request proxy) redirects unauthenticated visitors away from `/admin`.
  2. `requireAdmin()` inside every Server Action / Route Handler — server functions are reachable
     by direct POST, so authorisation is never assumed from the client.
  3. Database-level: Supabase RLS restricts private tables to the service role / authenticated admins.
* **Production**: Supabase Auth (email + password), session cookie handled by `@supabase/ssr`.
* **Local development**: `admin_users.password_hash` (scrypt, per-user salt) + HMAC-signed,
  httpOnly, SameSite=Lax session cookie. Same `signIn()/getSession()/signOut()` interface.
* **Roles** (table `roles`): `super_admin`, `admin`, `editor`, `viewer` with a permission map
  (`donations:read`, `finance:write`, `settings:write`, …). Permission checks are centralised in
  `src/lib/auth/permissions.ts`.
* **Password recovery**: Supabase flow in production; in local mode the app refuses silently and
  documents the CLI reset procedure (no secret-bearing emails are faked).

---

## 5. Content management (no source-code editing)

`settings` rows are typed by `src/lib/settings/keys.ts` and grouped:

* `brand.*` — site name, logo, colours, font pair
* `home.*` — hero image/heading/copy, ordered list of visible sections
* `nav.*` / `footer.*` — links, contact block, socials
* `about.*`, `donate.*` — page copy
* `seo.*` — default title/description/OG image
* `payments.*` — active provider, currencies, suggested amounts

Writes go through a Server Action that (a) checks `settings:write`, (b) validates with Zod,
(c) writes an audit row, (d) `revalidateTag`s the public pages. Admin UI provides a
**preview** (draft values rendered in a preview route) before **publish**.

---

## 6. Public site map

| Route | Data |
| --- | --- |
| `/` | settings + featured dogs + real aggregates + latest stories/updates |
| `/dogs` | searchable/filterable directory (status, location, sort, pagination) |
| `/dogs/[slug]` | profile, gallery, progress bar, updates, donate CTA |
| `/donate` | dog or general campaign; suggested/custom amount, currency, anonymity |
| `/donate/status?ref=` | authoritative payment status (never trusting the redirect alone) |
| `/impact` | aggregates from actual records only |
| `/stories`, `/stories/[slug]` | rescue articles |
| `/about`, `/contact`, `/privacy`, `/terms` | static + settings-driven copy |
| `/sitemap.ts`, `/robots.ts` | generated from published records |

Every figure on `/` and `/impact` comes from repository aggregate functions — there is no
hard-coded statistic anywhere in the codebase.

---

## 7. Payments

```ts
interface PaymentProvider {
  readonly id: string
  createPayment(input: CreatePaymentInput): Promise<{ redirectUrl: string; providerReference: string }>
  verify(input: VerifyInput): Promise<VerifiedPayment>   // server-to-server status query
  verifyWebhook(req: Request): Promise<VerifiedPayment>  // signature/IPN validation
}
```

* **`pesapal`** — sandbox adapter: OAuth2 consumer token → order request → IPN callback +
  order-status query for independent verification. Credentials only in server env vars.
* **`test`** — local adapter that renders an explicit "TEST PAYMENT — no money moves" page with
  succeed/fail buttons so the whole donation lifecycle is exercisable offline. Always labelled
  in the UI and in the admin banner.
* **State machine**: `pending → completed | failed | cancelled`, `completed → refunded`.
  A donation row is created as `pending` with a unique reference; the webhook/verify path is the
  *only* code path that can set `completed`, and it must confirm **reference + amount + currency**
  before doing so. Duplicate provider callbacks are ignored via a unique constraint on
  `(provider, provider_transaction_id)` and an idempotent status guard.
* **Never stored**: card numbers, CVV, wallet PINs. Only provider references and masked metadata.
* **Live mode stays off** until the organisation completes merchant onboarding; `PAYMENTS_MODE=sandbox|live`
  defaults to `sandbox`, and the UI shows a persistent sandbox banner.

---

## 8. Security & privacy checklist

* Zod validation on every server entry point (actions + route handlers).
* Parameterised SQL only (SQLite prepared statements; Supabase PostgREST/RPC — no string SQL).
* React escaping for all user content; no `dangerouslySetInnerHTML` on untrusted input.
* Rate limiting (sliding window, in-memory) on `/api/auth/*`, `/api/donations/*`, `/api/contact`,
  `/api/newsletter`.
* Upload allow-list (mime + extension + size), randomised filenames, storage outside `public/`
  in production (Supabase Storage), path traversal rejected.
* Secrets only in server env (`PAYPAL…`, `SUPABASE_SERVICE_ROLE_KEY`, `SESSION_SECRET`); the
  browser only ever sees `NEXT_PUBLIC_SUPABASE_ANON_KEY` (protected by RLS).
* Donor email/name are never rendered publicly; `is_anonymous` hides display names everywhere.
* Error boundaries never leak stack traces or SQL to visitors; server logs carry the details.

---

## 9. Rendering & performance

* Server Components by default; client components only where interaction is required
  (filters, gallery, donate form, admin tables).
* `next/image` with explicit sizes, `priority` only on the hero; AVIF/WebP via Next optimizer.
* Public pages are dynamic (fresh data) but cheap: one repository call per section, no N+1.
* Fonts self-hosted through `next/font` (zero layout shift, no third-party requests).
* Target: Lighthouse ≥ 90 Performance/Accessibility/Best-Practices/SEO on mobile throttled.

---

## 10. Repository layout

```
docs/                    ARCHITECTURE.md, DATABASE.md, DEPLOYMENT.md, PAYMENTS.md, TESTING.md
db/                      schema.sqlite.sql (local driver)
supabase/migrations/     0001_init.sql … (Postgres driver + RLS + functions)
src/
  app/                   public site ((marketing) group) + /admin + /api
  components/            design system (ui/) + marketing/ + admin/
  lib/
    db/                  driver interface, drivers, repositories, aggregates
    auth/                sessions, permissions, guards
    payments/            provider interface, pesapal/, test/
    settings/            typed settings access
    validation/          zod schemas
    audit/               audit logging helper
    mail/                receipt/notification port (log driver now, SMTP/Resend later)
    rate-limit/          sliding window limiter
scripts/                 seed, reset-admin-password, parity check
```

---

## 11. Stage → deliverable map

| Stage | Deliverable | Verified by |
| --- | --- | --- |
| 1 | This document, `.env.example` | review |
| 2 | Project structure, both schemas, drivers, repositories, seed | `npm run db:setup && npm run db:seed`, type-check |
| 3 | Design system + public pages | visual + `npm run build` |
| 4 | Auth, `/admin` shell, dashboard overview | login/logout/protected-route tests |
| 5 | Dog, campaign, story, content-management modules | CRUD round-trips |
| 6 | Donation records, finance, audit, CSV export | scripted financial scenario |
| 7 | Pesapal sandbox + test adapter, status page | sandbox flow docs + local test flow |
| 8 | Rate limiting, validation, upload hardening, tests | `npm test` |
| 9 | SEO, a11y, perf pass | Lighthouse + `npm run build` |
| 10 | Deployment & documentation | fresh-clone rehearsal |
