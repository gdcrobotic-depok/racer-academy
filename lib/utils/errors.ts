export type ErrorCode =
  | "VALIDATION"
  | "UNAUTHORIZED"
  | "FORBIDDEN"
  | "NOT_FOUND"
  | "CONFLICT"
  | "RATE_LIMITED"
  | "INTERNAL";

export type FieldErrors = Record<string, string[] | undefined>;

/** Expected, user-presentable failure. Anything else is treated as an internal error. */
export class AppError extends Error {
  constructor(
    public readonly code: ErrorCode,
    message: string,
    public readonly fieldErrors?: FieldErrors,
  ) {
    super(message);
    this.name = "AppError";
  }
}

export const Errors = {
  validation: (message: string, fieldErrors?: FieldErrors) => new AppError("VALIDATION", message, fieldErrors),
  unauthorized: () => new AppError("UNAUTHORIZED", "Please sign in to continue."),
  forbidden: (message = "You do not have permission to do this.") => new AppError("FORBIDDEN", message),
  notFound: (what: string) => new AppError("NOT_FOUND", `${what} not found.`),
  conflict: (message: string) => new AppError("CONFLICT", message),
  rateLimited: () => new AppError("RATE_LIMITED", "Terlalu banyak percobaan. Silakan coba lagi beberapa menit lagi."),
};
