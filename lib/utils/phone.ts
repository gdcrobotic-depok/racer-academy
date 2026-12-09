import { parsePhoneNumberFromString } from "libphonenumber-js";

/** Accepts 0812…, 62812…, +62 812-… etc. Indonesia is the default region. */
export function isValidPhone(value: string): boolean {
  const phone = parsePhoneNumberFromString(value, "ID");
  return Boolean(phone?.isValid());
}

/** Normalises to E.164 (+6281234567890). Throws on invalid input — validate first. */
export function toE164(value: string): string {
  const phone = parsePhoneNumberFromString(value, "ID");
  if (!phone?.isValid()) throw new Error("Invalid phone number");
  return phone.number;
}

/** wa.me link for staff quick-contact buttons. */
export function whatsappLink(e164: string, text?: string): string {
  const base = `https://wa.me/${e164.replace(/^\+/, "")}`;
  return text ? `${base}?text=${encodeURIComponent(text)}` : base;
}
