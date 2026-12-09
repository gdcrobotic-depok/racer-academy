import { randomBytes } from "node:crypto";
import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "../../../lib/generated/prisma/client";
import type { SeedState } from "./state";

/**
 * Direct database access for arranging data and asserting side effects the UI does
 * not show (queued WhatsApp jobs, attendance method, ledger rows). Service connection.
 */
export function createDb() {
  const url = process.env.E2E_DATABASE_URL;
  if (!url) throw new Error("E2E_DATABASE_URL is not set (resolveSupabaseEnv runs in playwright.config.ts)");
  return new PrismaClient({ adapter: new PrismaPg({ connectionString: url }) });
}

export type Db = ReturnType<typeof createDb>;

export const uniquePhone = () => `0812${String(Date.now()).slice(-8)}`;
export const uniqueName = (prefix: string) => `${prefix} ${randomBytes(3).toString("hex")}`;

export async function createLead(db: Db, state: SeedState, childName = uniqueName("Pipeline")) {
  return db.lead.create({
    data: {
      branchId: state.branchId,
      parentName: "Bapak Uji",
      parentPhone: `+62812${String(Date.now()).slice(-8)}`,
      childName,
      childAge: 9,
      consentAt: new Date(),
    },
    select: { id: true, childName: true },
  });
}

/** An issued invoice with a known public pay token. */
export async function createInvoice(db: Db, state: SeedState, amount: number) {
  const token = randomBytes(32).toString("hex");
  const today = new Date();
  const issueDate = new Date(Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), today.getUTCDate()));
  const number = `INV/E2E/${issueDate.toISOString().slice(0, 7).replace("-", "")}/${String(Date.now()).slice(-6)}`;
  const invoice = await db.invoice.create({
    data: {
      number,
      branchId: state.branchId,
      guardianId: state.guardianId,
      studentId: state.studentId,
      status: "PENDING",
      issueDate,
      dueDate: new Date(issueDate.getTime() + 7 * 86_400_000),
      subtotal: amount,
      total: amount,
      publicToken: token,
      sentAt: new Date(),
      items: {
        create: { type: "EVENT_FEE", description: "Biaya kompetisi robot", quantity: 1, unitPrice: amount, discount: 0, amount },
      },
    },
    select: { id: true, number: true },
  });
  return { ...invoice, token };
}

/**
 * A class session starting in 5 minutes (inside the start window). Earlier open
 * sessions of the teacher are cancelled first so retries never hit the
 * no-double-booking exclusion constraint.
 */
export async function createSessionSoon(db: Db, state: SeedState) {
  await db.classSession.updateMany({
    where: { teacherId: state.teacherId, status: { in: ["SCHEDULED", "IN_PROGRESS"] } },
    data: { status: "CANCELLED", cancelReason: "E2E cleanup" },
  });
  const last = await db.classSession.aggregate({ where: { batchId: state.batchId }, _max: { sessionNumber: true } });
  const startsAt = new Date(Date.now() + 5 * 60_000);
  return db.classSession.create({
    data: {
      batchId: state.batchId,
      branchId: state.branchId,
      roomId: state.roomId,
      teacherId: state.teacherId,
      sessionNumber: (last._max.sessionNumber ?? 0) + 1,
      startsAt,
      endsAt: new Date(startsAt.getTime() + 60 * 60_000),
    },
    select: { id: true },
  });
}
