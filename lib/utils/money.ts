/**
 * Money helpers (client-safe). Amounts are whole rupiah: the DB stores Decimal(18,2),
 * services convert at the boundary with `toRupiah` and compute with integers.
 */

const idr = new Intl.NumberFormat("id-ID", { style: "currency", currency: "IDR", maximumFractionDigits: 0 });

export function formatIDR(amount: number | string): string {
  return idr.format(Number(amount));
}

/** Prisma Decimal | number | string → whole rupiah number. */
export function toRupiah(value: { toString(): string } | number | string | null | undefined): number {
  if (value === null || value === undefined) return 0;
  return Math.round(Number(value.toString()));
}
