// Runs the real A/P, A/R and cash services as an RLS user inside ONE transaction that is
// always rolled back (document counters too). Usage on the server:
//   npx tsx --conditions=react-server deploy/finance-smoke.ts admin@example.com
import "dotenv/config";
import { prisma } from "@/lib/db/prisma";
import { withRLS } from "@/lib/db/with-rls";
import { billAccountOptions, counterAccountOptions } from "@/lib/services/accounting/ap-page";
import { apAging, createBill, getBill, recordBillPayment, saveVendor, voidBillPayment } from "@/lib/services/accounting/ap.service";
import { createArAdjustment, customerCard, openInvoices } from "@/lib/services/accounting/ar.service";
import { cashAccountOptions, cashPosition, recordCashTransfer } from "@/lib/services/accounting/cash.service";
import { buildPnlView } from "@/lib/services/accounting/pnl.service";
import { createBankAdjustment, importBankStatement, reconciliationView } from "@/lib/services/accounting/reconciliation.service";
import { dateKeyInZone, DEFAULT_TIMEZONE } from "@/lib/utils/dates";
import { toRupiah } from "@/lib/utils/money";
import { arAdjustmentSchema, bankStatementImportSchema, billPaymentSchema, billSchema, cashTransferSchema, vendorSchema } from "@/lib/validations/finance-ops";

class Rollback extends Error {}

async function main() {
  const email = (process.argv[2] ?? "").toLowerCase();
  const rows = await prisma.$queryRaw<{ id: string }[]>`select id from auth.users where lower(email) = ${email}`;
  if (!rows[0]) throw new Error("no such user");
  const user = { id: rows[0].id, email };
  const today = dateKeyInZone(new Date(), DEFAULT_TIMEZONE);
  const log: string[] = [];
  const ok = (m: string) => log.push(`ok    ${m}`);

  try {
    await withRLS(user, async (tx) => {
      const branch = await tx.branch.findFirstOrThrow({ where: { isActive: true }, orderBy: { createdAt: "asc" }, select: { id: true, code: true } });
      const expense = (await billAccountOptions(tx))[0];
      const cash = await cashAccountOptions(tx);
      const bank = cash.find((c) => c.kind === "BANK")!;
      const petty = cash.find((c) => c.kind === "PETTY_CASH")!;
      ok(`setup: branch ${branch.code}, expense ${expense.label}, bank ${bank.label}, petty ${petty.label}`);

      const vendor = await saveVendor(tx, vendorSchema.parse({ code: "SMOKE-V", name: "Smoke Vendor", paymentTermDays: 14, isActive: true, defaultAccountId: expense.id }));
      ok("vendor created");

      const bill = await createBill(
        tx,
        {
          ...billSchema.parse({
            branchId: branch.id,
            vendorId: vendor.id,
            billDate: today,
            dueDate: today,
            lines: [{ accountId: expense.id, description: "Smoke rent", amount: 2_000_000 }],
            taxAmount: 0,
            approve: true,
          }),
          actorId: user.id,
        },
      );
      ok(`bill ${bill.number} created + approved`);

      const pay1 = await recordBillPayment(tx, {
        ...billPaymentSchema.parse({ branchId: branch.id, vendorId: vendor.id, paymentDate: today, paymentAccountId: bank.id, amount: 1_200_000, allocations: [{ billId: bill.id, amount: 1_200_000 }] }),
        actorId: user.id,
      });
      let b = await getBill(tx, bill.id);
      ok(`payment ${pay1.number}: bill now ${b?.status}, paid ${toRupiah(b!.amountPaid)}`);

      const pay2 = await recordBillPayment(tx, {
        ...billPaymentSchema.parse({ branchId: branch.id, vendorId: vendor.id, paymentDate: today, paymentAccountId: bank.id, amount: 800_000, allocations: [{ billId: bill.id, amount: 800_000 }] }),
        actorId: user.id,
      });
      b = await getBill(tx, bill.id);
      ok(`payment ${pay2.number}: bill now ${b?.status}`);

      await voidBillPayment(tx, { id: pay2.id, reason: "smoke void", voidOn: today, actorId: user.id });
      b = await getBill(tx, bill.id);
      ok(`void ${pay2.number}: bill back to ${b?.status}, paid ${toRupiah(b!.amountPaid)}`);

      const aging = await apAging(tx, { today });
      ok(`A/P aging total ${aging.total}`);

      // Over-allocation must be refused.
      try {
        await recordBillPayment(tx, {
          ...billPaymentSchema.parse({ branchId: branch.id, vendorId: vendor.id, paymentDate: today, paymentAccountId: bank.id, amount: 5_000_000, allocations: [{ billId: bill.id, amount: 5_000_000 }] }),
          actorId: user.id,
        });
        log.push("FAIL  over-allocation was accepted");
      } catch (e) {
        ok(`over-allocation refused: ${(e as Error).message.slice(0, 80)}`);
      }

      const open = await openInvoices(tx, { branchIds: [branch.id] });
      if (open[0]) {
        const inv = open[0];
        const adj = await createArAdjustment(tx, {
          ...arAdjustmentSchema.parse({ kind: "CREDIT_NOTE", invoiceId: inv.id, adjustmentDate: today, amount: Math.min(10_000, inv.outstanding), reason: "smoke credit" }),
          actorId: user.id,
        });
        const after = await tx.invoice.findUniqueOrThrow({ where: { id: inv.id }, select: { creditedAmount: true, status: true } });
        ok(`credit note ${adj.number} on ${inv.number}: credited ${toRupiah(after.creditedAmount)}, status ${after.status}`);
      } else {
        const g = await tx.guardian.findFirst({ where: { branchId: branch.id }, select: { id: true, fullName: true } });
        if (g) {
          const card = await customerCard(tx, { guardianId: g.id });
          ok(`no open invoices to credit; customer card for ${g.fullName}: balance ${card?.balance ?? "?"}`);
        }
      }

      const transfer = await recordCashTransfer(tx, {
        ...cashTransferSchema.parse({ branchId: branch.id, transferDate: today, fromAccountId: bank.id, toAccountId: petty.id, amount: 300_000, feeAmount: 6_500, reference: "smoke top-up" }),
        actorId: user.id,
      });
      ok(`transfer ${transfer.number} bank → petty (+fee)`);

      const bankCa = await tx.cashAccount.findFirstOrThrow({ where: { accountId: bank.id }, select: { id: true } });
      const lines = [
        { date: today, description: "TRSF KE KAS KECIL", amount: -306_500 },
        { date: today, description: `BAYAR ${bill.number}`, amount: -1_200_000 },
        { date: today, description: "BIAYA ADM", amount: -15_000 },
      ];
      const statement = await importBankStatement(tx, {
        ...bankStatementImportSchema.parse({
          cashAccountId: bankCa.id,
          branchId: branch.id,
          periodStart: today,
          periodEnd: today,
          openingBalance: 10_000_000,
          closingBalance: 10_000_000 - 1_521_500,
          lines,
        }),
        actorId: user.id,
      });
      ok(`statement imported: ${statement.matched}/3 auto-matched, statement check ${statement.difference}`);

      const view0 = await reconciliationView(tx, statement.id);
      const fee = view0.lines.find((l) => !l.matched);
      const charges = (await counterAccountOptions(tx)).find((a) => a.label.startsWith("6-2200"));
      if (fee && charges) {
        const entry = await createBankAdjustment(tx, { statementLineId: fee.id, counterAccountId: charges.id, memo: "smoke admin fee", actorId: user.id });
        ok(`bank fee booked as ${entry.number}`);
      }
      const view = await reconciliationView(tx, statement.id);
      ok(`reconciliation: ${view.lines.filter((l) => l.matched).length}/${view.lines.length} matched, GL ${view.glBalanceAtEnd}, difference ${view.summary.difference}`);

      const pos = await cashPosition(tx, { asOf: today });
      ok(`cash position: ${pos.map((p) => `${p.account.code}=${p.balance}`).join(", ")}`);

      const tb = await tx.journalLine.aggregate({ where: { journalEntry: { status: { in: ["POSTED", "REVERSED"] } } }, _sum: { debit: true, credit: true } });
      const diff = toRupiah(tb._sum.debit) - toRupiah(tb._sum.credit);
      log.push(`${diff === 0 ? "ok   " : "FAIL "} trial balance debit − credit = ${diff}`);

      const branches = await tx.branch.findMany({ where: { isActive: true }, select: { id: true, name: true } });
      for (const view of ["single", "compare", "monthly", "branch"] as const) {
        const p = await buildPnlView(tx, { view, from: `${today.slice(0, 7)}-01`, to: today, year: Number(today.slice(0, 4)), branchIds: undefined, branches });
        ok(`P&L ${view}: ${p.table.columns.length} column(s), ${p.table.rows.length} row(s)`);
      }

      throw new Rollback();
    });
  } catch (e) {
    if (!(e instanceof Rollback)) {
      log.push(`FAIL  ${(e as Error).message}`);
      console.log(log.join("\n"));
      process.exitCode = 1;
      return;
    }
  } finally {
    await prisma.$disconnect();
  }
  console.log(log.join("\n"));
  console.log("rolled back — nothing saved");
}

void main();
