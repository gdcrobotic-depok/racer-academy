/** Shared by global setup (main process) and the per-file env setup (workers). */

export const DEFAULT_TEST_DATABASE_URL = "postgresql://postgres:postgres@localhost:54329/racer_test";

export function testDatabaseUrl(): string {
  return process.env.TEST_DATABASE_URL ?? DEFAULT_TEST_DATABASE_URL;
}

/**
 * The suite drops and recreates the schema. Refuse anything that does not look like a
 * dedicated, local test database — a misconfigured URL must never hit real data.
 */
export function assertSafeTestDatabase(url: string): void {
  const parsed = new URL(url);
  const dbName = parsed.pathname.replace(/^\//, "");
  const local = ["localhost", "127.0.0.1", "::1", "postgres", "postgres-test"].includes(parsed.hostname);
  if (!dbName.includes("test") || (!local && process.env.ALLOW_REMOTE_TEST_DB !== "1")) {
    throw new Error(
      `Refusing to run integration tests against ${parsed.hostname}/${dbName}. ` +
        "Use a local database whose name contains 'test' (set TEST_DATABASE_URL), or ALLOW_REMOTE_TEST_DB=1 for a disposable remote one.",
    );
  }
}
