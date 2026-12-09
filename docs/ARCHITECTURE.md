# RACER Robotic & Coding Academy — System Architecture

> Phase 1 deliverable: project file structure + database design.
> Companion files: `prisma/schema.prisma`, `prisma/sql/01_integrity.sql`, `prisma/sql/02_rls.sql`,
> `prisma/seed-data/chart-of-accounts.ts`.

---

## 1. Stack decisions

| Concern | Choice | Why |
|---|---|---|
| Framework | Next.js 16 (App Router, RSC, Server Actions), TypeScript strict | One deployable; Server Actions for mutations, Route Handlers only for webhooks / cron / PDF / exports |
| UI | Tailwind CSS v4 + shadcn/ui, TanStack Table, Recharts | |
| Forms | React Hook Form + Zod (same schema validated on client **and** server) | |
| DB | Supabase Postgres 15+ | RLS, `pg_cron`, `btree_gist` exclusion constraints |
| ORM | Prisma 7 (`prisma-client` generator, `@prisma/adapter-pg`) | Typed queries, migrations |
| Auth | Supabase Auth (email/password + magic link for parents, phone OTP optional) | |
| Payments | `PaymentGateway` interface → `MidtransAdapter`, `XenditAdapter`, `MockAdapter` | Swap provider per branch without touching billing logic |
| Messaging | Transactional outbox (`notification_jobs`) → WhatsApp (Meta Cloud API / Qontak / Wati) + email (Resend) | Retries, dedupe, no lost reminders |
| PDF | Server-side invoice PDF (jsPDF) via Route Handler | Same output in portal & email attachment |
| Jobs | Vercel Cron or Supabase `pg_cron` → `/api/cron/*` (secret-protected) | |

### Security model (defense in depth)

1. **Proxy (`proxy.ts`)** refreshes the Supabase session and redirects unauthenticated users away from `(dashboard)`, `(teacher)`, `(portal)`.
2. **Server-side guards** — every Server Action / Route Handler starts with `requireUser()` → `authorize(permission, { branchId })`. The UI hiding a button is never the control.
3. **RLS in Postgres** — enabled on every table. It applies to:
   - `supabase-js` calls made with the user's JWT (portal, realtime attendance board), and
   - Prisma calls wrapped in `withRLS(user, tx => ...)`, which runs `SET LOCAL ROLE authenticated` + `set_config('request.jwt.claims', …, true)` inside an interactive transaction.
   The raw Prisma client (service connection, bypasses RLS) is used only by cron jobs, webhooks and system posting rules.
4. **Finance isolation** — `accounts`, `journal_*`, `fiscal_periods` and reports are readable only by `SUPER_ADMIN` and `FINANCE` (enforced in RBAC *and* RLS).
5. **Ledger integrity in the DB** — balanced-entry constraint trigger, immutable posted journals, closed-period lock, overlap-free room/teacher scheduling (exclusion constraints), one active assignment per kit.
6. **Webhooks** — signature verification (Midtrans SHA512 / Xendit callback token), idempotent processing keyed on `(provider, event_key)`, amount re-verified against the invoice.
7. **Public endpoints** (lead form, slot picker) — Zod validation, rate limiting (Upstash), Cloudflare Turnstile, honeypot field, UU PDP consent timestamp stored on the lead.

---

## 2. Project file structure

```
racer-academy/
├── app/
│   ├── layout.tsx                         # Root: fonts, <Toaster/>, ThemeProvider
│   ├── globals.css                        # Tailwind v4 + shadcn tokens (RACER brand colours)
│   ├── error.tsx · not-found.tsx · loading.tsx
│   │
│   ├── (public)/                          # Marketing site — no auth
│   │   ├── layout.tsx                     # Public header/footer
│   │   ├── page.tsx                       # Landing page + <LeadCaptureForm/>
│   │   ├── courses/page.tsx               # Scratch · Python · Arduino · ROS catalogue
│   │   ├── courses/[slug]/page.tsx
│   │   ├── free-trial/page.tsx            # Step 1 lead form → Step 2 <TrialSlotPicker/>
│   │   ├── free-trial/confirmed/[token]/page.tsx
│   │   └── pay/[token]/page.tsx           # Invoice payment link (no login, tokenised)
│   │
│   ├── (auth)/
│   │   ├── login/page.tsx
│   │   ├── forgot-password/page.tsx
│   │   ├── reset-password/page.tsx
│   │   └── auth/callback/route.ts         # Supabase PKCE code exchange
│   │
│   ├── (dashboard)/                       # Staff back office: SUPER_ADMIN · BRANCH_MANAGER · FINANCE
│   │   ├── layout.tsx                     # Sidebar (role-filtered nav), BranchSwitcher, UserMenu
│   │   ├── dashboard/page.tsx             # KPIs: leads, trial→conversion %, active students, MRR, AR aging
│   │   ├── crm/
│   │   │   ├── leads/page.tsx             # TanStack table + filters
│   │   │   ├── leads/[leadId]/page.tsx    # Timeline, trial bookings, convert-to-student wizard
│   │   │   ├── pipeline/page.tsx          # Kanban: NEW → TRIAL_BOOKED → ATTENDED → CONVERTED/DROPPED
│   │   │   └── trial-slots/page.tsx       # Slot generator from teacher availability + kit capacity
│   │   ├── students/
│   │   │   ├── page.tsx · new/page.tsx
│   │   │   └── [studentId]/page.tsx       # Tabs: profile · guardians · enrollments · attendance · badges · invoices
│   │   ├── guardians/[guardianId]/page.tsx
│   │   ├── classes/
│   │   │   ├── page.tsx · new/page.tsx    # Batch list / create batch (course, teacher, room, recurring rule)
│   │   │   └── [batchId]/
│   │   │       ├── page.tsx               # Roster, schedule, kit allocation
│   │   │       └── sessions/[sessionId]/page.tsx   # Attendance sheet, QR display, lesson log
│   │   ├── schedule/page.tsx              # Week calendar: rooms × time, teacher view
│   │   ├── inventory/
│   │   │   ├── kits/page.tsx              # Serial register, status, condition
│   │   │   ├── kits/[kitId]/page.tsx      # Assignment history, maintenance log
│   │   │   └── kit-types/page.tsx
│   │   ├── lms/
│   │   │   ├── courses/page.tsx
│   │   │   ├── courses/[courseId]/page.tsx      # Modules → lessons → projects, milestones
│   │   │   ├── badges/page.tsx
│   │   │   └── submissions/page.tsx             # Review queue
│   │   ├── billing/
│   │   │   ├── invoices/page.tsx · invoices/new/page.tsx
│   │   │   ├── invoices/[invoiceId]/page.tsx    # Detail, payments, send, void, PDF
│   │   │   ├── subscriptions/page.tsx
│   │   │   ├── plans/page.tsx
│   │   │   └── payments/page.tsx                # Gateway transactions, manual receipt
│   │   ├── finance/                       # layout.tsx guard: SUPER_ADMIN | FINANCE only
│   │   │   ├── layout.tsx
│   │   │   ├── accounts/page.tsx          # Chart of Accounts tree
│   │   │   ├── journals/page.tsx · journals/new/page.tsx · journals/[entryId]/page.tsx
│   │   │   ├── ledger/page.tsx            # General Ledger by account, running balance
│   │   │   ├── expenses/page.tsx
│   │   │   ├── periods/page.tsx           # Open / close / lock fiscal periods
│   │   │   └── reports/
│   │   │       ├── profit-loss/page.tsx   # Laba Rugi
│   │   │       ├── balance-sheet/page.tsx # Neraca
│   │   │       ├── cash-flow/page.tsx     # Arus Kas (indirect)
│   │   │       └── trial-balance/page.tsx
│   │   └── settings/
│   │       ├── branches/page.tsx · rooms/page.tsx
│   │       ├── users/page.tsx             # Invite users, assign roles per branch
│   │       ├── notifications/page.tsx     # WhatsApp/email templates
│   │       └── integrations/page.tsx      # Gateway keys status (never shows secrets)
│   │
│   ├── (teacher)/teach/                   # TEACHER — mobile-first
│   │   ├── layout.tsx
│   │   ├── page.tsx                       # Today's sessions
│   │   ├── sessions/[sessionId]/page.tsx  # Start session → show QR, mark attendance, assign kits
│   │   ├── students/[studentId]/page.tsx  # Progress, award badge, review project
│   │   └── trials/page.tsx                # Trial sessions + post-trial feedback form
│   │
│   ├── (portal)/portal/                   # PARENT / STUDENT
│   │   ├── layout.tsx
│   │   ├── page.tsx                       # Children overview
│   │   ├── children/[studentId]/page.tsx  # Schedule, attendance, badges, projects
│   │   ├── projects/[submissionId]/page.tsx
│   │   └── invoices/page.tsx · invoices/[invoiceId]/page.tsx
│   │
│   ├── kiosk/[branchCode]/page.tsx        # Lab-entrance tablet: student scans session QR / teacher PIN
│   │
│   └── api/
│       ├── webhooks/
│       │   ├── midtrans/route.ts          # Signature verify → idempotent payment sync
│       │   ├── xendit/route.ts
│       │   └── whatsapp/route.ts          # Delivery receipts
│       ├── cron/                          # Bearer CRON_SECRET
│       │   ├── generate-invoices/route.ts # Daily: subscriptions due → invoices (idempotent per period)
│       │   ├── mark-overdue/route.ts
│       │   ├── payment-reminders/route.ts # H-3, H-0, H+3, H+7
│       │   ├── trial-reminders/route.ts   # H-24h, H-2h, post-trial follow-up
│       │   ├── generate-sessions/route.ts # Roll recurring schedules 8 weeks ahead
│       │   └── dispatch-notifications/route.ts  # Outbox worker
│       ├── attendance/check-in/route.ts   # QR scan endpoint (signed short-lived token)
│       ├── invoices/[invoiceId]/pdf/route.ts
│       └── reports/[report]/export/route.ts     # CSV / PDF export (finance-guarded)
│
├── components/
│   ├── ui/                                # shadcn primitives (button, dialog, form, table, sheet, calendar…)
│   ├── layout/                            # app-sidebar, branch-switcher, page-header, breadcrumbs, user-nav
│   ├── data-table/                        # data-table.tsx, column-header, pagination, toolbar, faceted-filter
│   ├── forms/                             # money-input, phone-input (+62), date-range-picker, combobox
│   ├── charts/                            # revenue-trend, conversion-funnel, attendance-rate, ar-aging
│   ├── crm/                               # lead-capture-form, trial-slot-picker, pipeline-board, lead-timeline
│   ├── classes/                           # batch-form, schedule-calendar, roster-table, kit-allocation-dialog
│   ├── attendance/                        # session-qr, pin-pad, attendance-sheet, qr-scanner
│   ├── lms/                               # badge-card, skill-radar, milestone-tracker, submission-review
│   ├── billing/                           # invoice-form, invoice-preview, payment-method-picker, status-badge
│   └── finance/                           # coa-tree, journal-entry-form, ledger-table, report-table
│
├── lib/
│   ├── db/
│   │   ├── prisma.ts                      # Singleton PrismaClient (adapter-pg, pooled URL)
│   │   └── with-rls.ts                    # withRLS(user, fn) — RLS-enforced transaction
│   ├── supabase/
│   │   ├── server.ts · client.ts · proxy.ts
│   │   └── admin.ts                       # service-role client (server-only; invites, auth admin)
│   ├── auth/
│   │   ├── session.ts                     # getCurrentUser() → { id, roles[], branchIds[] } (cached per request)
│   │   ├── permissions.ts                 # Permission enum + role→permission matrix
│   │   └── guards.ts                      # requireUser, authorize, assertBranchAccess
│   ├── validations/                       # Zod — shared by RHF client forms and server actions
│   │   ├── common.ts                      # phoneId, money, uuid, dateRange, pagination
│   │   ├── lead.ts · trial.ts · student.ts · class.ts · attendance.ts · kit.ts
│   │   └── invoice.ts · payment.ts · journal.ts · expense.ts · report.ts
│   ├── services/                          # Domain logic — no Next.js imports, transaction-aware, unit-tested
│   │   ├── crm/
│   │   │   ├── lead.service.ts            # create (dedupe), transition (state machine), convert
│   │   │   └── trial-scheduling.service.ts# slot capacity = min(seats, teacher cap, free kits); atomic booking
│   │   ├── operations/
│   │   │   ├── batch.service.ts · session-generator.ts
│   │   │   ├── kit.service.ts             # assign / return / maintenance
│   │   │   └── attendance.service.ts      # QR token sign/verify (HMAC, 90s TTL), PIN verify (argon2 + lockout)
│   │   ├── lms/
│   │   │   ├── progress.service.ts
│   │   │   └── badge.service.ts           # rule evaluation + manual award
│   │   ├── billing/
│   │   │   ├── invoice.service.ts         # create/issue/void, totals in Decimal
│   │   │   ├── invoice-number.ts          # INV/{BRANCH}/{YYYYMM}/{0001} via next_invoice_number()
│   │   │   ├── recurring-billing.service.ts
│   │   │   └── payment.service.ts         # apply payment, status sync, overpayment → customer credit
│   │   ├── payments/
│   │   │   ├── gateway.ts                 # PaymentGateway interface + types
│   │   │   ├── midtrans.adapter.ts · xendit.adapter.ts · mock.adapter.ts
│   │   │   └── index.ts                   # getGateway(branch)
│   │   ├── accounting/
│   │   │   ├── posting-rules.ts           # Invoice/Payment/Expense → balanced journal lines
│   │   │   ├── journal.service.ts         # post, reverse, period checks
│   │   │   ├── ledger.service.ts
│   │   │   └── reports/ profit-loss.ts · balance-sheet.ts · cash-flow.ts · trial-balance.ts
│   │   └── notifications/
│   │       ├── outbox.service.ts          # enqueue(event, dedupeKey, scheduledAt)
│   │       ├── dispatcher.ts              # claim (FOR UPDATE SKIP LOCKED) → send → retry w/ backoff
│   │       ├── channels/ whatsapp.ts · email.ts
│   │       └── render-template.ts
│   ├── actions/                           # 'use server' — thin: guard → Zod parse → service → revalidate
│   │   ├── lead.actions.ts · trial.actions.ts · student.actions.ts · class.actions.ts
│   │   ├── attendance.actions.ts · kit.actions.ts · lms.actions.ts
│   │   └── invoice.actions.ts · payment.actions.ts · journal.actions.ts · expense.actions.ts · report.actions.ts
│   ├── pdf/invoice-pdf.ts
│   ├── generated/prisma/                  # Prisma client output (git-ignored)
│   └── utils/
│       ├── money.ts                       # Decimal helpers, formatIDR()
│       ├── dates.ts                       # Asia/Jakarta handling (date-fns-tz)
│       ├── errors.ts                      # AppError, toActionError()
│       ├── action-result.ts               # ActionResult<T> = { ok: true, data } | { ok: false, error, fieldErrors }
│       ├── rate-limit.ts · audit.ts · crypto.ts
│       └── cn.ts
│
├── types/
│   ├── domain.ts                          # DTOs / view models returned to the UI
│   └── env.d.ts
├── prisma/
│   ├── schema.prisma
│   ├── sql/
│   │   ├── 01_integrity.sql               # Extensions, checks, exclusion constraints, triggers, functions
│   │   └── 02_rls.sql                     # Helper functions + policies
│   ├── migrations/                        # Generated; SQL above added via `migrate dev --create-only`
│   ├── seed.ts
│   └── seed-data/ chart-of-accounts.ts · courses.ts · badges.ts · notification-templates.ts
├── tests/
│   ├── unit/                              # services (posting rules, capacity, state machines) — Vitest
│   ├── integration/                       # Prisma against a test DB, RLS policy tests
│   └── e2e/                               # Playwright: trial booking, attendance, pay invoice
├── proxy.ts                               # Next 16 request proxy (session refresh + route protection)
├── prisma.config.ts
├── next.config.ts                         # security headers (CSP, HSTS), serverActions.allowedOrigins
├── components.json                        # shadcn
├── .env.example
└── package.json
```

### Layering rule

`app/**` (UI) → `lib/actions/**` (auth + validation boundary) → `lib/services/**` (business rules) → Prisma.
Services take a `tx` argument so one action can compose several services atomically
(e.g. *record payment* = update invoice + create payment + post journal + enqueue WhatsApp receipt).

---

## 3. Role → capability matrix

| Capability | SUPER_ADMIN | FINANCE | BRANCH_MANAGER | TEACHER | PARENT / STUDENT |
|---|---|---|---|---|---|
| Branches, users, COA config | ✅ all | — | — | — | — |
| Leads, trials, CRM | ✅ | — | ✅ own branch | view own trial slots | — |
| Students, guardians | ✅ | read | ✅ own branch | own batches' students | own children / self |
| Batches, sessions, rooms, kits | ✅ | — | ✅ own branch | own sessions, assign kits | own schedule |
| Attendance | ✅ | — | ✅ | ✅ own sessions | read own |
| LMS progress, badges | ✅ | — | ✅ | ✅ own students | read own; student submits |
| Invoices, payments | ✅ | ✅ | ✅ own branch | — | read own, pay |
| Expenses | ✅ | ✅ | create drafts (own branch) | — | — |
| Journals, ledger, P&L, Balance Sheet, Cash Flow | ✅ | ✅ (global or branch-scoped) | — | — | — |

Roles are stored in `user_roles(user_id, role, branch_id)`; `branch_id = NULL` means all branches.

---

## 4. Key domain flows

**Lead → Trial → Student**
1. Public form → `Lead(NEW)` (dedupe on branch + phone + child name; consent timestamp saved).
2. Slot picker lists `trial_slots` where `booked_count < capacity`. Booking runs in one transaction:
   `UPDATE trial_slots SET booked_count = booked_count + 1 WHERE id = $1 AND booked_count < capacity` (0 rows → "slot just filled"),
   reserve an `AVAILABLE` kit of the slot's `kit_type` (`FOR UPDATE SKIP LOCKED`), insert `TrialBooking`,
   move lead to `TRIAL_BOOKED`, enqueue WhatsApp/email: confirmation, H-24h, H-2h.
3. Teacher marks attended + feedback + recommended course → lead `ATTENDED`, follow-up message queued.
4. *Convert* wizard creates `Guardian` + `Student` + `Enrollment` + `Subscription` and issues the first invoice → lead `CONVERTED`.

**Attendance**
- QR: the teacher's session screen shows a QR that rotates every ~60s and encodes a signed token `HMAC(sessionId, exp)`. A student or parent scans it with their phone (signed in) → `/api/attendance/check-in`.
- PIN: on the kiosk the teacher enters a PIN (argon2 hash, 5 tries then a 15-min lock), then taps students on the roster.
- `UNIQUE(session_id, student_id)` makes repeated check-ins idempotent. If a student is still absent 15 minutes after start, a WhatsApp message goes to the guardian (optional).

**Billing → Accounting (posting rules)**

| Event | Debit | Credit |
|---|---|---|
| Monthly invoice issued | 1-1400 A/R | 4-1100 Tuition – Monthly (4-1900 discount as debit) |
| Term package invoice issued | 1-1400 A/R | 2-1200 Deferred Tuition |
| Monthly recognition of term package | 2-1200 Deferred Tuition | 4-1200 Tuition – Term |
| Kit sale on invoice | 1-1400 A/R; 5-1300 COGS | 4-1400 Kit Sales; 1-1500 Kit Inventory |
| Gateway payment settled | 1-1300 Gateway Clearing | 1-1400 A/R |
| Gateway payout to bank | 1-1200 Bank; 6-1700 Gateway Fees | 1-1300 Gateway Clearing |
| Cash / transfer payment | 1-1100 Cash / 1-1200 Bank | 1-1400 A/R |
| Expense paid (salary, rent, maintenance…) | 5-xxxx / 6-xxxx expense | 1-1100 / 1-1200 |
| Invoice voided | Reversal entry of the original (posted journals are never edited) | |

Reports are aggregations over `journal_lines` joined to `journal_entries (status = POSTED)`, filtered by
`entry_date` range and `branch_id`. Cash flow uses the indirect method: net income, plus non-cash items
(depreciation), plus changes in accounts tagged `cash_flow_category = OPERATING`, then the `INVESTING` and
`FINANCING` accounts. The result must reconcile to the movement in `CASH_EQUIVALENT` accounts.

---

## 5. Applying the database

```bash
npx prisma migrate dev --name init                      # tables from schema.prisma
npx prisma migrate dev --create-only --name integrity   # paste prisma/sql/01_integrity.sql
npx prisma migrate dev --create-only --name rls         # paste prisma/sql/02_rls.sql
npx prisma migrate dev                                  # apply
npx prisma db seed                                      # COA, courses, badges, templates
```

Env: `DATABASE_URL` (pooled, port 6543, `?pgbouncer=true`) for runtime, and `DIRECT_URL` (port 5432) for migrations.
