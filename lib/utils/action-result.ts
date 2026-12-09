import { unstable_rethrow } from "next/navigation";
import { z } from "zod";
import { Prisma } from "@/lib/generated/prisma/client";
import { AppError, type ErrorCode, type FieldErrors } from "./errors";

export type ActionError = { code: ErrorCode; message: string; fieldErrors?: FieldErrors };

export type ActionResult<T = void> = { ok: true; data: T } | { ok: false; error: ActionError };

/**
 * Wraps a server action body: expected failures become typed results, unexpected ones
 * are logged and returned as a generic message (no internals leak to the client).
 * Next.js control-flow errors (redirect, notFound) are re-thrown.
 */
export async function runAction<T>(fn: () => Promise<T>): Promise<ActionResult<T>> {
  try {
    return { ok: true, data: await fn() };
  } catch (error) {
    unstable_rethrow(error);
    return { ok: false, error: toActionError(error) };
  }
}

export function toActionError(error: unknown): ActionError {
  if (error instanceof AppError) {
    return { code: error.code, message: error.message, fieldErrors: error.fieldErrors };
  }

  if (error instanceof z.ZodError) {
    return {
      code: "VALIDATION",
      message: "Please check the highlighted fields.",
      fieldErrors: z.flattenError(error).fieldErrors as FieldErrors,
    };
  }

  if (error instanceof Prisma.PrismaClientKnownRequestError) {
    if (error.code === "P2002") {
      return { code: "CONFLICT", message: "This record already exists." };
    }
    if (error.code === "P2025") {
      return { code: "NOT_FOUND", message: "The record no longer exists." };
    }
  }

  // Exclusion-constraint violations (double-booked room / teacher) surface as raw DB errors.
  const text = error instanceof Error ? error.message : String(error);
  if (text.includes("23P01") || text.includes("no_overlap")) {
    return { code: "CONFLICT", message: "That time overlaps another booking for the same room or teacher." };
  }
  if (text.includes("42501") || text.toLowerCase().includes("row-level security")) {
    return { code: "FORBIDDEN", message: "You do not have permission to do this." };
  }

  const ref = crypto.randomUUID().slice(0, 8);
  console.error(`[action-error ${ref}]`, error);
  return { code: "INTERNAL", message: `Something went wrong. Please try again (ref ${ref}).` };
}
