import "server-only";
import { randomUUID } from "node:crypto";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";

/**
 * Transfer proofs live outside the app folder so deploys never touch them.
 * Production: /var/www/racer-data/proofs (override with RACER_DATA_DIR).
 */
const DATA_DIR = process.env.RACER_DATA_DIR || "/var/www/racer-data";
const PROOF_DIR = path.join(DATA_DIR, "proofs");

export const PROOF_TYPES: Record<string, string> = {
  "image/jpeg": "jpg",
  "image/png": "png",
  "image/webp": "webp",
  "application/pdf": "pdf",
};

/** Trusts the file's first bytes, not the type the browser claims. */
export function sniffProofType(buf: Buffer): string | null {
  if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return "image/jpeg";
  if (buf.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return "image/png";
  if (buf.subarray(0, 4).toString() === "RIFF" && buf.subarray(8, 12).toString() === "WEBP") return "image/webp";
  if (buf.subarray(0, 5).toString() === "%PDF-") return "application/pdf";
  return null;
}

export async function saveProofFile(buf: Buffer, mime: string): Promise<string> {
  await mkdir(PROOF_DIR, { recursive: true });
  const name = `${randomUUID()}.${PROOF_TYPES[mime]}`;
  await writeFile(path.join(PROOF_DIR, name), buf, { mode: 0o600 });
  return name;
}

export async function readProofFile(name: string): Promise<Buffer> {
  if (!/^[0-9a-f-]{36}\.(jpg|png|webp|pdf)$/.test(name)) throw new Error("bad proof file name");
  return readFile(path.join(PROOF_DIR, name));
}
