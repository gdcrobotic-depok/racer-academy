import type { BadgeVariant } from "@/components/ui/badge";

export const REGISTRATION_STATUSES = ["PENDING_PAYMENT", "WAITING_VERIFICATION", "PAID", "CANCELLED"] as const;
export type RegistrationStatusValue = (typeof REGISTRATION_STATUSES)[number];

export const REGISTRATION_STATUS_LABEL: Record<RegistrationStatusValue, string> = {
  PENDING_PAYMENT: "Menunggu pembayaran",
  WAITING_VERIFICATION: "Menunggu verifikasi",
  PAID: "Lunas",
  CANCELLED: "Dibatalkan",
};

export const REGISTRATION_STATUS_VARIANT: Record<RegistrationStatusValue, BadgeVariant> = {
  PENDING_PAYMENT: "warning",
  WAITING_VERIFICATION: "info",
  PAID: "success",
  CANCELLED: "secondary",
};

export const PROOF_STATUS_LABEL: Record<string, string> = {
  PENDING: "Menunggu verifikasi",
  APPROVED: "Diterima",
  REJECTED: "Ditolak",
};

/** Batches a parent may join: not finished, not a school-contract class. */
export const REGISTRABLE_BATCH_STATUSES = ["PLANNED", "OPEN", "ONGOING"] as const;

export const PROOF_MAX_BYTES = 5 * 1024 * 1024;
