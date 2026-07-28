import { drizzle } from "drizzle-orm/node-postgres";
import { migrate } from "drizzle-orm/node-postgres/migrator";
import { Client, Pool } from "pg";

const ADMIN_URL = "postgres://postgres:postgres@localhost:5433/postgres";
const TEST_URL = "postgres://postgres:postgres@localhost:5433/fintech_test";

export default async function setup() {
  const admin = new Client({ connectionString: ADMIN_URL });
  await admin.connect();
  const exists = await admin.query("select 1 from pg_database where datname = 'fintech_test'");
  if (exists.rowCount === 0) {
    await admin.query("create database fintech_test");
  }
  await admin.end();

  const pool = new Pool({ connectionString: TEST_URL, max: 1 });
  await migrate(drizzle(pool), { migrationsFolder: "./drizzle" });
  await pool.end();
}
