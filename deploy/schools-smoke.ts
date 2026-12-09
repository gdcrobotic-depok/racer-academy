// End-to-end school programme flow as an RLS user, in ONE transaction that is always
// rolled back. Usage: npx tsx --conditions=react-server deploy/schools-smoke.ts admin@example.com
import "dotenv/config";
import { prisma } from "@/lib/db/prisma";
import { withRLS } from "@/lib/db/with-rls";
import { buildContractPdf, buildSchoolInvoicePdf } from "@/lib/pdf/school-pdf";
import { cashAccountOptions } from "@/lib/services/accounting/cash.service";
import { postJournal } from "@/lib/services/accounting/journal.service";
import { schoolInvoicePosting, schoolPaymentPosting } from "@/lib/services/accounting/posting-rules";
import { activateContract, addRoster, endContract, getContract, saveContract } from "@/lib/services/schools/contract.service";
import { generateContractInvoices, getSchoolInvoice, recordSchoolPayment, schoolArAging, voidSchoolPayment } from "@/lib/services/schools/school-billing.service";
import { schoolDashboard } from "@/lib/services/schools/school-dashboard.service";
import { monthStart } from "@/lib/services/schools/school-math";
import { getSchool, logSchoolActivity, moveDealStage, recordDemoResult, saveDeal, saveDemo, saveSchool, saveSchoolContact } from "@/lib/services/schools/school.service";
import { addDaysToKey, dateKeyInZone, DEFAULT_TIMEZONE } from "@/lib/utils/dates";
import { toRupiah } from "@/lib/utils/money";
import { contractSchema, dealSchema, demoSchema, schoolContactSchema, schoolPaymentSchema, schoolSchema } from "@/lib/validations/schools";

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
      const teacher = await tx.teacherProfile.findFirst({ where: { isActive: true, user: { roles: { some: { role: "TEACHER", branchId: branch.id } } } }, select: { id: true } });
      const course = await tx.course.findFirstOrThrow({ where: { isActive: true }, select: { id: true, name: true } });
      if (!teacher) throw new Error(`no teacher assigned to ${branch.code}`);

      const school = await saveSchool(tx, schoolSchema.parse({ branchId: branch.id, name: "SD Smoke Test Nusantara", level: "SD", city: "Depok", studentPopulation: 600 }), user.id);
      ok(`school ${school.code}`);
      await saveSchoolContact(tx, schoolContactSchema.parse({ schoolId: school.id, fullName: "Ibu Rina", position: "Wakasek Kesiswaan", phone: "+628123456789", isPrimary: true, isBilling: false }));
      await saveSchoolContact(tx, schoolContactSchema.parse({ schoolId: school.id, fullName: "Pak Budi", position: "Bendahara", isPrimary: false, isBilling: true }));
      ok("contacts (main + billing)");

      const deal = await saveDeal(tx, dealSchema.parse({ schoolId: school.id, title: "Ekskul Robotik 2026/2027", courseId: course.id, expectedStudents: 20, expectedValue: 18_000_000, nextStep: "Telepon Ibu Rina", nextFollowUpOn: addDaysToKey(today, 3) }), user.id);
      await logSchoolActivity(tx, { schoolId: school.id, dealId: deal.id, type: "CALL", summary: "Tertarik, minta demo", actorId: user.id });
      let d = await tx.schoolDeal.findUniqueOrThrow({ where: { id: deal.id }, select: { stage: true } });
      ok(`deal opened; after a call the stage is ${d.stage}`);

      const demo = await saveDemo(tx, demoSchema.parse({ schoolId: school.id, dealId: deal.id, date: addDaysToKey(today, 400), time: "06:00", durationMinutes: 60, teacherId: teacher.id, audience: "Kelas 4-6", expectedParticipants: 30 }), user.id);
      d = await tx.schoolDeal.findUniqueOrThrow({ where: { id: deal.id }, select: { stage: true } });
      ok(`demo scheduled; stage ${d.stage}`);
      await recordDemoResult(tx, { demoId: demo.id, status: "DONE", outcome: "INTERESTED", actualParticipants: 28, feedback: "Anak-anak antusias", actorId: user.id });
      d = await tx.schoolDeal.findUniqueOrThrow({ where: { id: deal.id }, select: { stage: true } });
      ok(`demo held; stage ${d.stage}`);

      // Contract from the 1st of this month for 5 months, per pupil, so this month is billable today.
      const start = monthStart(today);
      const contract = await saveContract(
        tx,
        contractSchema.parse({
          schoolId: school.id,
          dealId: deal.id,
          courseId: course.id,
          teacherId: teacher.id,
          title: "Ekstrakurikuler Robotik",
          academicYear: "2026/2027",
          termLabel: "Semester",
          startDate: start,
          endDate: addDaysToKey(start, 150),
          pricingModel: "PER_STUDENT_MONTHLY",
          pricePerStudent: 150_000,
          minBilledStudents: 5,
          flatFee: 0,
          installments: 1,
          taxPercent: 11,
          paymentTermDays: 14,
          maxStudents: 25,
          weeklySchedule: [{ dayOfWeek: 6, startTime: "05:00", endTime: "06:00" }],
          location: "Lab komputer",
        }),
        user.id,
      );
      d = await tx.schoolDeal.findUniqueOrThrow({ where: { id: deal.id }, select: { stage: true } });
      ok(`contract ${contract.number} drafted; stage ${d.stage}`);

      const act = await activateContract(tx, { contractId: contract.id, signedAt: today, signedByName: "Kepala Sekolah", actorId: user.id });
      d = await tx.schoolDeal.findUniqueOrThrow({ where: { id: deal.id }, select: { stage: true } });
      ok(`activated: class ${act.batchCode}, ${act.created} sessions, ${act.conflicts.length} skipped; stage ${d.stage}`);

      const roster = await addRoster(tx, { contractId: contract.id, startDate: start, students: [{ fullName: "Smoke Aisyah", gradeLevel: "4A" }, { fullName: "Smoke Bima", gradeLevel: "5B" }, { fullName: "smoke aisyah" }] });
      ok(`roster: ${roster.created} new, ${roster.enrolled} enrolled (duplicate line ignored)`);
      const again = await addRoster(tx, { contractId: contract.id, startDate: start, students: [{ fullName: "Smoke Bima" }] });
      ok(`re-import: ${again.already} already on roster`);

      const billed = await generateContractInvoices(tx, { contractId: contract.id, actorId: user.id });
      const twice = await generateContractInvoices(tx, { contractId: contract.id, actorId: user.id });
      ok(`invoices: ${billed.created.join(", ") || "none"}; second run created ${twice.created.length}`);
      const inv = await tx.schoolInvoice.findFirstOrThrow({ where: { contractId: contract.id }, select: { id: true, number: true, subtotal: true, taxAmount: true, total: true, lines: { select: { description: true } } } });
      ok(`${inv.number}: subtotal ${toRupiah(inv.subtotal)} + PPN ${toRupiah(inv.taxAmount)} = ${toRupiah(inv.total)} — "${inv.lines[0]?.description}"`);

      const bank = (await cashAccountOptions(tx)).find((a) => a.kind === "BANK")!;
      const pph = Math.round(toRupiah(inv.subtotal) * 0.02);
      const pay = await recordSchoolPayment(tx, {
        ...schoolPaymentSchema.parse({ invoiceId: inv.id, paymentDate: today, amount: toRupiah(inv.total) - pph, withholdingAmount: pph, depositAccountId: bank.id, reference: "smoke" }),
        actorId: user.id,
      });
      let after = await tx.schoolInvoice.findUniqueOrThrow({ where: { id: inv.id }, select: { status: true, amountPaid: true } });
      ok(`payment ${pay.number} (PPh 23 ${pph}): invoice ${after.status}`);

      // The ledger projector posts these on the service connection; post here to prove the accounts resolve and balance.
      const je1 = await postJournal(tx, { branchId: branch.id, entryDate: today, description: "smoke school invoice", sourceType: "SCHOOL_INVOICE", lines: schoolInvoicePosting({ subtotal: toRupiah(inv.subtotal), tax: toRupiah(inv.taxAmount) }), schoolInvoiceId: inv.id, createdById: null, mode: "system" });
      const je2 = await postJournal(tx, { branchId: branch.id, entryDate: today, description: "smoke school payment", sourceType: "SCHOOL_PAYMENT", lines: schoolPaymentPosting({ depositAccountId: bank.id, amount: toRupiah(inv.total) - pph, withholding: pph }), schoolPaymentId: pay.id, createdById: null, mode: "system" });
      ok(`journals ${je1.number}, ${je2.number}`);

      await voidSchoolPayment(tx, { id: pay.id, reason: "smoke void" });
      after = await tx.schoolInvoice.findUniqueOrThrow({ where: { id: inv.id }, select: { status: true, amountPaid: true } });
      ok(`payment voided: invoice back to ${after.status}, settled ${toRupiah(after.amountPaid)}`);

      const aging = await schoolArAging(tx, { today });
      ok(`school A/R aging total ${aging.total}`);

      const view = await getContract(tx, contract.id);
      const dash = await schoolDashboard(tx, { from: `${today.slice(0, 4)}-01-01`, to: today, today });
      ok(`contract view: ${view?.batch?.enrollments.length} pupils, ${view?.batch?.sessions.length} sessions; dashboard: ${dash.delivery.activeContracts} active, pipeline ${dash.pipeline.openCount} open, invoiced ${dash.revenue.invoiced}`);

      const invDoc = await getSchoolInvoice(tx, inv.id);
      const pdf1 = buildSchoolInvoicePdf(invDoc!);
      const pdf2 = buildContractPdf(view!);
      ok(`PDFs: invoice ${pdf1.byteLength} bytes, contract ${pdf2.byteLength} bytes`);

      const s = await getSchool(tx, school.id);
      ok(`school timeline: ${s?.activities.length} activities`);

      await moveDealStage(tx, { dealId: deal.id, stage: "WON", actorId: user.id });
      await endContract(tx, { contractId: contract.id, kind: "terminate", reason: "smoke", actorId: user.id });
      const left = await tx.classSession.count({ where: { batchId: act.batchId, status: "SCHEDULED", startsAt: { gt: new Date() } } });
      ok(`terminated: ${left} future sessions left scheduled`);

      const tb = await tx.journalLine.aggregate({ where: { journalEntry: { status: { in: ["POSTED", "REVERSED"] } } }, _sum: { debit: true, credit: true } });
      const diff = toRupiah(tb._sum.debit) - toRupiah(tb._sum.credit);
      log.push(`${diff === 0 ? "ok   " : "FAIL "} trial balance debit − credit = ${diff}`);
      throw new Rollback();
    });
  } catch (e) {
    if (!(e instanceof Rollback)) {
      log.push(`FAIL  ${(e as Error).message}`);
      console.log(log.join("\n"));
      process.exitCode = 1;
      await prisma.$disconnect();
      return;
    }
  }
  await prisma.$disconnect();
  console.log(log.join("\n"));
  console.log("rolled back — nothing saved");
}

void main();
