import { beforeAll, describe, expect, it } from "vitest";
import { prisma } from "@/lib/db/prisma";
import { postPendingLedger } from "@/lib/services/accounting/ledger-sync.service";
import { createDraftInvoice, issueInvoice } from "@/lib/services/billing/invoice.service";
import {
  createBatch,
  createBranch,
  createCourse,
  createFamily,
  createLead,
  createRoom,
  createSession,
  createTeacher,
  createUser,
  enrol,
  resetDatabase,
  seedChartOfAccounts,
  TX,
} from "./support/fixtures";
import { asAnon, asUser, ids } from "./support/rls";

/**
 * Two branches (A, B) and one user per role. Every assertion runs through withRLS(),
 * i.e. `SET LOCAL ROLE authenticated` + JWT claims — the policies alone decide.
 */
type User = { id: string; email: string };
let w: {
  a: string;
  b: string;
  admin: User;
  finance: User;
  managerA: User;
  teacherA: User & { teacherId: string };
  parentA: User;
  leadA: string;
  leadB: string;
  childA: string;
  otherChildA: string;
  childB: string;
  sessionA: string;
  sessionOther: string;
  invoiceA: string;
  draftA: string;
  invoiceB: string;
};

async function issued(branchId: string, guardianId: string, studentId: string, issue = true) {
  return prisma.$transaction(async (tx) => {
    const draft = await createDraftInvoice(tx, {
      branchId,
      guardianId,
      studentId,
      issueDate: "2026-10-01",
      dueDate: "2026-10-08",
      lines: [{ type: "EVENT_FEE", description: "Competition", quantity: 1, unitPrice: 300_000, discount: 0 }],
      taxRate: 0,
      createdById: null,
    });
    if (issue) await issueInvoice(tx, draft.id);
    return draft.id;
  }, TX);
}

beforeAll(async () => {
  await resetDatabase();
  await seedChartOfAccounts();

  const [A, B] = [await createBranch("AAA"), await createBranch("BBB")];
  const admin = await createUser("Admin", [{ role: "SUPER_ADMIN" }]);
  const finance = await createUser("Finance", [{ role: "FINANCE" }]);
  const managerA = await createUser("Manager A", [{ role: "BRANCH_MANAGER", branchId: A.id }]);
  const teacherA = await createTeacher(A.id, "Teacher A");
  const otherTeacher = await createTeacher(A.id, "Teacher A2");
  const parentA = await createUser("Parent A", [{ role: "PARENT", branchId: A.id }]);

  const course = await createCourse();
  const [roomA1, roomA2] = [await createRoom(A.id), await createRoom(A.id)];

  const familyA = await createFamily(A.id, { userId: parentA.id });
  const otherFamilyA = await createFamily(A.id);
  const familyB = await createFamily(B.id);

  const batchA = await createBatch({ branchId: A.id, courseId: course.id, teacherId: teacherA.teacherId, roomId: roomA1.id, capacity: 8 });
  const batchOther = await createBatch({ branchId: A.id, courseId: course.id, teacherId: otherTeacher.teacherId, roomId: roomA2.id, capacity: 8 });
  await enrol(batchA.id, familyA.studentId);
  await enrol(batchOther.id, otherFamilyA.studentId);
  const sessionA = await createSession({ batchId: batchA.id, branchId: A.id, roomId: roomA1.id, teacherId: teacherA.teacherId });
  const sessionOther = await createSession({ batchId: batchOther.id, branchId: A.id, roomId: roomA2.id, teacherId: otherTeacher.teacherId });

  const [leadA, leadB] = [await createLead(A.id), await createLead(B.id)];
  const invoiceA = await issued(A.id, familyA.guardianId, familyA.studentId);
  const draftA = await issued(A.id, familyA.guardianId, familyA.studentId, false);
  const invoiceB = await issued(B.id, familyB.guardianId, familyB.studentId);
  await postPendingLedger({ recognise: false }); // journal entries in both branches

  w = {
    a: A.id,
    b: B.id,
    admin,
    finance,
    managerA,
    teacherA: { ...teacherA.user, teacherId: teacherA.teacherId },
    parentA,
    leadA: leadA.id,
    leadB: leadB.id,
    childA: familyA.studentId,
    otherChildA: otherFamilyA.studentId,
    childB: familyB.studentId,
    sessionA: sessionA.id,
    sessionOther: sessionOther.id,
    invoiceA,
    draftA,
    invoiceB,
  };
});

const leads = (u: User) => asUser(u, (tx) => tx.lead.findMany({ select: { id: true } }));
const students = (u: User) => asUser(u, (tx) => tx.student.findMany({ select: { id: true } }));
const invoices = (u: User) => asUser(u, (tx) => tx.invoice.findMany({ select: { id: true } }));
const journals = (u: User) => asUser(u, (tx) => tx.journalEntry.count());
const accounts = (u: User) => asUser(u, (tx) => tx.account.count());

describe("anon (public API key)", () => {
  it("cannot read or write any table", async () => {
    await expect(asAnon((tx) => tx.$queryRaw`select count(*) from leads`)).rejects.toThrow(/permission denied/i);
    await expect(asAnon((tx) => tx.$queryRaw`select count(*) from invoices`)).rejects.toThrow(/permission denied/i);
    await expect(asAnon((tx) => tx.$executeRaw`delete from branches`)).rejects.toThrow(/permission denied/i);
  });
});

describe("SUPER_ADMIN", () => {
  it("sees every branch", async () => {
    expect(ids(await leads(w.admin))).toEqual([w.leadA, w.leadB].sort());
    expect(ids(await invoices(w.admin))).toEqual([w.invoiceA, w.draftA, w.invoiceB].sort());
    expect(await journals(w.admin)).toBeGreaterThanOrEqual(2);
  });
});

describe("BRANCH_MANAGER (branch A)", () => {
  it("sees CRM, students and billing of their branch only", async () => {
    expect(ids(await leads(w.managerA))).toEqual([w.leadA]);
    expect(ids(await students(w.managerA))).toEqual([w.childA, w.otherChildA].sort());
    expect(ids(await invoices(w.managerA))).toEqual([w.invoiceA, w.draftA].sort());
  });

  it("is kept out of the ledger and the chart of accounts", async () => {
    expect(await journals(w.managerA)).toBe(0);
    expect(await accounts(w.managerA)).toBe(0);
  });

  it("cannot write into another branch", async () => {
    await expect(
      asUser(w.managerA, (tx) =>
        tx.lead.create({ data: { branchId: w.b, parentName: "X", parentPhone: "+6281999999999", childName: "Y", childAge: 8, consentAt: new Date() } }),
      ),
    ).rejects.toThrow(/row-level security/i);
    await expect(asUser(w.managerA, (tx) => tx.$queryRaw`select public.next_student_code(${w.b}::uuid)`)).rejects.toThrow(/not allowed/i);
  });

  it("can allocate student codes in their own branch", async () => {
    const rows = await asUser(w.managerA, (tx) => tx.$queryRaw<{ code: string }[]>`select public.next_student_code(${w.a}::uuid) as code`);
    expect(rows[0]!.code).toMatch(/^RCR-AAA-\d{4}$/);
  });

  it("cannot grant roles (privilege escalation)", async () => {
    await expect(asUser(w.managerA, (tx) => tx.userRole.create({ data: { userId: w.managerA.id, role: "SUPER_ADMIN" } }))).rejects.toThrow(
      /row-level security/i,
    );
  });
});

describe("FINANCE (global)", () => {
  it("sees billing and the ledger in every branch", async () => {
    expect(ids(await invoices(w.finance))).toEqual([w.invoiceA, w.draftA, w.invoiceB].sort());
    expect(await journals(w.finance)).toBeGreaterThanOrEqual(2);
    expect(await accounts(w.finance)).toBeGreaterThan(40);
  });

  it("does not see the CRM", async () => {
    expect(await leads(w.finance)).toEqual([]);
  });
});

describe("TEACHER", () => {
  it("sees only students in batches they teach", async () => {
    expect(ids(await students(w.teacherA))).toEqual([w.childA]);
  });

  it("sees no leads, invoices or ledger", async () => {
    expect(await leads(w.teacherA)).toEqual([]);
    expect(await invoices(w.teacherA)).toEqual([]);
    expect(await journals(w.teacherA)).toBe(0);
  });

  it("can take attendance for their own session only", async () => {
    await asUser(w.teacherA, (tx) =>
      tx.attendance.create({ data: { sessionId: w.sessionA, studentId: w.childA, status: "PRESENT", method: "MANUAL" } }),
    );
    await expect(
      asUser(w.teacherA, (tx) =>
        tx.attendance.create({ data: { sessionId: w.sessionOther, studentId: w.otherChildA, status: "PRESENT", method: "MANUAL" } }),
      ),
    ).rejects.toThrow(/row-level security/i);
  });

  it("can never read PIN hashes (column privilege)", async () => {
    await expect(asUser(w.teacherA, (tx) => tx.$queryRaw`select pin_hash from teacher_profiles`)).rejects.toThrow(/permission denied/i);
    await expect(asUser(w.teacherA, (tx) => tx.$queryRaw`select hourly_rate from teacher_profiles`)).rejects.toThrow(/permission denied/i);
  });
});

describe("PARENT", () => {
  it("sees only their own child", async () => {
    expect(ids(await students(w.parentA))).toEqual([w.childA]);
  });

  it("sees their issued invoices, never drafts or other families'", async () => {
    expect(ids(await invoices(w.parentA))).toEqual([w.invoiceA]);
  });

  it("cannot see the ledger or leads, and cannot mark attendance", async () => {
    expect(await journals(w.parentA)).toBe(0);
    expect(await leads(w.parentA)).toEqual([]);
    await expect(
      asUser(w.parentA, (tx) => tx.attendance.create({ data: { sessionId: w.sessionA, studentId: w.childA, status: "PRESENT", method: "QR_CODE" } })),
    ).rejects.toThrow(/row-level security/i);
  });

  it("cannot pay an invoice by editing it", async () => {
    const updated = await asUser(w.parentA, (tx) =>
      tx.invoice.updateMany({ where: { id: w.invoiceA }, data: { status: "PAID", amountPaid: 300_000 } }),
    );
    expect(updated.count).toBe(0); // no UPDATE policy for families: the row is invisible to UPDATE
  });
});

describe("ledger integrity (any role)", () => {
  it("rejects edits to posted journal lines even for the table owner", async () => {
    const line = await prisma.journalLine.findFirstOrThrow({ select: { id: true } });
    await expect(prisma.journalLine.update({ where: { id: line.id }, data: { debit: 1 } })).rejects.toThrow(/cannot be modified/i);
  });
});
