# RACER Robotic & Coding Academy

Management system and learning platform: Next.js 16 · Prisma 7 · Supabase (Postgres + Auth + RLS).
Architecture, schema decisions and roadmap: [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md).

## Status

| Module | State |
|---|---|
| Foundation: config, env validation, Prisma + `withRLS`, Supabase auth, RBAC, guards | ✅ |
| **1. Leads & Free Trial**: public form, slot picker, atomic booking, CRM pipeline, WhatsApp/email outbox | ✅ |
| **2. Students & classes**: lead→student wizard, batches with recurring sessions, room/kit allocation, QR + PIN-kiosk attendance, LMS progress, rule-based badges, parent portal | ✅ |
| **3. Billing & payments**: plans, subscriptions from enrolments, recurring invoices, PDF, Midtrans/Xendit/mock gateways with webhooks, paid/pending/overdue sync, fee reminders | ✅ |
| **4. Accounting & reports**: GL posting rules (billing backfilled), manual journals, expenses, fiscal periods, P&L / balance sheet / cash flow / trial balance, finance dashboard | ✅ |

## Setup

Requires Node 20.19+ and a Supabase project (Postgres 15+).

```bash
npm install
cp .env.example .env            # fill in Supabase URLs/keys, APP_SECRET, CRON_SECRET
npx prisma migrate dev --name init
npx prisma migrate dev --create-only --name integrity   # paste prisma/sql/01_integrity.sql
npx prisma migrate dev --create-only --name rls         # paste prisma/sql/02_rls.sql
npx prisma migrate dev --create-only --name module2     # paste prisma/sql/03_module2.sql
npx prisma migrate dev --create-only --name billing     # paste prisma/sql/04_billing.sql
npx prisma migrate dev --create-only --name accounting  # paste prisma/sql/05_accounting.sql
npx prisma migrate dev
npm run db:seed                 # COA, fiscal periods, templates, courses, kit types, demo branch
npm run dev
```

Create the first admin: sign up a user in Supabase Auth (the trigger creates the `profiles` row), then run:

```sql
insert into user_roles (user_id, role) values ('<auth user id>', 'SUPER_ADMIN');
```

After the first super admin exists, everything else is set up under **Settings** (`/settings`):

| Tab | Who | What |
|---|---|---|
| Branches | Super admin | Create and edit branches. The code can't be changed later because it appears in document numbers and the kiosk URL. A branch with open batches can't be deactivated. |
| Rooms | Super admin, or branch managers for their own branches | Name, capacity and active flag. Capacity can't drop below a batch that uses the room, and a room with upcoming sessions can't be deactivated. |
| Users & roles | Super admin | Invite staff by email with roles per branch, grant or remove roles, and deactivate users (also blocked from signing in). At least one super admin must remain, and you can't remove your own super admin role. |
| Teachers | Super admin | Teacher profile (employee code, students per slot, specialties, hourly rate), the branches they teach at (this grants the TEACHER role), and resetting a locked kiosk PIN. |
| Availability | Super admin, or branch managers | Weekly times a teacher is available at a branch, used by the trial-slot generator. |
| Message templates | Super admin | Edit WhatsApp and email texts, using only the variables that message provides, with a live preview. You can reset to the built-in text. |

Invited staff get the same "set your password" email as parents. Update the Supabase **Invite user** email template as described under "Parent portal invites".

### Parent portal invites

Set `SUPABASE_SERVICE_ROLE_KEY`, then change the Supabase **Invite user** email template to link to:

```
{{ .SiteURL }}/auth/confirm?token_hash={{ .TokenHash }}&type=invite&next=/account/password
```

Staff click **Invite to parent portal** on a student's guardian. The parent sets a password and lands on
`/portal`, where they see attendance, progress and badges, and can check in by scanning the class QR.

## Attendance

- **QR:** the teacher starts the session on `/teach` and the screen shows a QR code that rotates every
  minute (tokens expire after 3 minutes). Parents scan it, sign in, and tap their child. Check-ins more than
  10 minutes after the start are recorded as *late*.
- **Kiosk:** open `/kiosk/<BRANCH_CODE>` (e.g. `/kiosk/BDG`) on the lab tablet. The teacher unlocks it
  with their employee code and the 6-digit PIN set on `/teach/pin`. Five wrong tries lock the PIN for
  15 minutes, and the kiosk locks itself after 3 idle minutes.
- **Completing a session** marks unmarked students absent, sends a WhatsApp to their guardians, marks the
  linked lesson completed for everyone present, and awards any rule-based badges they now qualify for.

Recurring sessions are generated when a batch is created and then rolled 8 weeks ahead every night
by `/api/cron/generate-sessions`.

## Teacher schedule & availability

- **`/teach/schedule`** shows a teacher's week across every branch they teach at: classes, trial slots and
  their availability bands, each in the branch's local time (a week grid on desktop, a day list on phones).
  Branch changes with less than 60 minutes between commitments are flagged at the top.
- **`/teach/availability`** lets teachers edit their own weekly trial availability per branch. Managers
  keep the same editor under Settings → Availability. Either way a window may not overlap the same
  teacher's availability at another branch (touching windows are fine). Saving does not change existing
  trial slots; the manager generates new slots afterwards.

## Billing & payments

- **Plans** (`/billing/plans`) are monthly, term (N months), session-package or one-time prices, optionally
  per course and/or branch, with a registration fee that is charged on the first invoice only.
- **Subscriptions** are created per enrolment, either from the student page (**Set up billing**) or in the
  enrolment wizard. Each one has a payer guardian, an optional discount % or custom price, and payment terms.
- **Recurring invoices:** `/api/cron/billing` runs daily at 06:00 WIB. It marks unpaid invoices past their
  due date as overdue, then issues each subscription's invoice 7 days before its period starts. A
  subscription row is locked while it is billed, and a period can never be invoiced twice. Withdrawing a
  student ends their subscription.
- **Invoice lifecycle:** draft → *pending* → *partially paid* / *paid* / *overdue*, or *void* (only while
  unpaid). The number (`INV/BDG/202611/0001`) is assigned when the invoice is issued.
- **Notifications:** issuing an invoice sends a WhatsApp and email with the pay link, and queues reminders
  for 3 days before the due date, the due date, and 3 and 7 days after. Paying or voiding cancels any
  reminders that haven't gone out. Each successful payment sends a confirmation.
- **Paying:** parents open `/pay/<token>` (from the message, the PDF or the portal), choose QRIS, virtual
  account, e-wallet or card, and are sent to the provider's hosted checkout. Front-desk staff record cash
  or bank-transfer payments on the invoice page. The PDF is at `/api/invoices/<id>/pdf` for signed-in
  users or `/api/pay/<token>/pdf` for the public link, and becomes a receipt (*KUITANSI*) once the invoice
  is paid.
- **Webhooks:** set the provider's notification URL to `<APP_URL>/api/webhooks/midtrans` or
  `<APP_URL>/api/webhooks/xendit`. Midtrans notifications are checked with their SHA-512 signature and
  Xendit's with the `x-callback-token` header. The amount must match the payment exactly, and every
  notification is stored and processed only once. `/api/cron/sync-payments` asks the provider about
  checkouts still pending after 5 minutes, in case a webhook was missed.
- **Local development:** `PAYMENT_PROVIDER=mock` sends checkouts to `/pay/mock/<orderId>`, where you
  choose success, failure or expiry. The result goes through the same processing as a real webhook. The
  mock provider is rejected in production.

## Online class registration (`/daftar`)

- **Form:** parents enter their name, phone (WhatsApp), optional email, the child's name and age, then pick
  one of the classes currently taking students and a price plan. A class is listed when its batch is
  planned, open or ongoing, isn't a school-contract class, has a free seat, and its course has an active plan.
  Only classes that fit the child's age are shown, and the server checks this again.
- **On submit**, in one transaction: the guardian (re-used when the same name and number already exist in
  the branch), the student (*inactive* until paid), the enrolment (holds the seat), the subscription and the
  first invoice (including the registration fee). The parent lands on `/daftar/<token>`, which shows the
  bill and the payment options. Issuing the invoice sends the usual invoice WhatsApp with the pay link.
- **Paying online** uses the same gateway checkout as `/pay/<token>` and returns to the registration page.
  While `PAYMENT_PROVIDER=mock` on a deployed server, the online option is hidden, because anyone could
  mark the bill paid through the mock checkout.
- **Manual transfer:** the parent transfers to the account set under **Billing → Registrations** (super
  admin), then uploads the proof (JPG/PNG/WEBP/PDF, max 5 MB, type checked from the file's bytes). Files go
  to `$RACER_DATA_DIR/proofs` (default `/var/www/racer-data/proofs`), outside the app folder.
- **Verifying** (`/billing/registrations`, billing:write): open the registration, view the proof, then
  **Approve** (records a bank-transfer payment for the outstanding balance) or **Reject** with a reason the
  parent sees. Once the invoice is paid, by either route, the registration becomes *paid* and the student
  *active*. **Cancel** voids the unpaid invoice and withdraws the enrolment to free the seat.
- **Smoke test:** `npx tsx --conditions=react-server deploy/registration-smoke.ts` on the server runs the
  whole flow against the database and rolls everything back.

## Accounting (`/finance`, SUPER_ADMIN and FINANCE only)

- **The ledger is built from documents.** Invoices, payments, refunds, voids and expenses are posted
  automatically, right after each change and again by `/api/cron/ledger` every 15 minutes. Each document
  can only be posted once (enforced by database indexes), so the **first run after deploying backfills all
  existing billing**. **Post now** on the finance overview does the same on demand.
- **Posting rules** (`lib/services/accounting/posting-rules.ts`):

  | Event | Debit | Credit |
  |---|---|---|
  | Invoice (monthly / one-off) | A/R, discounts (contra-revenue) | revenue by line type, tax payable |
  | Invoice (term package) | A/R | deferred tuition, recognised day by day through each month-end |
  | Kit sale with known cost | COGS | kit inventory |
  | Payment (gateway / cash / transfer) | gateway clearing / petty cash / bank | A/R (+ customer credit if overpaid) |
  | Gateway fee | gateway fees | gateway clearing |
  | Refund | the reverse of the receipt | |
  | Void after posting | reversal of the invoice and any revenue already recognised | |
  | Expense approved → paid | expense (+ input tax) → A/P | A/P → cash / bank |
  | Gateway settlement (manual form) | bank (net) + fees | gateway clearing (gross) |

- **Corrections:** posted entries are never edited. Manual entries can be reversed from the journal page.
  Entries created from billing or expenses are corrected through the document itself (void the invoice,
  refund the payment, void the expense), and the ledger then reverses them.
- **Periods:** *Open*, then *Closed* (only finance adjustments allowed; automatic postings for that month
  move to the current month and note the original date), then *Locked* (nothing can be posted; only a super
  admin can unlock).
- **Reports** (for any date range and branch): profit & loss, balance sheet (unclosed earnings shown as
  their own equity line), cash flow (indirect method, checked against the cash accounts) and trial
  balance. Account names in reports link to the general ledger. The overview shows key figures,
  12-month revenue vs expenses, receivables aging and revenue mix. All journal lines can be exported as
  CSV from `/api/finance/journal-lines?from=&to=`.

## Scripts

| Command | Purpose |
|---|---|
| `npm run dev` | Dev server |
| `npm run typecheck` | `tsc --noEmit` |
| `npm test` | Unit tests (pure logic: state machines, dates/timezones, posting rules, report maths, validation) |
| `npm run test:db:up` | Start the disposable test Postgres (Docker, port 54329, RAM-backed) |
| `npm run test:integration` | Integration tests against that database (RLS, ledger end-to-end, concurrency) |
| `npm run db:studio` | Prisma Studio |

## Integration tests

```bash
npm run test:db:up
npm run test:integration
```

Global setup builds a fresh schema exactly as production does: `prisma db push`, then
`tests/integration/sql/00_supabase_shim.sql`, then `prisma/sql/01–05`. The shim adds the minimal parts of
Supabase the SQL needs: an `auth` schema with `auth.users` and `auth.uid()`, and the `anon`, `authenticated`
and `service_role` roles with Supabase's default grants. Tests hit the real triggers, constraints and
policies.

- **`rls.test.ts`** sets up two branches with a super admin, finance, a branch manager, a teacher, a parent
  and the anon key, and checks what each can see and change through `withRLS()`. This covers cross-branch
  isolation, finance-only ledger access, teachers seeing only their own students and sessions, parents
  seeing only their own child and issued invoices, hidden PIN and pay-rate columns, blocked role
  self-granting, and posted journal lines that can't be edited.
- **`ledger.test.ts`** runs a subscription invoice through a gateway payment, a duplicate and a forged
  webhook, a refund and a void. After each step it checks every account balance plus the trial balance,
  balance sheet and cash-flow reconciliation. It also covers overpayment going to customer credit,
  term-package revenue recognised month by month, the database rejecting an unbalanced entry, and the
  locked-period rules.
- **`concurrency.test.ts`** races real parallel transactions: 10 parents for 2 trial seats, kits running
  out, a parent submitting twice, 8 students for a 3-seat batch, 20 invoices numbered at once with no gaps
  (and no gap after a rollback), the billing cron overlapping itself, and the same webhook arriving 5
  times at once.

The suite only runs against a local database whose name contains `test`, because it drops and recreates
the schema. Set `TEST_DATABASE_URL` to use another one. CI (`.github/workflows/ci.yml`) runs type-check,
lint, unit tests and integration tests against a Postgres service container.

## End-to-end tests (Playwright)

```bash
npx supabase start          # local Postgres + Auth (supabase/config.toml)
npx playwright install chromium
npm run test:e2e            # or npm run test:e2e:ui
```

The tests run the real app (`next dev` on port 3100, started automatically) against the **Supabase local
stack**, so sign-in, sessions and the request proxy behave as they do in production. Global setup reads
the stack's credentials from `supabase status`, removes the previous run's test users, rebuilds the
public schema (`prisma db push` + `prisma/sql/01–05`) and seeds:

- one branch with trial slots
- a branch manager, a teacher and a parent, each with a run-specific password
- an enrolled child

Specs create anything else they need, and also check the database for effects the UI doesn't show, such
as queued WhatsApp messages and attendance method.

| Spec | Flow |
|---|---|
| `lead-trial.spec.ts` | Website form → slot picker → confirmation page; lead `TRIAL_BOOKED`, confirmation and reminder messages queued; form errors shown in Indonesian; axe accessibility check of the public pages (desktop + mobile) |
| `staff-pipeline.spec.ts` | Signed-out visitors redirected to login; wrong password rejected; manager drops a lead with a reason from the board; moves that need a real event (booking a trial) explained instead of applied; manager gets a 404 on `/finance` |
| `qr-checkin.spec.ts` | Teacher starts a session and shows the QR; parent on a phone opens the QR link, signs in, checks the child in (stored as `QR_CODE`); teacher sees it in the roster and completes the session; a forged QR is refused |
| `pay-invoice.spec.ts` | Pay link → QRIS → mock checkout → paid → receipt PDF; failed virtual-account payment leaves the invoice open; unknown link is a 404 (desktop + mobile) |

Safety: the suite refuses any database that isn't on localhost, since it resets the schema. If you reuse
a running dev server between local runs, restart it when login or lead-form rate limits start to bite;
they're kept in memory when Upstash isn't configured. CI runs this as the `e2e` job and uploads the
Playwright report and traces when it fails.

## Notifications

`NOTIFICATION_DRIVER=log` (default) prints WhatsApp/email messages to the server console.
For `live`, set the WhatsApp Cloud API and Resend keys. Every business-initiated WhatsApp message needs
an approved template, using the names in `lib/services/notifications/templates.ts`. Vercel Cron
calls `/api/cron/dispatch-notifications` every 5 minutes (`vercel.json`).

### WhatsApp via WA Engine (two-way)

Set `WHATSAPP_PROVIDER=waengine` and `WA_ENGINE_MCP_URL` / `WA_ENGINE_TOKEN` (the WA Engine MCP
endpoint and AppToken). The app talks to it as an MCP client (`lib/services/whatsapp/`), calling the
`send_whatsapp_message` and `list_whatsapp_messages` tools. Messages go out as free text, so no Meta
template approval is needed.

- **Outbound:** every outbox notification is sent through WA Engine and also logged in `whatsapp_messages`.
- **Inbound:** `/api/cron/sync-whatsapp` (every 2 minutes) pulls the latest 100 incoming messages and
  matches the number to a guardian, then a student login, then a lead. That sets the branch.
- **Delivery status:** WA Engine answers a send with `queued` and decides `sent` / `failed` seconds
  later. The same cron copies the final status (and the error) onto the Inbox message. A failed
  notification goes back to the outbox with backoff, or is marked `FAILED` when the error cannot be
  fixed by retrying (e.g. `No LID for user` = number not reachable on WhatsApp).
- **Inbox** (`/inbox`, branch managers and super admins): one thread per number, unread counts, reply
  box, and links to the parent, student or lead. Numbers that match no one are shown to every branch
  manager. The parent page has a **WhatsApp chat** button.
- WA Engine has no "since" cursor. If more than 100 messages arrive between two syncs, the older ones
  are missed, so keep the cron frequent.
- **Messages sent outside the app:** the outbound sync also imports outgoing messages that WA Engine
  sent without the app (e.g. straight from the WA Engine connector) as staff replies, shown as
  "Staff (di luar app)". Skipped: ids already stored (`wae-<id>`), sends to our own number, the same
  text to the same chat logged within 48 h, and anything newer than 3 minutes (the app records its own
  sends first). Messages typed on the phone itself are not in WA Engine, so they cannot be imported.
- **Hidden numbers:** WhatsApp often gives a LID (a 14–15 digit id) instead of the sender's number.
  Those chats are stored as `lid:<digits>` until `wa_contact_links` ties them to a phone; then all
  messages live in the phone's chat. The sync links automatically when WA Engine reports the real
  number for a message we stored under a hidden id (only its latest 100 incoming messages are
  readable), when WhatsApp shows the number as the name, or when the name is the full name of exactly
  one parent/lead we messaged in the 7 days before. Otherwise staff link it from the chat
  (**Gabungkan**; **Pisahkan** undoes it, and a split chat is never linked automatically again).

### WhatsApp AI agent (Sales / Admin / CS / CRM + Supervisor)

`lib/services/whatsapp/agent/`, run by `/api/cron/whatsapp-agent` every 2 minutes. Needs
`ANTHROPIC_API_KEY`; switched on in **WA Agent → WhatsApp AI** (`/inbox/agent`, off by default). The WA Agent menu
(`/inbox`) holds Chats, WhatsApp AI and Message templates (`/inbox/templates`).

1. **Supervisor (triage)** routes the newest message(s) of a chat to one specialist.
2. **Specialist** (Claude with tools, `claude-opus-5-5`) gets the knowledge-base entries that match
   the contact's latest message, reads the contact's own data (profile, classes, attendance, open
   invoices), searches the knowledge base (`search_knowledge`), racerrobotic.id and how staff answered
   similar questions before, can create/update the lead, add CRM notes and reserve a trial slot, and
   drafts the reply. Tools are bound to the chat on the server: the model cannot pick whose data it reads.
3. **Supervisor (review)** returns `auto` / `approval` / `escalate` / `no_reply` with a risk level.
4. `decideOutcome()` (`policy.ts`, unit-tested) has the last word: a reply goes out without a human
   only when **Autopilot** is on, the verdict is `auto` with risk `low`, it books nothing, nobody
   escalated, and every link points at racerrobotic.id. Everything else waits in the Inbox as an
   editable draft (**Approve & send** / **Dismiss**); a trial booking is made only when the reply is
   sent, and a full slot stops the send. A staff reply closes any open draft for that chat.

Every run (draft, verdict, reason, tool calls, tokens) is stored in `wa_agent_runs` and listed on the
settings page. Payment links are never sent by the agent.

### AI knowledge base

**WA Agent → Knowledge base** (`/inbox/knowledge`, super admin; code in `lib/services/knowledge/`,
table `kb_entries`, migration 17). One place for everything the agent may tell leads and families,
from four sources:

| Source | How it gets in | Used by the agent |
|---|---|---|
| **Manual** | Staff add and edit entries (question/topic + answer, optional branch). | When active |
| **Racer Academy data** | **Sync now** or nightly: branches (address, contact), programs (ages, modules, kit, trial), active price plans, how to book the free trial. | Yes, kept in step with the data; entries whose source row is gone are archived |
| **racerrobotic.id** | **Sync now** or nightly: crawls the site's pages (same site, max 30) and stores one entry per section. | Yes |
| **WhatsApp chats** | **Find questions in chats** (or nightly if switched on): Claude reads the chats since the last run (numbers masked, notifications left out) and lists the questions families ask with the answer *staff* gave, generalised and without personal data. Unanswered questions come in with no answer. | Only after staff review and activate them |

- Entries are `ACTIVE`, `DRAFT` (needs review) or `ARCHIVED`. Editing, activating or archiving a
  synced entry marks it *edited by staff* and syncs leave it alone; **↺** gives it back to the sync.
  Synced entries are archived rather than deleted (a sync would bring them back).
- Search is Postgres full-text search with Indonesian stemming (`to_tsvector('indonesian', …)`, GIN
  index), every word as an OR-ed prefix, ranked; a substring match is the fallback. Entries of
  another branch are never returned. Each hit used by the agent counts towards **Used in N replies**.
- Before the specialist starts, the best matches for the contact's latest message are put in its
  prompt and in the run log, and the Supervisor review checks the draft against them. Auto-reply
  rules are unchanged: replies only go out on their own with Autopilot on and a low-risk `auto` verdict.
- **Try a question** shows which entries a question finds and the reply the agent could write. It
  sends nothing.
- Nightly job `/api/cron/knowledge-sync` (19:30 UTC = 02:30 WIB, `deploy/crontab`): data + website
  when **Nightly sync** is on (default), WhatsApp mining when its switch is on (default off: uses tokens).
- The old `wa_knowledge` FAQ rows were copied in as manual entries; that table is no longer used.
