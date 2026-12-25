import { connectDatabase } from "./database.mjs";

let db;
try {
  db = connectDatabase(process.env);
  const result = await fetch(new URL("/auth/v1/settings", process.env.SUPABASE_URL), {
    headers: { apikey: process.env.SUPABASE_KEY },
    signal: AbortSignal.timeout(10000),
  });
  if (!result.ok) throw Object.assign(new Error("Check the project URL and publishable key."), {config:true});
  const settings = await result.json();
  console.log("Auth reachable. Email login enabled:", settings.external?.email);
  const { rows } = await db.query(`
    select relname, relrowsecurity from pg_class
    where relnamespace = 'public'::regnamespace
    and relname in ('profiles','services','visits','visit_history')`);
  if (rows.length !== 4 || rows.some(r => !r.relrowsecurity)) {
    console.error("Check the four care tables and row-level security in the SQL migration.");
    process.exitCode = 1;
  } else {
    await db.query("select verified from public.user_accounts limit 0");
    const services = await db.query("select name from public.services order by position");
    if (services.rowCount < 9) throw Object.assign(new Error("Check the service catalog seed data."), {config:true});
    console.log("Database connected. Four tables with RLS and service catalog verified.");
  }
} catch (e) {
  console.error(e.config ? e.message : "Connection failed. Check host, password and TLS certificate. Code: " + (e.code || e.cause?.code || e.name));
  process.exitCode = 1;
} finally {
  await db?.end();
}
