/**
 * Readable temporary passwords for admin-created accounts (client-safe).
 * No look-alike characters (0/O, 1/l/I), always letters and digits, 12 characters.
 */
const LETTERS = "abcdefghijkmnpqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ";
const DIGITS = "23456789";

export function generatePassword(length = 12): string {
  const all = LETTERS + DIGITS;
  const random = new Uint32Array(length);
  crypto.getRandomValues(random);
  const chars = Array.from(random, (r) => all[r % all.length]!);
  // Guarantee at least one letter and one digit (the admin schema requires both).
  const pick = new Uint32Array(4);
  crypto.getRandomValues(pick);
  chars[pick[0]! % length] = LETTERS[pick[1]! % LETTERS.length]!;
  let digitAt = pick[2]! % length;
  if (digitAt === pick[0]! % length) digitAt = (digitAt + 1) % length;
  chars[digitAt] = DIGITS[pick[3]! % DIGITS.length]!;
  return chars.join("");
}
