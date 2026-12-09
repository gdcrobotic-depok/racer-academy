"use client";

import type { SessionView } from "@/lib/services/operations/attendance.service";
import { SessionPanel } from "./session-panel";

/** Client wrappers so each area can pass its own student link (functions can't cross the RSC boundary). */
export function ManagerSessionPanel({ session }: { session: SessionView }) {
  return <SessionPanel session={session} studentHref={(id) => `/students/${id}`} />;
}

export function TeacherSessionPanel({ session }: { session: SessionView }) {
  return <SessionPanel session={session} studentHref={(id) => `/teach/students/${id}`} />;
}
