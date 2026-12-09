"use server";

import { revalidatePath } from "next/cache";
import { assertPermission, requireUser } from "@/lib/auth/guards";
import { branchScope, hasPermission } from "@/lib/auth/permissions";
import { withRLS } from "@/lib/db/with-rls";
import { REVERSIBLE_SOURCES } from "@/lib/constants/finance";
import { changeExpenseStatus, createExpense } from "@/lib/services/accounting/expense.service";
import { postJournal, reverseJournal } from "@/lib/services/accounting/journal.service";
import { postExpense, postPendingLedger } from "@/lib/services/accounting/ledger-sync.service";
import { changePeriodStatus, ensureYearPeriods } from "@/lib/services/accounting/period.service";
import { gatewayPayoutPosting } from "@/lib/services/accounting/posting-rules";
import { runAction, type ActionResult } from "@/lib/utils/action-result";
import { writeAudit } from "@/lib/utils/audit";
import { Errors } from "@/lib/utils/errors";
import { enforceRateLimit } from "@/lib/utils/rate-limit";
import {
  accountSchema,
  expenseActionSchema,
  expenseSchema,
  gatewayPayoutSchema,
  manualJournalSchema,
  periodActionSchema,
  reverseJournalSchema,
} from "@/lib/validations/finance";

/**
 * Finance-only actions (finance:write = FINANCE, SUPER_ADMIN). Manual postings run
 * under RLS (journal policies are finance-only); projection posting runs as a system job.
 */

function revalidateFinance() {
  revalidatePath("/finance", "layout");
}

export async function postManualJournalAction(input: unknown): Promise<ActionResult<{ entryId: string; number: string }>> {
  return runAction(async () => {
    const user = await requireUser();
    const data = manualJournalSchema.parse(input);
    assertPermission(user, "finance:write", data.branchId);

    const entry = await withRLS(user, (tx) =>
      postJournal(tx, {
        branchId: data.branchId,
        entryDate: data.entryDate,
        description: data.description,
        sourceType: data.sourceType,
        lines: data.lines.map((l) => ({ account: { accountId: l.accountId }, debit: l.debit, credit: l.credit, memo: l.memo })),
        createdById: user.id,
        mode: "manual",
      }),
    );
    await writeAudit({ actorId: user.id, branchId: data.branchId, action: "journal.post", entityType: "JournalEntry", entityId: entry.id });
    revalidateFinance();
    return { entryId: entry.id, number: entry.number };
  });
}

export async function reverseJournalAction(input: unknown): Promise<ActionResult<{ entryId: string; number: string }>> {
  return runAction(async () => {
    const user = await requireUser();
    const data = reverseJournalSchema.parse(input);

    const result = await withRLS(user, async (tx) => {
      const entry = await tx.journalEntry.findUnique({ where: { id: data.entryId }, select: { branchId: true, sourceType: true } });
      if (!entry) throw Errors.notFound("Journal entry");
      assertPermission(user, "finance:write", entry.branchId);
      if (!(REVERSIBLE_SOURCES as readonly string[]).includes(entry.sourceType)) {
        throw Errors.conflict("System entries are corrected through their document (void the invoice, refund the payment, void the expense).");
      }
      const reversal = await reverseJournal(tx, { ...data, actorId: user.id, mode: "manual" });
      return { ...reversal, branchId: entry.branchId };
    });
    await writeAudit({
      actorId: user.id,
      branchId: result.branchId,
      action: "journal.reverse",
      entityType: "JournalEntry",
      entityId: data.entryId,
      after: { reversal: result.number, reason: data.reason },
    });
    revalidateFinance();
    return { entryId: result.id, number: result.number };
  });
}

export async function recordGatewayPayoutAction(input: unknown): Promise<ActionResult<{ number: string }>> {
  return runAction(async () => {
    const user = await requireUser();
    const data = gatewayPayoutSchema.parse(input);
    assertPermission(user, "finance:write", data.branchId);

    const entry = await withRLS(user, async (tx) => {
      const bank = await tx.account.findUnique({ where: { id: data.bankAccountId }, select: { cashFlowCategory: true, systemKey: true } });
      if (!bank || bank.cashFlowCategory !== "CASH_EQUIVALENT" || bank.systemKey === "GATEWAY_CLEARING") {
        throw Errors.validation("Choose the bank account that received the settlement", { bankAccountId: ["Not a bank account"] });
      }
      return postJournal(tx, {
        branchId: data.branchId,
        entryDate: data.payoutDate,
        description: `Gateway settlement${data.reference ? ` ${data.reference}` : ""}`,
        sourceType: "GATEWAY_PAYOUT",
        lines: gatewayPayoutPosting({ gross: data.grossAmount, fee: data.feeAmount, bankAccountId: data.bankAccountId }),
        createdById: user.id,
        mode: "manual",
      });
    });
    revalidateFinance();
    return { number: entry.number };
  });
}

// ── Expenses ────────────────────────────────────────────────────────────────────

export async function createExpenseAction(input: unknown): Promise<ActionResult> {
  return runAction(async () => {
    const user = await requireUser();
    const data = expenseSchema.parse(input);
    assertPermission(user, "finance:write", data.branchId);

    const { id } = await withRLS(user, (tx) => createExpense(tx, { ...data, actorId: user.id }));
    await postExpense(id); // post the accrual / payment now; the cron retries on failure
    revalidateFinance();
  });
}

export async function changeExpenseStatusAction(input: unknown): Promise<ActionResult> {
  return runAction(async () => {
    const user = await requireUser();
    const data = expenseActionSchema.parse(input);

    await withRLS(user, async (tx) => {
      const e = await tx.expense.findUnique({ where: { id: data.expenseId }, select: { branchId: true } });
      if (!e) throw Errors.notFound("Expense");
      assertPermission(user, "finance:write", e.branchId);
      await changeExpenseStatus(tx, { ...data, actorId: user.id });
    });
    await postExpense(data.expenseId);
    revalidateFinance();
  });
}

// ── Periods & accounts ──────────────────────────────────────────────────────────

export async function ensureYearAction(year: number): Promise<ActionResult> {
  return runAction(async () => {
    const user = await requireUser();
    if (!hasPermission(user.roles, "finance:write") || !Number.isInteger(year) || year < 2000 || year > 2100) throw Errors.forbidden();
    await withRLS(user, (tx) => ensureYearPeriods(tx, year));
    revalidateFinance();
  });
}

export async function changePeriodStatusAction(input: unknown): Promise<ActionResult> {
  return runAction(async () => {
    const user = await requireUser();
    const data = periodActionSchema.parse(input);
    // Periods are global, so they need global finance rights.
    if (!branchScope(user.roles, "finance:write").all) throw Errors.forbidden("Only global finance can close periods.");
    const isSuperAdmin = user.roles.some((r) => r.role === "SUPER_ADMIN");

    await withRLS(user, (tx) => changePeriodStatus(tx, { ...data, actorId: user.id, isSuperAdmin }));
    await writeAudit({ actorId: user.id, action: `period.${data.action}`, entityType: "FiscalPeriod", entityId: data.periodId });
    revalidateFinance();
  });
}

export async function createAccountAction(input: unknown): Promise<ActionResult> {
  return runAction(async () => {
    const user = await requireUser();
    const data = accountSchema.parse(input);
    if (!branchScope(user.roles, "finance:write").all) throw Errors.forbidden("Only global finance can change the chart of accounts.");

    await withRLS(user, async (tx) => {
      if (data.parentId) {
        const parent = await tx.account.findUnique({ where: { id: data.parentId }, select: { type: true } });
        if (!parent || parent.type !== data.type) throw Errors.validation("Parent must be the same account type", { parentId: ["Wrong type"] });
      }
      await tx.account.create({
        data: {
          code: data.code,
          name: data.name,
          type: data.type,
          subtype: data.subtype,
          normalBalance: data.normalBalance,
          cashFlowCategory: data.cashFlowCategory || null,
          parentId: data.parentId ?? null,
        },
      });
    });
    revalidateFinance();
  });
}

// ── Ledger projection ───────────────────────────────────────────────────────────

export async function syncLedgerAction(): Promise<ActionResult<Awaited<ReturnType<typeof postPendingLedger>>>> {
  return runAction(async () => {
    const user = await requireUser();
    if (!hasPermission(user.roles, "finance:write")) throw Errors.forbidden();
    await enforceRateLimit(`ledger-sync:${user.id}`, 6, 600);
    const result = await postPendingLedger({ limit: 1000 });
    revalidateFinance();
    return result;
  });
}
