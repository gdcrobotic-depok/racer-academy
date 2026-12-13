import "server-only";
import type { Db } from "@/lib/db/prisma";

/**
 * Called by the payment service when an invoice becomes PAID (gateway webhook or a
 * manual payment). Marks the registration paid, activates the student and closes any
 * proof still waiting (staff refund if needed).
 *
 * Runs as the SQL function private.mark_registration_paid (security definer, see
 * prisma/sql/18_registrations.sql) because the caller may be a finance user under RLS
 * who cannot write students. The function only acts when the invoice really is PAID.
 * Kept apart from registration.service so payment.service imports it without a cycle.
 */
export async function markRegistrationPaidForInvoice(tx: Db, invoiceId: string, paidAt: Date) {
  await tx.$queryRaw`select private.mark_registration_paid(${invoiceId}::uuid, ${paidAt}::timestamptz)`;
}
