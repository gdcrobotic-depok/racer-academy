/** Mirrors Prisma's NotificationEvent / NotificationChannel enums (client-safe). */
export type NotificationEventValue =
  | "TRIAL_BOOKED"
  | "TRIAL_REMINDER_24H"
  | "TRIAL_REMINDER_2H"
  | "TRIAL_FOLLOW_UP"
  | "ENROLLMENT_WELCOME"
  | "CLASS_REMINDER"
  | "STUDENT_ABSENT"
  | "BADGE_AWARDED"
  | "INVOICE_ISSUED"
  | "INVOICE_DUE_SOON"
  | "INVOICE_OVERDUE"
  | "PAYMENT_RECEIVED";

export type NotificationChannelValue = "WHATSAPP" | "EMAIL" | "SMS";

export type TemplateVars = Record<string, string>;

export interface EnqueueInput {
  event: NotificationEventValue;
  channel: NotificationChannelValue;
  /** E.164 phone or email address. */
  recipient: string;
  payload: TemplateVars;
  /** Unique per logical message; re-enqueueing the same key is a no-op. */
  dedupeKey: string;
  branchId: string;
  scheduledAt?: Date;
  entityType?: string;
  entityId?: string;
}

/** Provider failure. `permanent` failures (bad number, rejected template) are not retried. */
export class DeliveryError extends Error {
  constructor(
    message: string,
    public readonly permanent: boolean,
  ) {
    super(message);
    this.name = "DeliveryError";
  }
}
