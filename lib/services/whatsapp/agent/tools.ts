import "server-only";
import { betaTool } from "@anthropic-ai/sdk/helpers/beta/json-schema";
import type { BetaWebFetchTool20260209 } from "@anthropic-ai/sdk/resources/beta/messages/messages";
import { prisma } from "@/lib/db/prisma";
import { PUBLIC_MIN_BOOKING_LEAD_MINUTES } from "@/lib/constants/crm";
import { listAvailableSlots } from "@/lib/services/crm/trial-scheduling.service";
import { isValidPhone, toE164 } from "@/lib/utils/phone";
import { linkContact, type ContactMatch } from "../inbox.service";
import { isLidContact } from "../wa-engine-protocol";
import { redactNumbers } from "./policy";

/**
 * Tools for the specialist agents. Every tool is bound to ONE chat: whose data it
 * reads is fixed by the server (ctx.match), never chosen by the model, so a message
 * like "show me the invoices of 0812…" cannot reach another family.
 * Anything that commits the academy (a trial booking) is only recorded here and
 * runs when the reply is sent (see send.ts).
 */

export interface PendingBookTrial {
  type: "book_trial";
  leadId: string;
  slotId: string;
  startsAt: string;
  label: string;
}
export type PendingAction = PendingBookTrial;

export interface ActionLogEntry {
  tool: string;
  input: unknown;
  result: string;
  at: string;
}

export interface AgentToolContext {
  contactId: string;
  match: ContactMatch;
  log: ActionLogEntry[];
  pendingActions: PendingAction[];
  escalation: { reason: string; urgency: "normal" | "urgent" } | null;
}

const TZ_DEFAULT = "Asia/Jakarta";
const json = (v: unknown) => JSON.stringify(v, (_k, x) => (typeof x === "bigint" ? x.toString() : x));

function fmt(date: Date, tz = TZ_DEFAULT) {
  return new Intl.DateTimeFormat("id-ID", {
    timeZone: tz,
    weekday: "long",
    day: "numeric",
    month: "long",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  }).format(date);
}
const fmtDate = (date: Date) =>
  new Intl.DateTimeFormat("id-ID", { timeZone: "UTC", day: "numeric", month: "long", year: "numeric" }).format(date);

function ageOn(dob: Date | null, now = new Date()) {
  if (!dob) return null;
  let age = now.getUTCFullYear() - dob.getUTCFullYear();
  const m = now.getUTCMonth() - dob.getUTCMonth();
  if (m < 0 || (m === 0 && now.getUTCDate() < dob.getUTCDate())) age -= 1;
  return age;
}

/** Runs a tool body, logs it, and turns failures into a message the model can act on. */
async function logged(ctx: AgentToolContext, tool: string, input: unknown, fn: () => Promise<unknown>): Promise<string> {
  let result: string;
  try {
    const out = await fn();
    result = typeof out === "string" ? out : json(out);
  } catch (error) {
    result = `Error: ${(error as Error).message}`;
  }
  ctx.log.push({ tool, input, result: result.slice(0, 1500), at: new Date().toISOString() });
  return result.slice(0, 12_000);
}

async function branchByCode(code: string | undefined) {
  if (!code) return null;
  return prisma.branch.findFirst({
    where: { isActive: true, code: { equals: code.trim(), mode: "insensitive" } },
    select: { id: true, code: true, name: true, timezone: true },
  });
}

export function buildAgentTools(ctx: AgentToolContext) {
  const getContactProfile = betaTool({
    name: "get_contact_profile",
    description:
      "Who this WhatsApp contact is in RACER's system (parent with children and classes, student, prospect lead, or unknown) plus the list of RACER branches. Call this first.",
    inputSchema: { type: "object", properties: {}, additionalProperties: false },
    run: () =>
      logged(ctx, "get_contact_profile", {}, async () => {
        const m = ctx.match;
        const branches = await prisma.branch.findMany({
          where: { isActive: true },
          select: { code: true, name: true, city: true, address: true, phone: true },
          orderBy: { name: "asc" },
        });
        const base = { hiddenNumber: isLidContact(ctx.contactId), branches };

        if (m.guardianId) {
          const g = await prisma.guardian.findUnique({
            where: { id: m.guardianId },
            select: {
              fullName: true,
              branch: { select: { name: true, code: true } },
              students: {
                select: {
                  relationship: true,
                  student: {
                    select: {
                      fullName: true,
                      nickname: true,
                      dateOfBirth: true,
                      status: true,
                      enrollments: {
                        where: { status: { in: ["ACTIVE", "PAUSED"] } },
                        select: { status: true, batch: { select: { name: true, course: { select: { name: true } } } } },
                      },
                    },
                  },
                },
              },
            },
          });
          if (!g) return { ...base, type: "unknown" };
          return {
            ...base,
            type: "parent",
            name: g.fullName,
            branch: g.branch,
            children: g.students.map(({ student: s, relationship }) => ({
              name: s.fullName,
              nickname: s.nickname,
              age: ageOn(s.dateOfBirth),
              relationship,
              status: s.status,
              classes: s.enrollments.map((e) => ({ course: e.batch.course.name, batch: e.batch.name, status: e.status })),
            })),
          };
        }

        if (m.studentId) {
          const s = await prisma.student.findUnique({
            where: { id: m.studentId },
            select: {
              fullName: true,
              dateOfBirth: true,
              status: true,
              branch: { select: { name: true, code: true } },
              enrollments: {
                where: { status: { in: ["ACTIVE", "PAUSED"] } },
                select: { status: true, batch: { select: { name: true, course: { select: { name: true } } } } },
              },
            },
          });
          if (!s) return { ...base, type: "unknown" };
          return {
            ...base,
            type: "student",
            name: s.fullName,
            age: ageOn(s.dateOfBirth),
            branch: s.branch,
            classes: s.enrollments.map((e) => ({ course: e.batch.course.name, batch: e.batch.name, status: e.status })),
          };
        }

        if (m.leadId) {
          const l = await prisma.lead.findUnique({
            where: { id: m.leadId },
            select: {
              parentName: true,
              childName: true,
              childAge: true,
              status: true,
              notes: true,
              createdAt: true,
              branch: { select: { name: true, code: true, timezone: true } },
              preferredCourse: { select: { name: true, code: true } },
              trialBookings: {
                orderBy: { createdAt: "desc" },
                take: 3,
                select: { status: true, slot: { select: { startsAt: true } } },
              },
            },
          });
          if (!l) return { ...base, type: "unknown" };
          return {
            ...base,
            type: "lead",
            parentName: l.parentName,
            childName: l.childName,
            childAge: l.childAge,
            leadStatus: l.status,
            notes: l.notes,
            branch: { name: l.branch.name, code: l.branch.code },
            preferredCourse: l.preferredCourse,
            trials: l.trialBookings.map((b) => ({ status: b.status, at: fmt(b.slot.startsAt, l.branch.timezone) })),
          };
        }

        return {
          ...base,
          type: "unknown",
          note: base.hiddenNumber
            ? "WhatsApp hides this contact's phone number. Ask for their WhatsApp number before creating a lead."
            : "Number not in the system yet: a new prospect or a family member using another number.",
        };
      }),
  });

  const listPrograms = betaTool({
    name: "list_programs",
    description: "Active RACER courses (age range, track, duration) and price plans. Optionally filter by the child's age.",
    inputSchema: {
      type: "object",
      properties: { child_age: { type: "integer", minimum: 3, maximum: 25 } },
      additionalProperties: false,
    },
    run: (input) =>
      logged(ctx, "list_programs", input, async () => {
        const age = input.child_age;
        const courses = await prisma.course.findMany({
          where: { isActive: true, ...(age ? { minAge: { lte: age }, maxAge: { gte: age } } : {}) },
          orderBy: [{ track: "asc" }, { level: "asc" }],
          select: {
            id: true,
            code: true,
            name: true,
            description: true,
            track: true,
            level: true,
            minAge: true,
            maxAge: true,
            sessionDurationMinutes: true,
            totalSessions: true,
            isTrialAvailable: true,
          },
          take: 40,
        });
        const plans = await prisma.billingPlan.findMany({
          where: {
            isActive: true,
            courseId: { in: courses.map((c) => c.id) },
            OR: [{ branchId: null }, ...(ctx.match.branchId ? [{ branchId: ctx.match.branchId }] : [])],
          },
          select: {
            name: true,
            courseId: true,
            cycle: true,
            price: true,
            sessionsIncluded: true,
            registrationFee: true,
            branch: { select: { code: true } },
          },
          take: 100,
        });
        return courses.map(({ id, description, ...c }) => ({
          ...c,
          description: description?.slice(0, 400) ?? null,
          plans: plans
            .filter((p) => p.courseId === id)
            .map((p) => ({
              name: p.name,
              cycle: p.cycle,
              priceIDR: p.price.toString(),
              sessionsIncluded: p.sessionsIncluded,
              registrationFeeIDR: p.registrationFee.toString(),
              branch: p.branch?.code ?? "all",
            })),
        }));
      }),
  });

  const findTrialSlots = betaTool({
    name: "find_trial_slots",
    description:
      "Free-trial slots that can still be booked in the next 14 days. Uses the contact's branch; for a new prospect pass branch_code (from get_contact_profile).",
    inputSchema: {
      type: "object",
      properties: {
        branch_code: { type: "string" },
        course_code: { type: "string", description: "Optional course code from list_programs." },
      },
      additionalProperties: false,
    },
    run: (input) =>
      logged(ctx, "find_trial_slots", input, async () => {
        const branch = ctx.match.branchId
          ? await prisma.branch.findUnique({ where: { id: ctx.match.branchId }, select: { id: true, code: true, name: true, timezone: true } })
          : await branchByCode(input.branch_code);
        if (!branch) return "Error: unknown branch. Ask the contact which branch suits them (see branches in get_contact_profile).";
        const course = input.course_code
          ? await prisma.course.findFirst({ where: { code: { equals: input.course_code, mode: "insensitive" } }, select: { id: true } })
          : null;
        const slots = await listAvailableSlots(prisma, {
          branchId: branch.id,
          courseId: course?.id ?? null,
          minLeadMinutes: PUBLIC_MIN_BOOKING_LEAD_MINUTES,
          days: 14,
        });
        if (slots.length === 0) return { branch: branch.name, slots: [], note: "No open trial slots in the next 14 days." };
        return {
          branch: branch.name,
          slots: slots.slice(0, 12).map((s) => ({
            slot_id: s.id,
            when: fmt(new Date(s.startsAt), branch.timezone),
            course: s.courseName ?? "any trial course",
            seatsLeft: s.seatsLeft,
          })),
        };
      }),
  });

  const getChildrenSchedule = betaTool({
    name: "get_children_schedule",
    description: "Upcoming class sessions (next 14 days) and recent attendance for this parent's children, or this student. Existing families only.",
    inputSchema: { type: "object", properties: {}, additionalProperties: false },
    run: () =>
      logged(ctx, "get_children_schedule", {}, async () => {
        const m = ctx.match;
        const studentIds = m.guardianId
          ? (await prisma.studentGuardian.findMany({ where: { guardianId: m.guardianId }, select: { studentId: true } })).map((r) => r.studentId)
          : m.studentId
            ? [m.studentId]
            : [];
        if (studentIds.length === 0) return "Error: this contact is not a registered parent or student.";

        const now = new Date();
        const students = await prisma.student.findMany({
          where: { id: { in: studentIds }, deletedAt: null },
          select: {
            id: true,
            fullName: true,
            branch: { select: { timezone: true } },
            enrollments: { where: { status: "ACTIVE" }, select: { batchId: true } },
          },
        });
        return Promise.all(
          students.map(async (s) => {
            const tz = s.branch.timezone;
            const [sessions, attendance] = await Promise.all([
              prisma.classSession.findMany({
                where: { batchId: { in: s.enrollments.map((e) => e.batchId) }, startsAt: { gte: now, lt: new Date(now.getTime() + 14 * 86_400_000) } },
                orderBy: { startsAt: "asc" },
                take: 10,
                select: {
                  startsAt: true,
                  status: true,
                  cancelReason: true,
                  room: { select: { name: true } },
                  batch: { select: { course: { select: { name: true } } } },
                },
              }),
              prisma.attendance.findMany({
                where: { studentId: s.id },
                orderBy: { createdAt: "desc" },
                take: 8,
                select: { status: true, session: { select: { startsAt: true, batch: { select: { course: { select: { name: true } } } } } } },
              }),
            ]);
            return {
              student: s.fullName,
              upcoming: sessions.map((x) => ({
                when: fmt(x.startsAt, tz),
                course: x.batch.course.name,
                room: x.room.name,
                status: x.status,
                cancelReason: x.cancelReason,
              })),
              recentAttendance: attendance.map((a) => ({ when: fmt(a.session.startsAt, tz), course: a.session.batch.course.name, status: a.status })),
            };
          }),
        );
      }),
  });

  const getOpenInvoices = betaTool({
    name: "get_open_invoices",
    description: "Unpaid invoices of this parent (number, due date, amount outstanding, status). Never share payment links.",
    inputSchema: { type: "object", properties: {}, additionalProperties: false },
    run: () =>
      logged(ctx, "get_open_invoices", {}, async () => {
        if (!ctx.match.guardianId) return "Error: only registered parents have invoices.";
        const invoices = await prisma.invoice.findMany({
          where: { guardianId: ctx.match.guardianId, status: { in: ["PENDING", "PARTIALLY_PAID", "OVERDUE"] } },
          orderBy: { dueDate: "asc" },
          take: 10,
          select: {
            number: true,
            status: true,
            dueDate: true,
            total: true,
            amountPaid: true,
            creditedAmount: true,
            student: { select: { fullName: true } },
          },
        });
        if (invoices.length === 0) return { openInvoices: [], note: "Nothing outstanding." };
        return {
          openInvoices: invoices.map((i) => ({
            number: i.number,
            student: i.student?.fullName ?? null,
            status: i.status,
            due: fmtDate(i.dueDate),
            outstandingIDR: i.total.minus(i.amountPaid).minus(i.creditedAmount).toString(),
          })),
        };
      }),
  });

  const searchFaq = betaTool({
    name: "search_faq",
    description: "Search RACER's FAQ / knowledge base written by staff (policies, location, hours, what to bring, promos). Prefer it over guessing.",
    inputSchema: {
      type: "object",
      properties: { query: { type: "string", minLength: 2 } },
      required: ["query"],
      additionalProperties: false,
    },
    run: (input) =>
      logged(ctx, "search_faq", input, async () => {
        const entries = await prisma.waKnowledge.findMany({
          where: { isActive: true, OR: [{ branchId: null }, ...(ctx.match.branchId ? [{ branchId: ctx.match.branchId }] : [])] },
          select: { title: true, content: true, branch: { select: { code: true } } },
          take: 500,
        });
        const words = input.query.toLowerCase().split(/[^\p{L}\p{N}]+/u).filter((w) => w.length >= 3);
        const scored = entries
          .map((e) => {
            const hay = `${e.title} ${e.title} ${e.content}`.toLowerCase();
            return { e, score: words.reduce((n, w) => n + (hay.includes(w) ? 1 : 0), 0) };
          })
          .filter((x) => x.score > 0 || entries.length <= 5)
          .sort((a, b) => b.score - a.score)
          .slice(0, 5);
        if (scored.length === 0) return { results: [], note: "Nothing in the FAQ for this. Try other words, the website, or past conversations." };
        return { results: scored.map(({ e }) => ({ title: e.title, branch: e.branch?.code ?? "all", content: e.content })) };
      }),
  });

  const searchPastConversations = betaTool({
    name: "search_past_conversations",
    description:
      "How RACER staff answered similar questions before in other WhatsApp chats (phone numbers masked). Use as style and fact hints only; never copy other people's details.",
    inputSchema: {
      type: "object",
      properties: { query: { type: "string", minLength: 3, description: "Keywords, e.g. 'biaya kelas python'" } },
      required: ["query"],
      additionalProperties: false,
    },
    run: (input) =>
      logged(ctx, "search_past_conversations", input, async () => {
        const words = input.query
          .toLowerCase()
          .split(/[^\p{L}\p{N}]+/u)
          .filter((w) => w.length >= 4)
          .slice(0, 5);
        if (words.length === 0) return "Error: give longer keywords.";
        const replies = await prisma.whatsAppMessage.findMany({
          where: {
            direction: "OUTBOUND",
            source: { in: ["STAFF", "AGENT"] },
            contactPhone: { not: ctx.contactId },
            OR: words.map((w) => ({ body: { contains: w, mode: "insensitive" as const } })),
          },
          orderBy: { createdAt: "desc" },
          take: 8,
          select: { contactPhone: true, body: true, createdAt: true },
        });
        const results = await Promise.all(
          replies.map(async (r) => {
            const question = await prisma.whatsAppMessage.findFirst({
              where: { contactPhone: r.contactPhone, direction: "INBOUND", createdAt: { lt: r.createdAt } },
              orderBy: { createdAt: "desc" },
              select: { body: true },
            });
            return {
              question: question ? redactNumbers(question.body).slice(0, 400) : null,
              staffReply: redactNumbers(r.body).slice(0, 800),
              date: fmtDate(r.createdAt),
            };
          }),
        );
        return { results };
      }),
  });

  const upsertLead = betaTool({
    name: "upsert_lead",
    description:
      "Create or update the CRM lead for this chat (prospects only; not for existing families). Needs the parent's name, the child's name and age, and the branch. If WhatsApp hides the contact's number, pass the WhatsApp number they gave you as `phone`.",
    inputSchema: {
      type: "object",
      properties: {
        parent_name: { type: "string", minLength: 2, maxLength: 100 },
        child_name: { type: "string", minLength: 1, maxLength: 100 },
        child_age: { type: "integer", minimum: 3, maximum: 25 },
        branch_code: { type: "string" },
        preferred_course_code: { type: "string" },
        phone: { type: "string", description: "Only when the contact's own number is hidden." },
        notes: { type: "string", maxLength: 500 },
      },
      required: ["parent_name", "child_name", "child_age"],
      additionalProperties: false,
    },
    run: (input) =>
      logged(ctx, "upsert_lead", input, async () => {
        const m = ctx.match;
        if (m.guardianId || m.studentId) return "Error: this contact is an existing family, not a prospect. No lead needed.";

        const course = input.preferred_course_code
          ? await prisma.course.findFirst({
              where: { code: { equals: input.preferred_course_code, mode: "insensitive" }, isActive: true },
              select: { id: true },
            })
          : null;

        if (m.leadId) {
          const lead = await prisma.lead.update({
            where: { id: m.leadId },
            data: {
              parentName: input.parent_name,
              childName: input.child_name,
              childAge: input.child_age,
              ...(course ? { preferredCourseId: course.id } : {}),
              lastContactedAt: new Date(),
            },
            select: { id: true, status: true },
          });
          if (input.notes) {
            await prisma.leadActivity.create({ data: { leadId: lead.id, type: "NOTE", content: `[AI WhatsApp] ${input.notes}` } });
          }
          return { updated: true, leadStatus: lead.status };
        }

        const hidden = isLidContact(ctx.contactId);
        let phone = ctx.contactId;
        if (hidden) {
          if (!input.phone || !isValidPhone(input.phone)) {
            return "Error: WhatsApp hides this contact's number. Ask for their WhatsApp number first and pass it as `phone`.";
          }
          phone = toE164(input.phone);
        }
        const branch = m.branchId
          ? await prisma.branch.findUnique({ where: { id: m.branchId }, select: { id: true } })
          : await branchByCode(input.branch_code);
        if (!branch) return "Error: ask which branch the family prefers and pass its branch_code.";

        // Same family asking again: reuse the open lead instead of a duplicate.
        const existing = await prisma.lead.findFirst({
          where: {
            branchId: branch.id,
            parentPhone: phone,
            childName: { equals: input.child_name, mode: "insensitive" },
            status: { in: ["NEW", "TRIAL_BOOKED", "ATTENDED"] },
          },
          orderBy: { createdAt: "desc" },
          select: { id: true, status: true },
        });
        const leadId =
          existing?.id ??
          (
            await prisma.lead.create({
              data: {
                branchId: branch.id,
                parentName: input.parent_name,
                parentPhone: phone,
                childName: input.child_name,
                childAge: input.child_age,
                preferredCourseId: course?.id ?? null,
                source: "WHATSAPP",
                notes: input.notes ?? null,
                consentAt: new Date(), // the parent contacted us on WhatsApp
                lastContactedAt: new Date(),
                activities: {
                  create: {
                    type: "STATUS_CHANGE",
                    toStatus: "NEW",
                    content: `Lead captured from WhatsApp by the AI agent${hidden ? " (number given in chat)" : ""}.`,
                  },
                },
              },
              select: { id: true },
            })
          ).id;

        const match: ContactMatch = { branchId: branch.id, guardianId: null, studentId: null, leadId };
        await linkContact(prisma, ctx.contactId, match);
        ctx.match = match;
        return { created: !existing, leadStatus: existing?.status ?? "NEW" };
      }),
  });

  const addCrmNote = betaTool({
    name: "add_crm_note",
    description: "Add a note to this prospect's CRM timeline (interests, objections, availability, follow-up date).",
    inputSchema: {
      type: "object",
      properties: { note: { type: "string", minLength: 3, maxLength: 1000 } },
      required: ["note"],
      additionalProperties: false,
    },
    run: (input) =>
      logged(ctx, "add_crm_note", input, async () => {
        if (!ctx.match.leadId) {
          return ctx.match.guardianId || ctx.match.studentId
            ? "Noted in the agent log for staff (existing families have no CRM lead)."
            : "Error: no lead yet. Call upsert_lead first.";
        }
        await prisma.leadActivity.create({ data: { leadId: ctx.match.leadId, type: "NOTE", content: `[AI WhatsApp] ${input.note}` } });
        return "Note saved.";
      }),
  });

  const proposeTrialBooking = betaTool({
    name: "propose_trial_booking",
    description:
      "Reserve a free-trial slot for this prospect once they picked one. The booking is made when staff approve your reply; your reply may then confirm it.",
    inputSchema: {
      type: "object",
      properties: { slot_id: { type: "string", description: "slot_id from find_trial_slots" } },
      required: ["slot_id"],
      additionalProperties: false,
    },
    run: (input) =>
      logged(ctx, "propose_trial_booking", input, async () => {
        if (!ctx.match.leadId) return "Error: create the lead first with upsert_lead.";
        const lead = await prisma.lead.findUnique({
          where: { id: ctx.match.leadId },
          select: { status: true, branchId: true, branch: { select: { timezone: true } } },
        });
        if (!lead) return "Error: lead not found.";
        if (lead.status === "TRIAL_BOOKED") return "Error: this child already has an active trial booking. Staff can reschedule it.";
        if (lead.status !== "NEW" && lead.status !== "ATTENDED") return `Error: a trial cannot be booked for a lead that is ${lead.status}.`;
        const slots = await listAvailableSlots(prisma, { branchId: lead.branchId, minLeadMinutes: PUBLIC_MIN_BOOKING_LEAD_MINUTES, days: 21 });
        const slot = slots.find((s) => s.id === input.slot_id);
        if (!slot) return "Error: that slot is full or not available. Call find_trial_slots again.";
        const label = `${fmt(new Date(slot.startsAt), lead.branch.timezone)}${slot.courseName ? ` · ${slot.courseName}` : ""}`;
        ctx.pendingActions = ctx.pendingActions.filter((a) => a.type !== "book_trial");
        ctx.pendingActions.push({ type: "book_trial", leadId: ctx.match.leadId, slotId: slot.id, startsAt: slot.startsAt, label });
        return { reserved: label, note: "Will be booked when the reply is approved and sent." };
      }),
  });

  const escalateToStaff = betaTool({
    name: "escalate_to_staff",
    description: "Hand this chat to a human (complaint, refund, cancellation, safety, upset contact, or anything you cannot answer).",
    inputSchema: {
      type: "object",
      properties: {
        reason: { type: "string", minLength: 3, maxLength: 500 },
        urgency: { type: "string", enum: ["normal", "urgent"] },
      },
      required: ["reason", "urgency"],
      additionalProperties: false,
    },
    run: (input) =>
      logged(ctx, "escalate_to_staff", input, async () => {
        ctx.escalation = { reason: input.reason, urgency: input.urgency };
        return "Escalated. Staff will see this chat at the top of the Inbox. Write a short holding reply.";
      }),
  });

  return [
    getContactProfile,
    listPrograms,
    findTrialSlots,
    getChildrenSchedule,
    getOpenInvoices,
    searchFaq,
    searchPastConversations,
    upsertLead,
    addCrmNote,
    proposeTrialBooking,
    escalateToStaff,
  ];
}

/** Server tool: read pages of the academy's own website only. */
export const WEBSITE_FETCH_TOOL: BetaWebFetchTool20260209 = {
  type: "web_fetch_20260209",
  name: "web_fetch",
  allowed_domains: ["racerrobotic.id"],
  max_uses: 3,
};
