// Runs the real registration services against the database inside transactions that are
// always rolled back (no rows, WhatsApp jobs or ledger postings survive). Usage on the server:
//   npx tsx --conditions=react-server deploy/registration-smoke.ts
import "dotenv/config";
import { prisma, type Db } from "@/lib/db/prisma";
import { withRLS } from "@/lib/db/with-rls";
import { recordManualPayment } from "@/lib/services/billing/payment.service";
import {
  addTransferProof,
  approveTransferProof,
  cancelRegistration,
  createRegistration,
  getPublicRegistration,
  listRegistrableClasses,
  lockRegistrationForProof,
  rejectTransferProof,
} from "@/lib/services/registration/registration.service";
import { dateKeyInZone, DEFAULT_TIMEZONE } from "@/lib/utils/dates";
import { toRupiah } from "@/lib/utils/money";

class Rollback extends Error {}
const log: string[] = [];
const ok = (m: string) => log.push(`ok    ${m}`);
function check(cond: unknown, m: string): asserts cond {
  if (!cond) throw new Error(`FAIL  ${m}`);
  ok(m);
}

async function newRegistration(tx: Db, suffix: string) {
  const classes = await listRegistrableClasses(tx);
  const cls = classes[0];
  if (!cls) throw new Error("no registrable class in the database");
  const plan = cls.plans[0]!;
  const reg = await createRegistration(tx, {
    branchId: cls.branchId,
    parentName: `TEST CLAUDE Parent ${suffix}`,
    parentPhone: "+6281100000000",
    childName: `TEST CLAUDE Child ${suffix}`,
    childAge: cls.minAge,
    batchId: cls.batchId,
    planId: plan.id,
  });
  return { reg, cls, plan };
}

async function main() {
  const today = dateKeyInZone(new Date(), DEFAULT_TIMEZONE);
  const admin = await prisma.$queryRaw<{ id: string; email: string | null }[]>`
    select u.id, u.email from auth.users u join public.user_roles r on r.user_id = u.id
     where r.role = 'SUPER_ADMIN' order by u.created_at limit 1`;
  if (!admin[0]) throw new Error("no super admin");
  const actor = admin[0];

  // ── A: create → proof → reject → proof → approve; second one cancelled ──────
  try {
    await prisma.$transaction(
      async (tx) => {
        const classes = await listRegistrableClasses(tx);
        check(classes.length > 0, `${classes.length} registrable classes, first: ${classes[0]?.courseName} / ${classes[0]?.plans.length} plans`);

        const { reg, cls, plan } = await newRegistration(tx, "A");
        const r = await tx.registration.findUniqueOrThrow({
          where: { id: reg.id },
          select: { status: true, student: { select: { status: true } }, enrollment: { select: { status: true } }, invoice: { select: { status: true, total: true, items: { select: { type: true } } } } },
        });
        check(r.status === "PENDING_PAYMENT", "registration PENDING_PAYMENT");
        check(r.student.status === "INACTIVE", "student INACTIVE until paid");
        check(r.enrollment.status === "ACTIVE", "enrolment ACTIVE (seat held)");
        check(r.invoice.status === "PENDING", `invoice ${reg.invoiceNumber} PENDING`);
        const expected = plan.price + plan.registrationFee;
        check(toRupiah(r.invoice.total) === expected, `invoice total ${toRupiah(r.invoice.total)} = plan ${plan.price} + reg fee ${plan.registrationFee}`);
        const after = await listRegistrableClasses(tx, { batchId: cls.batchId });
        check((after[0]?.seatsLeft ?? 0) === cls.seatsLeft - 1, "seat count dropped by one");

        const pub = await getPublicRegistration(tx, reg.publicToken);
        check(pub?.invoice.number === reg.invoiceNumber, "public page loads by token");

        const lock1 = await lockRegistrationForProof(tx, reg.publicToken);
        check(lock1.outstanding === expected, "proof amount = outstanding");
        await addTransferProof(tx, { registrationId: lock1.id, amount: lock1.outstanding, payerName: "TEST CLAUDE", bankName: "BCA", transferredOn: today, fileName: "00000000-0000-0000-0000-000000000000.png", mimeType: "image/png" });
        check((await tx.registration.findUniqueOrThrow({ where: { id: reg.id } })).status === "WAITING_VERIFICATION", "proof → WAITING_VERIFICATION");
        let blocked = false;
        try {
          await lockRegistrationForProof(tx, reg.publicToken);
        } catch {
          blocked = true;
        }
        check(blocked, "second upload blocked while one is pending");

        const proof1 = await tx.registrationTransferProof.findFirstOrThrow({ where: { registrationId: reg.id, status: "PENDING" } });
        await rejectTransferProof(tx, proof1.id, "nominal kurang", actor.id);
        check((await tx.registration.findUniqueOrThrow({ where: { id: reg.id } })).status === "PENDING_PAYMENT", "reject → back to PENDING_PAYMENT");

        const lock2 = await lockRegistrationForProof(tx, reg.publicToken);
        await addTransferProof(tx, { registrationId: lock2.id, amount: lock2.outstanding, payerName: "TEST CLAUDE", bankName: "BCA", transferredOn: today, fileName: "00000000-0000-0000-0000-000000000001.png", mimeType: "image/png" });
        const proof2 = await tx.registrationTransferProof.findFirstOrThrow({ where: { registrationId: reg.id, status: "PENDING" } });
        await approveTransferProof(tx, proof2.id, actor.id);
        const paid = await tx.registration.findUniqueOrThrow({
          where: { id: reg.id },
          select: { status: true, paidAt: true, student: { select: { status: true } }, invoice: { select: { status: true } } },
        });
        check(paid.status === "PAID" && paid.paidAt, "approve → registration PAID");
        check(paid.invoice.status === "PAID", "approve → invoice PAID");
        check(paid.student.status === "ACTIVE", "approve → student ACTIVE");
        const pay = await tx.registrationTransferProof.findUniqueOrThrow({ where: { id: proof2.id }, select: { status: true, payment: { select: { provider: true, method: true, status: true } } } });
        check(pay.status === "APPROVED" && pay.payment?.provider === "MANUAL" && pay.payment.method === "BANK_TRANSFER", "proof APPROVED with a MANUAL bank-transfer payment");

        const b = await newRegistration(tx, "B");
        await cancelRegistration(tx, { registrationId: b.reg.id, reason: "smoke test", actorId: actor.id });
        const c = await tx.registration.findUniqueOrThrow({ where: { id: b.reg.id }, select: { status: true, invoice: { select: { status: true } }, enrollment: { select: { status: true } } } });
        check(c.status === "CANCELLED" && c.invoice.status === "VOID" && c.enrollment.status === "WITHDRAWN", "cancel → CANCELLED, invoice VOID, enrolment WITHDRAWN");

        throw new Rollback();
      },
      { timeout: 60_000 },
    );
  } catch (e) {
    if (!(e instanceof Rollback)) throw e;
    ok("A rolled back");
  }

  // ── B: a staff manual payment under RLS (finance path) fires the paid hook ──
  try {
    await withRLS({ id: actor.id, email: actor.email }, async (tx) => {
      // The public action creates registrations on the service connection; staff only pay.
      await tx.$executeRawUnsafe("reset role");
      const { reg } = await newRegistration(tx, "C");
      await tx.$executeRawUnsafe("set local role authenticated");
      const inv = await tx.invoice.findUniqueOrThrow({ where: { id: reg.invoiceId }, select: { total: true } });
      await recordManualPayment(tx, { invoiceId: reg.invoiceId, amount: toRupiah(inv.total), method: "CASH", paidOn: today, receivedById: actor.id });
      const r = await tx.registration.findUniqueOrThrow({ where: { id: reg.id }, select: { status: true, student: { select: { status: true } } } });
      check(r.status === "PAID" && r.student.status === "ACTIVE", "manual payment under RLS → registration PAID, student ACTIVE");
      throw new Rollback();
    });
  } catch (e) {
    if (!(e instanceof Rollback)) throw e;
    ok("B rolled back");
  }

  const left = await prisma.registration.count({ where: { childName: { startsWith: "TEST CLAUDE" } } });
  check(left === 0, "no test rows left");
}

main()
  .then(() => console.log(log.join("\n") + "\nSMOKE_OK"))
  .catch((e) => {
    console.log(log.join("\n"));
    console.error(e instanceof Error ? e.message : e);
    console.log("SMOKE_FAIL");
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
