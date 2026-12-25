import pg from "pg";
import { readFileSync } from "node:fs";

export function connectDatabase(env) {
  const fail = (message) => {
    throw Object.assign(new Error(message), { config: true });
  };
  if (!env.SUPABASE_URL || !env.SUPABASE_KEY || !env.DATABASE_URL)
    fail("Fill in backend/.env using .env.example first.");
  let api, db;
  try {
    api = new URL(env.SUPABASE_URL);
    db = new URL(env.DATABASE_URL);
  } catch {
    fail("Check SUPABASE_URL and DATABASE_URL.");
  }
  if (
    api.protocol !== "https:" ||
    api.hostname === "project.supabase.co" ||
    !env.SUPABASE_KEY.startsWith("sb_publishable_") ||
    env.SUPABASE_KEY.endsWith("REPLACE")
  )
    fail("Enter the project HTTPS URL and publishable key.");
  if (
    !["postgres:", "postgresql:"].includes(db.protocol) ||
    db.search ||
    db.hash
  )
    fail("Use the plain PostgreSQL URI without query parameters.");
  if (env.DATABASE_PASSWORD && env.DATABASE_PASSWORD !== "REPLACE")
    db.password = encodeURIComponent(env.DATABASE_PASSWORD);
  if (
    !db.password ||
    decodeURIComponent(db.password) === "[YOUR-PASSWORD]" ||
    db.hostname === "POOLER_HOST"
  )
    fail("Enter the database host and password.");
  return new pg.Pool({
    connectionString: db.href,
    max: env.VERCEL ? 2 : 10,
    connectionTimeoutMillis: 10000,
    ssl: {
      rejectUnauthorized: true,
      ...(env.VERCEL
        ? {
            ca: readFileSync(
              new URL("./supabase-ca.crt", import.meta.url),
              "utf8",
            ),
          }
        : env.PG_CA
          ? { ca: readFileSync(env.PG_CA, "utf8") }
          : {}),
    },
  });
}
