import { execSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { Client } from "pg";
import { assertSafeTestDatabase, testDatabaseUrl } from "./test-db";

const root = fileURLToPath(new URL("../../../", import.meta.url));

/** Applied in order, exactly as in production (plus the Supabase shim first). */
const SQL_FILES = [
  "tests/integration/sql/00_supabase_shim.sql",
  "prisma/sql/01_integrity.sql",
  "prisma/sql/02_rls.sql",
  "prisma/sql/03_module2.sql",
  "prisma/sql/04_billing.sql",
  "prisma/sql/05_accounting.sql",
];

async function ensureDatabase(url: string) {
  const target = new URL(url);
  const dbName = target.pathname.replace(/^\//, "");
  const admin = new URL(url);
  admin.pathname = "/postgres";
  const client = new Client({ connectionString: admin.toString() });
  await client.connect();
  try {
    const exists = await client.query("select 1 from pg_database where datname = $1", [dbName]);
    if (exists.rowCount === 0) await client.query(`create database "${dbName.replaceAll('"', "")}"`);
  } finally {
    await client.end();
  }
}

/**
 * Builds a fresh schema once per `npm run test:integration`:
 *   prisma db push (tables from schema.prisma) → Supabase shim → 01…05 SQL.
 */
export default async function setup() {
  const url = testDatabaseUrl();
  assertSafeTestDatabase(url);
  await ensureDatabase(url);

  execSync("npx prisma db push --force-reset --accept-data-loss", {
    cwd: root,
    stdio: "inherit",
    env: { ...process.env, DATABASE_URL: url, DIRECT_URL: url },
  });

  const client = new Client({ connectionString: url });
  await client.connect();
  try {
    for (const file of SQL_FILES) {
      try {
        await client.query(readFileSync(`${root}${file}`, "utf8"));
      } catch (error) {
        throw new Error(`Applying ${file} failed: ${(error as Error).message}`);
      }
    }
  } finally {
    await client.end();
  }
}
