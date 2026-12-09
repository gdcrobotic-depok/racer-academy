import { readFileSync } from "node:fs";

/** Written by global-setup, read by specs. Git-ignored (contains run-scoped passwords). */
export const STATE_FILE = new URL("../.state/seed.json", import.meta.url);

export interface E2EUser {
  id: string;
  email: string;
  password: string;
  fullName: string;
}

export interface SeedState {
  branchId: string;
  courseId: string;
  roomId: string;
  batchId: string;
  teacherId: string;
  guardianId: string;
  studentId: string;
  studentName: string;
  users: { manager: E2EUser; teacher: E2EUser; parent: E2EUser };
}

export function loadState(): SeedState {
  return JSON.parse(readFileSync(STATE_FILE, "utf8")) as SeedState;
}
