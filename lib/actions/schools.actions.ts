"use server";

import { revalidatePath } from "next/cache";
import { assertPermission, requireUser } from "@/lib/auth/guards";
import type { Permission } from "@/lib/auth/permissions";
import { prisma } from "@/lib/db/prisma";
import { withRLS } from "@/lib/db/with-rls";
import { scheduleLedgerSync } from "@/lib/services/accounting/ledger-sync.service";
import {
  activateContract,
  addRoster,
  endContract,
  regenerateContractSessions,
  saveContract,
  setContractDraftStatus,
  withdrawFromRoster,
} from "@/lib/services/schools/contract.service";
import {
  billableContractIds,
  createManualSchoolInvoice,
  generateContractInvoices,
  recordSchoolPayment,
  voidSchoolInvoice,
  voidSchoolPayment,
} from "@/lib/services/schools/school-billing.service";
import {
  deleteSchoolContact,
  logSchoolActivity,
  moveDealStage,
  recordDemoResult,
  saveDeal,
  saveDemo,
  saveSchool,
  saveSchoolContact,
} from "@/lib/services/schools/school.service";
import { runAction, type ActionResult } from "@/lib/utils/action-result";
import { writeAudit } from "@/lib/utils/audit";
import { Errors } from "@/lib/utils/errors";
import { uuidSchema } from "@/lib/validations/common";
import {
  contractActionSchema,
  contractSchema,
  dealSchema,
  dealStageSchema,
  demoResultSchema,
  demoSchema,
  rosterImportSchema,
  rosterWithdrawSchema,
  schoolActivitySchema,
  schoolContactSchema,
  schoolInvoiceSchema,
  schoolPaymentSchema,
  schoolSchema,
  voidSchoolDocSchema,
} from "@/lib/validations/schools";
import { z } from "zod";

/**
 * School programmes. CRM, demos, contracts and rosters need schools:write for the branch
 * (branch managers); invoices billing:write (managers + finance); receipts finance:write
 * (they need the bank accounts). Every write runs under RLS.
 */

function revalidateSchools() {
  revalidatePath("/schools", "layout");
}

async function actor(permission: Permission, branchId: string) {
  const user = await requireUser();
  assertPermission(user, permission, branchId);
  return user;
}

const branchOfSchool = async (schoolId: string) => {
  const s = await prisma.school.findUnique({ where: { id: schoolId }, select: { branchId: true } });
  if (!s) throw Errors.notFound("School");
  return s.branchId;
};
const branchOfDeal = async (dealId: string) => {
  const d = await prisma.schoolDeal.findUnique({ where: { id: dealId }, select: { school: { select: { branchId: true } } } });
  if (!d) throw Errors.notFound("Opportunity");
  return d.school.branchId;
};
const branchOfContract = async (contractId: string) => {
  const c = await prisma.schoolContract.findUnique({ where: { id: contractId }, select: { branchId: true } });
  if (!c) throw Errors.notFound("Contract");
  return c.branchId;
};

// ── Schools & contacts ──────────────────────────────────────────────────────────

export async function saveSchoolAction(input: unknown): Promise<ActionResult<{ id: string; code: string }>> {
  return runAction(async () => {
    const data = schoolSchema.parse(input);
    const user = await actor("schools:write", data.branchId);
    const school = await withRLS(user, (tx) => saveSchool(tx, data, user.id));
    await writeAudit({ actorId: user.id, branchId: data.branchId, action: data.schoolId ? "school.update" : "school.create", entityType: "School", entityId: school.id });
    revalidateSchools();
    return school;
  });
}

export async function saveSchoolContactAction(input: unknown): Promise<ActionResult<{ id: string }>> {
  return runAction(async () => {
    const data = schoolContactSchema.parse(input);
    const user = await actor("schools:write", await branchOfSchool(data.schoolId));
    const contact = await withRLS(user, (tx) => saveSchoolContact(tx, data));
    revalidateSchools();
    return contact;
  });
}

export async function deleteSchoolContactAction(input: unknown): Promise<ActionResult> {
  return runAction(async () => {
    const { contactId } = z.object({ contactId: uuidSchema }).parse(input);
    const c = await prisma.schoolContact.findUnique({ where: { id: contactId }, select: { schoolId: true } });
    if (!c) throw Errors.notFound("Contact");
    const user = await actor("schools:write", await branchOfSchool(c.schoolId));
    await withRLS(user, (tx) => deleteSchoolContact(tx, contactId));
    revalidateSchools();
  });
}

// ── Deals & activity ────────────────────────────────────────────────────────────

export async function saveDealAction(input: unknown): Promise<ActionResult<{ id: string }>> {
  return runAction(async () => {
    const data = dealSchema.parse(input);
    const user = await actor("schools:write", await branchOfSchool(data.schoolId));
    const deal = await withRLS(user, (tx) => saveDeal(tx, data, user.id));
    revalidateSchools();
    return deal;
  });
}

export async function moveDealStageAction(input: unknown): Promise<ActionResult> {
  return runAction(async () => {
    const data = dealStageSchema.parse(input);
    const branchId = await branchOfDeal(data.dealId);
    const user = await actor("schools:write", branchId);
    await withRLS(user, (tx) => moveDealStage(tx, { ...data, actorId: user.id }));
    await writeAudit({ actorId: user.id, branchId, action: "school_deal.stage", entityType: "SchoolDeal", entityId: data.dealId, after: { stage: data.stage } });
    revalidateSchools();
  });
}

export async function logSchoolActivityAction(input: unknown): Promise<ActionResult> {
  return runAction(async () => {
    const data = schoolActivitySchema.parse(input);
    const user = await actor("schools:write", await branchOfSchool(data.schoolId));
    await withRLS(user, (tx) => logSchoolActivity(tx, { ...data, actorId: user.id }));
    revalidateSchools();
  });
}

// ── Demos ───────────────────────────────────────────────────────────────────────

export async function saveDemoAction(input: unknown): Promise<ActionResult<{ id: string }>> {
  return runAction(async () => {
    const data = demoSchema.parse(input);
    const user = await actor("schools:write", await branchOfSchool(data.schoolId));
    const demo = await withRLS(user, (tx) => saveDemo(tx, data, user.id));
    revalidateSchools();
    return demo;
  });
}

export async function recordDemoResultAction(input: unknown): Promise<ActionResult> {
  return runAction(async () => {
    const data = demoResultSchema.parse(input);
    const d = await prisma.schoolDemo.findUnique({ where: { id: data.demoId }, select: { branchId: true } });
    if (!d) throw Errors.notFound("Demo");
    const user = await actor("schools:write", d.branchId);
    await withRLS(user, (tx) => recordDemoResult(tx, { ...data, actorId: user.id }));
    revalidateSchools();
  });
}

// ── Contracts & roster ──────────────────────────────────────────────────────────

export async function saveContractAction(input: unknown): Promise<ActionResult<{ id: string; number: string }>> {
  return runAction(async () => {
    const data = contractSchema.parse(input);
    const branchId = await branchOfSchool(data.schoolId);
    const user = await actor("schools:write", branchId);
    const contract = await withRLS(user, (tx) => saveContract(tx, data, user.id));
    await writeAudit({ actorId: user.id, branchId, action: data.contractId ? "school_contract.update" : "school_contract.create", entityType: "SchoolContract", entityId: contract.id });
    revalidateSchools();
    return contract;
  });
}

export async function contractActionAction(input: unknown): Promise<ActionResult<{ message: string }>> {
  return runAction(async () => {
    const data = contractActionSchema.parse(input);
    const branchId = await branchOfContract(data.contractId);
    const user = await actor("schools:write", branchId);
    let message = "Done";
    await withRLS(user, async (tx) => {
      switch (data.action) {
        case "activate": {
          const r = await activateContract(tx, { contractId: data.contractId, signedAt: data.signedAt, signedByName: data.signedByName, actorId: user.id });
          message = `Class ${r.batchCode} created with ${r.created} session(s)${r.conflicts.length ? `; ${r.conflicts.length} time(s) skipped (teacher or room busy)` : ""}.`;
          break;
        }
        case "complete":
        case "terminate":
          await endContract(tx, { contractId: data.contractId, kind: data.action, reason: data.reason, actorId: user.id });
          message = data.action === "complete" ? "Contract completed." : "Contract terminated; future sessions cancelled.";
          break;
        default:
          await setContractDraftStatus(tx, { contractId: data.contractId, action: data.action, reason: data.reason, actorId: user.id });
          message = data.action === "send" ? "Marked as sent." : data.action === "delete" ? "Draft deleted." : "Contract cancelled.";
      }
    });
    await writeAudit({ actorId: user.id, branchId, action: `school_contract.${data.action}`, entityType: "SchoolContract", entityId: data.contractId, after: data.reason ? { reason: data.reason } : undefined });
    revalidateSchools();
    revalidatePath("/classes", "layout");
    return { message };
  });
}

export async function regenerateSessionsAction(input: unknown): Promise<ActionResult<{ created: number; skipped: number }>> {
  return runAction(async () => {
    const { contractId } = z.object({ contractId: uuidSchema }).parse(input);
    const user = await actor("schools:write", await branchOfContract(contractId));
    const r = await withRLS(user, (tx) => regenerateContractSessions(tx, contractId));
    revalidateSchools();
    return { created: r.created, skipped: r.conflicts.length };
  });
}

export async function addRosterAction(input: unknown): Promise<ActionResult<{ created: number; enrolled: number; already: number }>> {
  return runAction(async () => {
    const data = rosterImportSchema.parse(input);
    const branchId = await branchOfContract(data.contractId);
    const user = await actor("schools:write", branchId);
    assertPermission(user, "students:write", branchId);
    const students = data.students.map((s) => ({ fullName: s.fullName, gradeLevel: s.gradeLevel, dateOfBirth: s.dateOfBirth || undefined }));
    const r = await withRLS(user, (tx) => addRoster(tx, { contractId: data.contractId, startDate: data.startDate, students }));
    await writeAudit({ actorId: user.id, branchId, action: "school_contract.roster_add", entityType: "SchoolContract", entityId: data.contractId, after: r });
    revalidateSchools();
    return r;
  });
}

export async function withdrawRosterAction(input: unknown): Promise<ActionResult> {
  return runAction(async () => {
    const data = rosterWithdrawSchema.parse(input);
    const e = await prisma.enrollment.findUnique({ where: { id: data.enrollmentId }, select: { batch: { select: { branchId: true } } } });
    if (!e) throw Errors.notFound("Enrolment");
    const user = await actor("schools:write", e.batch.branchId);
    await withRLS(user, (tx) => withdrawFromRoster(tx, data));
    revalidateSchools();
  });
}

// ── Billing ─────────────────────────────────────────────────────────────────────

export async function generateContractInvoicesAction(input: unknown): Promise<ActionResult<{ created: string[] }>> {
  return runAction(async () => {
    const { contractId } = z.object({ contractId: uuidSchema }).parse(input);
    const user = await actor("billing:write", await branchOfContract(contractId));
    const r = await withRLS(user, (tx) => generateContractInvoices(tx, { contractId, actorId: user.id }));
    if (r.created.length) scheduleLedgerSync();
    revalidateSchools();
    return r;
  });
}

/** "Generate all due" for every billable contract the caller may bill. */
export async function generateAllSchoolInvoicesAction(): Promise<ActionResult<{ contracts: number; created: number; failed: number }>> {
  return runAction(async () => {
    const user = await requireUser();
    const ids = await withRLS(user, (tx) => billableContractIds(tx, {}));
    let created = 0;
    let failed = 0;
    let contracts = 0;
    for (const contractId of ids) {
      const branchId = await branchOfContract(contractId);
      try {
        assertPermission(user, "billing:write", branchId);
      } catch {
        continue;
      }
      try {
        const r = await withRLS(user, (tx) => generateContractInvoices(tx, { contractId, actorId: user.id }));
        contracts += 1;
        created += r.created.length;
      } catch (error) {
        console.error("[schools] invoice generation failed", contractId, error);
        failed += 1;
      }
    }
    if (created) scheduleLedgerSync();
    revalidateSchools();
    return { contracts, created, failed };
  });
}

export async function createSchoolInvoiceAction(input: unknown): Promise<ActionResult<{ id: string; number: string }>> {
  return runAction(async () => {
    const data = schoolInvoiceSchema.parse(input);
    const branchId = await branchOfSchool(data.schoolId);
    const user = await actor("billing:write", branchId);
    const inv = await withRLS(user, (tx) => createManualSchoolInvoice(tx, { ...data, actorId: user.id }));
    await writeAudit({ actorId: user.id, branchId, action: "school_invoice.create", entityType: "SchoolInvoice", entityId: inv.id });
    scheduleLedgerSync();
    revalidateSchools();
    return inv;
  });
}

export async function voidSchoolInvoiceAction(input: unknown): Promise<ActionResult> {
  return runAction(async () => {
    const data = voidSchoolDocSchema.parse(input);
    const inv = await prisma.schoolInvoice.findUnique({ where: { id: data.id }, select: { branchId: true } });
    if (!inv) throw Errors.notFound("Invoice");
    const user = await actor("billing:write", inv.branchId);
    await withRLS(user, (tx) => voidSchoolInvoice(tx, data));
    await writeAudit({ actorId: user.id, branchId: inv.branchId, action: "school_invoice.void", entityType: "SchoolInvoice", entityId: data.id, after: { reason: data.reason } });
    scheduleLedgerSync();
    revalidateSchools();
  });
}

export async function recordSchoolPaymentAction(input: unknown): Promise<ActionResult<{ id: string; number: string }>> {
  return runAction(async () => {
    const data = schoolPaymentSchema.parse(input);
    const inv = await prisma.schoolInvoice.findUnique({ where: { id: data.invoiceId }, select: { branchId: true } });
    if (!inv) throw Errors.notFound("Invoice");
    const user = await actor("finance:write", inv.branchId);
    const payment = await withRLS(user, (tx) => recordSchoolPayment(tx, { ...data, actorId: user.id }));
    await writeAudit({ actorId: user.id, branchId: inv.branchId, action: "school_payment.create", entityType: "SchoolPayment", entityId: payment.id, after: { amount: data.amount, withholding: data.withholdingAmount } });
    scheduleLedgerSync();
    revalidateSchools();
    return payment;
  });
}

export async function voidSchoolPaymentAction(input: unknown): Promise<ActionResult> {
  return runAction(async () => {
    const data = voidSchoolDocSchema.parse(input);
    const p = await prisma.schoolPayment.findUnique({ where: { id: data.id }, select: { branchId: true } });
    if (!p) throw Errors.notFound("Payment");
    const user = await actor("finance:write", p.branchId);
    await withRLS(user, (tx) => voidSchoolPayment(tx, data));
    await writeAudit({ actorId: user.id, branchId: p.branchId, action: "school_payment.void", entityType: "SchoolPayment", entityId: data.id, after: { reason: data.reason } });
    scheduleLedgerSync();
    revalidateSchools();
  });
}
