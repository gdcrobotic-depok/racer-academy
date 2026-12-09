"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { assertPermission, requireUser } from "@/lib/auth/guards";
import { branchScope, hasPermission } from "@/lib/auth/permissions";
import type { AuthUser } from "@/lib/auth/session";
import { prisma } from "@/lib/db/prisma";
import { withRLS } from "@/lib/db/with-rls";
import { approveBill, createBill, deleteDraftBill, recordBillPayment, saveVendor, voidBill, voidBillPayment } from "@/lib/services/accounting/ap.service";
import { createArAdjustment, voidArAdjustment } from "@/lib/services/accounting/ar.service";
import { createCashAccount, recordCashTransfer, setCashAccountActive, voidCashTransfer } from "@/lib/services/accounting/cash.service";
import {
  autoMatchStatement,
  createBankAdjustment,
  deleteBankStatement,
  importBankStatement,
  matchStatementLine,
  setStatementReconciled,
  unmatchStatementLine,
} from "@/lib/services/accounting/reconciliation.service";
import { runAction, type ActionResult } from "@/lib/utils/action-result";
import { writeAudit } from "@/lib/utils/audit";
import { dateKeyInZone, DEFAULT_TIMEZONE } from "@/lib/utils/dates";
import { Errors } from "@/lib/utils/errors";
import { uuidSchema } from "@/lib/validations/common";
import {
  arAdjustmentSchema,
  bankAdjustmentSchema,
  bankMatchSchema,
  bankStatementIdSchema,
  bankStatementImportSchema,
  bankUnmatchSchema,
  billActionSchema,
  billPaymentSchema,
  billSchema,
  cashAccountSchema,
  cashTransferSchema,
  vendorSchema,
  voidDocumentSchema,
} from "@/lib/validations/finance-ops";

/**
 * Accounts payable, receivable adjustments and cash management. finance:write per branch
 * (FINANCE, SUPER_ADMIN); every document and its journal entry are written in one RLS
 * transaction, so the GL can never miss or double a posting.
 */

function revalidateFinance() {
  revalidatePath("/finance", "layout");
  revalidatePath("/billing", "layout");
}

async function financeWriter(branchId?: string): Promise<AuthUser> {
  const user = await requireUser();
  if (branchId) assertPermission(user, "finance:write", branchId);
  else if (!hasPermission(user.roles, "finance:write")) throw Errors.forbidden();
  return user;
}

/** Branch of an existing document, read on the service connection for the permission check. */
async function branchOf(table: "bill" | "billPayment" | "arAdjustment" | "cashTransfer" | "bankStatement", id: string) {
  const row =
    table === "bill"
      ? await prisma.bill.findUnique({ where: { id }, select: { branchId: true } })
      : table === "billPayment"
        ? await prisma.billPayment.findUnique({ where: { id }, select: { branchId: true } })
        : table === "arAdjustment"
          ? await prisma.arAdjustment.findUnique({ where: { id }, select: { branchId: true } })
          : table === "cashTransfer"
            ? await prisma.cashTransfer.findUnique({ where: { id }, select: { branchId: true } })
            : await prisma.bankStatement.findUnique({ where: { id }, select: { branchId: true } });
  if (!row) throw Errors.notFound("Document");
  return row.branchId;
}

// ── Vendors ─────────────────────────────────────────────────────────────────────

export async function saveVendorAction(input: unknown): Promise<ActionResult<{ id: string }>> {
  return runAction(async () => {
    const user = await financeWriter();
    const data = vendorSchema.parse(input);
    const result = await withRLS(user, (tx) => saveVendor(tx, data));
    revalidateFinance();
    return result;
  });
}

// ── Bills ───────────────────────────────────────────────────────────────────────

export async function createBillAction(input: unknown): Promise<ActionResult<{ id: string; number: string }>> {
  return runAction(async () => {
    const data = billSchema.parse(input);
    const user = await financeWriter(data.branchId);
    const bill = await withRLS(user, (tx) => createBill(tx, { ...data, actorId: user.id }));
    await writeAudit({ actorId: user.id, branchId: data.branchId, action: data.approve ? "bill.create_approve" : "bill.create", entityType: "Bill", entityId: bill.id });
    revalidateFinance();
    return bill;
  });
}

export async function billActionAction(input: unknown): Promise<ActionResult> {
  return runAction(async () => {
    const data = billActionSchema.parse(input);
    const branchId = await branchOf("bill", data.billId);
    const user = await financeWriter(branchId);
    await withRLS(user, async (tx) => {
      if (data.action === "approve") await approveBill(tx, { billId: data.billId, actorId: user.id });
      else if (data.action === "delete") await deleteDraftBill(tx, data.billId);
      else {
        if (!data.reason) throw Errors.validation("Give a reason", { reason: ["Required"] });
        await voidBill(tx, { billId: data.billId, reason: data.reason, voidOn: dateKeyInZone(new Date(), DEFAULT_TIMEZONE), actorId: user.id });
      }
    });
    await writeAudit({ actorId: user.id, branchId, action: `bill.${data.action}`, entityType: "Bill", entityId: data.billId, after: data.reason ? { reason: data.reason } : undefined });
    revalidateFinance();
  });
}

export async function recordBillPaymentAction(input: unknown): Promise<ActionResult<{ id: string; number: string }>> {
  return runAction(async () => {
    const data = billPaymentSchema.parse(input);
    const user = await financeWriter(data.branchId);
    const payment = await withRLS(user, (tx) => recordBillPayment(tx, { ...data, actorId: user.id }));
    await writeAudit({ actorId: user.id, branchId: data.branchId, action: "bill_payment.create", entityType: "BillPayment", entityId: payment.id });
    revalidateFinance();
    return payment;
  });
}

export async function voidBillPaymentAction(input: unknown): Promise<ActionResult> {
  return runAction(async () => {
    const data = voidDocumentSchema.parse(input);
    const branchId = await branchOf("billPayment", data.id);
    const user = await financeWriter(branchId);
    await withRLS(user, (tx) => voidBillPayment(tx, { ...data, actorId: user.id }));
    await writeAudit({ actorId: user.id, branchId, action: "bill_payment.void", entityType: "BillPayment", entityId: data.id, after: { reason: data.reason } });
    revalidateFinance();
  });
}

// ── A/R adjustments ─────────────────────────────────────────────────────────────

export async function createArAdjustmentAction(input: unknown): Promise<ActionResult<{ id: string; number: string }>> {
  return runAction(async () => {
    const data = arAdjustmentSchema.parse(input);
    const branchId = data.invoiceId
      ? (await prisma.invoice.findUnique({ where: { id: data.invoiceId }, select: { branchId: true } }))?.branchId
      : (await prisma.guardian.findUnique({ where: { id: data.guardianId! }, select: { branchId: true } }))?.branchId;
    if (!branchId) throw Errors.notFound(data.invoiceId ? "Invoice" : "Parent");
    const user = await financeWriter(branchId);
    const adj = await withRLS(user, (tx) => createArAdjustment(tx, { ...data, actorId: user.id }));
    await writeAudit({ actorId: user.id, branchId, action: `ar.${data.kind.toLowerCase()}`, entityType: "ArAdjustment", entityId: adj.id, after: { amount: data.amount, reason: data.reason } });
    revalidateFinance();
    return adj;
  });
}

export async function voidArAdjustmentAction(input: unknown): Promise<ActionResult> {
  return runAction(async () => {
    const data = voidDocumentSchema.parse(input);
    const branchId = await branchOf("arAdjustment", data.id);
    const user = await financeWriter(branchId);
    await withRLS(user, (tx) => voidArAdjustment(tx, { ...data, actorId: user.id }));
    await writeAudit({ actorId: user.id, branchId, action: "ar.void", entityType: "ArAdjustment", entityId: data.id, after: { reason: data.reason } });
    revalidateFinance();
  });
}

// ── Cash accounts & transfers ───────────────────────────────────────────────────

export async function createCashAccountAction(input: unknown): Promise<ActionResult<{ code: string }>> {
  return runAction(async () => {
    const user = await requireUser();
    // A new GL account changes the chart of accounts: global finance only.
    if (!branchScope(user.roles, "finance:write").all) throw Errors.forbidden("Only global finance can add cash/bank accounts.");
    const data = cashAccountSchema.parse(input);
    const account = await withRLS(user, (tx) => createCashAccount(tx, data));
    await writeAudit({ actorId: user.id, branchId: data.branchId ?? null, action: "cash_account.create", entityType: "Account", entityId: account.id });
    revalidateFinance();
    return { code: account.code };
  });
}

export async function setCashAccountActiveAction(input: unknown): Promise<ActionResult> {
  return runAction(async () => {
    const user = await requireUser();
    if (!branchScope(user.roles, "finance:write").all) throw Errors.forbidden("Only global finance can change cash/bank accounts.");
    const data = z.object({ cashAccountId: uuidSchema, active: z.boolean() }).parse(input);
    await withRLS(user, (tx) => setCashAccountActive(tx, data));
    revalidateFinance();
  });
}

export async function recordCashTransferAction(input: unknown): Promise<ActionResult<{ id: string; number: string }>> {
  return runAction(async () => {
    const data = cashTransferSchema.parse(input);
    const user = await financeWriter(data.branchId);
    const transfer = await withRLS(user, (tx) => recordCashTransfer(tx, { ...data, actorId: user.id }));
    await writeAudit({ actorId: user.id, branchId: data.branchId, action: "cash_transfer.create", entityType: "CashTransfer", entityId: transfer.id });
    revalidateFinance();
    return transfer;
  });
}

export async function voidCashTransferAction(input: unknown): Promise<ActionResult> {
  return runAction(async () => {
    const data = voidDocumentSchema.parse(input);
    const branchId = await branchOf("cashTransfer", data.id);
    const user = await financeWriter(branchId);
    await withRLS(user, (tx) => voidCashTransfer(tx, { ...data, actorId: user.id }));
    await writeAudit({ actorId: user.id, branchId, action: "cash_transfer.void", entityType: "CashTransfer", entityId: data.id, after: { reason: data.reason } });
    revalidateFinance();
  });
}

// ── Bank reconciliation ─────────────────────────────────────────────────────────

export async function importBankStatementAction(input: unknown): Promise<ActionResult<{ id: string; matched: number; difference: number }>> {
  return runAction(async () => {
    const data = bankStatementImportSchema.parse(input);
    const user = await financeWriter(data.branchId);
    const result = await withRLS(user, (tx) => importBankStatement(tx, { ...data, actorId: user.id }));
    await writeAudit({ actorId: user.id, branchId: data.branchId, action: "bank_statement.import", entityType: "BankStatement", entityId: result.id, after: { lines: data.lines.length } });
    revalidateFinance();
    return result;
  });
}

async function onStatementLine(statementLineId: string) {
  const line = await prisma.bankStatementLine.findUnique({ where: { id: statementLineId }, select: { statement: { select: { id: true, branchId: true } } } });
  if (!line) throw Errors.notFound("Statement line");
  return line.statement;
}

export async function autoMatchAction(input: unknown): Promise<ActionResult<{ matched: number }>> {
  return runAction(async () => {
    const { statementId } = bankStatementIdSchema.parse(input);
    const user = await financeWriter(await branchOf("bankStatement", statementId));
    const matched = await withRLS(user, (tx) => autoMatchStatement(tx, { statementId, actorId: user.id }));
    revalidatePath(`/finance/cash/reconciliation/${statementId}`);
    return { matched };
  });
}

export async function matchStatementLineAction(input: unknown): Promise<ActionResult> {
  return runAction(async () => {
    const data = bankMatchSchema.parse(input);
    const statement = await onStatementLine(data.statementLineId);
    const user = await financeWriter(statement.branchId);
    await withRLS(user, (tx) => matchStatementLine(tx, { ...data, actorId: user.id }));
    revalidatePath(`/finance/cash/reconciliation/${statement.id}`);
  });
}

export async function unmatchStatementLineAction(input: unknown): Promise<ActionResult> {
  return runAction(async () => {
    const data = bankUnmatchSchema.parse(input);
    const statement = await onStatementLine(data.statementLineId);
    const user = await financeWriter(statement.branchId);
    await withRLS(user, (tx) => unmatchStatementLine(tx, data.statementLineId));
    revalidatePath(`/finance/cash/reconciliation/${statement.id}`);
  });
}

export async function bankAdjustmentAction(input: unknown): Promise<ActionResult<{ number: string }>> {
  return runAction(async () => {
    const data = bankAdjustmentSchema.parse(input);
    const statement = await onStatementLine(data.statementLineId);
    const user = await financeWriter(statement.branchId);
    const entry = await withRLS(user, (tx) => createBankAdjustment(tx, { ...data, actorId: user.id }));
    revalidatePath(`/finance/cash/reconciliation/${statement.id}`);
    revalidateFinance();
    return { number: entry.number };
  });
}

export async function setStatementReconciledAction(input: unknown): Promise<ActionResult> {
  return runAction(async () => {
    const data = z.object({ statementId: uuidSchema, reconciled: z.boolean() }).parse(input);
    const branchId = await branchOf("bankStatement", data.statementId);
    const user = await financeWriter(branchId);
    await withRLS(user, (tx) => setStatementReconciled(tx, data));
    await writeAudit({ actorId: user.id, branchId, action: data.reconciled ? "bank_statement.reconcile" : "bank_statement.reopen", entityType: "BankStatement", entityId: data.statementId });
    revalidateFinance();
  });
}

export async function deleteBankStatementAction(input: unknown): Promise<ActionResult> {
  return runAction(async () => {
    const { statementId } = bankStatementIdSchema.parse(input);
    const branchId = await branchOf("bankStatement", statementId);
    const user = await financeWriter(branchId);
    await withRLS(user, (tx) => deleteBankStatement(tx, statementId));
    revalidateFinance();
  });
}
