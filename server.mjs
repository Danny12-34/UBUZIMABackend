import express from "express";
import { connectDatabase } from "./database.mjs";
import { createClient } from "@supabase/supabase-js";
import { z } from "zod";
import { readFileSync } from "node:fs";
const app = express(),
  env = process.env,
  demo = env.DEMO === "true";
let db, auth;
const uid = (i) => "00000000-0000-4000-8000-00000000000" + i;
const roles = ["family", "coordinator", "clinician", "admin"];
const query = async (sql, args = []) => (await db.query(sql, args)).rows;
if (demo) {
  if (env.VERCEL || env.NODE_ENV === "production" || env.DATABASE_URL)
    throw Error("Disable demo first");
  const { PGlite } = await import("@electric-sql/pglite");
  db = new PGlite(env.TEST_DB ? "memory://" : "../.demo");
  if (!(await query("select to_regclass('public.visits') as v"))[0].v) {
    await db.exec(
      "create schema auth; create table auth.users(id uuid primary key);create role anon;create role authenticated;",
    );
    await db.exec(
      readFileSync("supabase/migrations/202612250001_care.sql", "utf8"),
    );
    for (const [i, role] of roles.entries()) {
      await query("insert into auth.users values($1)", [uid(i)]);
      await query("insert into profiles values($1,$2,$3)", [
        uid(i),
        ["Aline M.", "Eric K.", "Nurse Diane", "Admin"][i],
        role,
      ]);
    }
  }
} else {
  if (!env.DATABASE_URL) throw Error("Configure .env or run npm run demo");
  db = connectDatabase(env);
  if (!env.SUPABASE_KEY?.startsWith("sb_publishable_"))
    throw Error("Use a Supabase publishable key for browser authentication");
  auth = createClient(env.SUPABASE_URL, env.SUPABASE_KEY, {
    auth: { persistSession: false },
  });
}
app.use(express.json({ limit: "16kb" }));
app.use("/api", (req, res, next) => {
  res.set("Cache-Control", "no-store");
  if (
    demo &&
    (!["localhost", "127.0.0.1"].includes(req.hostname) ||
      (req.headers.origin &&
        new URL(req.headers.origin).host !== req.headers.host))
  )
    return res.sendStatus(403);
  next();
});
app.get("/api/config", async (req, res) =>
  res.json({
    demo,
    url: env.SUPABASE_URL,
    key: demo ? undefined : env.SUPABASE_KEY,
    services: await query("select * from services order by position"),
  }),
);
function check(ok, message = "Access denied", status = 403) {
  if (!ok) throw Object.assign(Error(message), { http: status });
}
const sessions = new Map();
if (demo) {
  app.post("/api/demo-login", (req, res) => {
    const index = roles.findIndex(
      (role) => req.body?.email?.toLowerCase() === role + "@example.com",
    );
    check(
      index >= 0 && req.body.password === "CareDemo1!",
      "Incorrect demo email or password.",
      401,
    );
    const token = crypto.randomUUID();
    sessions.set(token, uid(index));
    setTimeout(() => sessions.delete(token), 8 * 3600000).unref();
    res.json({ token });
  });
  app.post("/api/demo-logout", (req, res) => {
    sessions.delete(req.headers.authorization?.split(" ")[1]);
    res.json({ ok: true });
  });
}
app.use("/api", async (req, res, next) => {
  const token = req.headers.authorization?.split(" ")[1];
  check(token, "Please sign in", 401);
  if (demo) {
    req.id = sessions.get(token);
    check(req.id, "Please sign in again", 401);
  } else {
    const {
      data: { user },
    } = await auth.auth.getUser(token);
    check(user, "Please sign in again", 401);
    req.id = user.id;
    await query(
      "insert into profiles(id,name) values($1,$2) on conflict do nothing",
      [user.id, String(user.user_metadata.name || user.email).slice(0, 80)],
    );
  }
  [req.me] = await query("select * from profiles where id=$1", [req.id]);
  req.staff = ["admin", "coordinator"].includes(req.me.role);
  next();
});
app.get("/api/home", async ({ me, staff }, res) => {
  let people = [];
  if (me.role === "admin") {
    people = await query(
      demo
        ? "select *, true as verified from profiles order by name"
        : "select * from public.user_accounts order by name",
    );
  } else if (staff) {
    people = await query(
      "select id,name,role from profiles where role='clinician' order by name",
    );
  }
  const visits = await query(
    `select v.*,p.name as nurse,(select json_agg(json_build_object('status',h.status,'changed',h.changed) order by h.id) from visit_history h where h.visit=v.id) history from visits v left join profiles p on p.id=v.clinician ` +
      (staff ? "" : "where v." + me.role + "=$1") +
      " order by v.created desc",
    staff ? [] : [me.id],
  );
  res.json({ me, people, visits });
});
const field = z.string().trim().min(1).max(120);
const note = z.string().trim().min(1).max(1200);
const slot = z.iso
  .datetime()
  .refine((t) => Date.parse(t) > Date.now() && Date.parse(t) % 3600000 === 0);
app.post("/api/visits", async ({ me, body }, res) => {
  check(me.role === "family");
  const v = z
    .object({
      patient: field,
      service: field,
      location: field,
      phone: z.string().regex(/^\+?[0-9]{9,15}$/),
      needs: note,
      preferred: slot,
      consent: z.literal(true),
    })
    .parse(body);
  await query(
    `with v as (insert into visits(family,patient,service,location,phone,needs,preferred) values($1,$2,$3,$4,$5,$6,$7) returning *)
 insert into visit_history(visit,actor,status) select id,family,status from v`,
    [me.id, v.patient, v.service, v.location, v.phone, v.needs, v.preferred],
  );
  res.json({ ok: true });
});
app.post("/api/role", async ({ me, body }, res) => {
  check(me.role === "admin" && !demo);
  const role = z.enum(["family", "coordinator", "clinician"]).parse(body.role);
  const rows = await query(
    "update profiles set role=$2 where id=$1 and role!='admin' and ($2='family' or exists(select from public.user_accounts where id=$1 and verified)) and not exists(select from visits where (family=$1 or clinician=$1) and status not in ('Cancelled','Completed')) returning id",
    [z.uuid().parse(body.id), role],
  );
  check(
    rows.length,
    "Check account verification and resolve active visits first",
    409,
  );
  res.json({ ok: true });
});
app.post("/api/visits/:id", async ({ me, body, params, staff }, res) => {
  let set,
    where,
    args = [z.uuid().parse(params.id), me.id];
  switch (body.action) {
    case "Schedule":
      check(staff);
      set = "status='Scheduled', clinician=$3, scheduled=$4, plan=$5";
      where =
        "status in ('Requested','Scheduled') and exists(select from profiles where id=$3 and role='clinician')";
      args.push(
        z.uuid().parse(body.clinician),
        slot.parse(body.scheduled),
        note.parse(body.plan),
      );
      break;
    case "Cancel":
      check(staff || me.role === "family");
      set = "status='Cancelled'";
      where =
        "status in ('Requested','Scheduled')" + (staff ? "" : " and family=$2");
      break;
    case "Start":
      check(me.role === "clinician");
      set = "status='In progress'";
      where = "status='Scheduled' and clinician=$2";
      break;
    case "Complete":
      check(me.role === "clinician");
      set = "status='Completed',summary=$3";
      where = "status='In progress' and clinician=$2";
      args.push(note.parse(body.summary));
      break;
    default:
      check(false);
  }
  const rows = await query(
    `with v as(update visits set ${set} where id=$1 and ${where} returning *) insert into visit_history(visit,actor,status) select id,$2,status from v returning id`,
    args,
  );
  check(rows.length, "Visit unavailable. Refresh and try again.", 409);
  res.json({ ok: true });
});
app.use((err, req, res, next) => {
  const conflict = err.code === "23505";
  res
    .status(
      err.http ||
        (conflict
          ? 409
          : err instanceof z.ZodError || err.code === "23503"
            ? 400
            : 500),
    )
    .json({
      error: err.http
        ? err.message
        : conflict
          ? "Clinician already booked for this hour."
          : "Check your details and choose a future hour. If this persists, contact support.",
    });
});
if (!env.VERCEL) {
  app.use(express.static("../dist"));
  app.listen(env.PORT || 3000, "127.0.0.1", () =>
    console.log("UbuzimaCare http://127.0.0.1:" + (env.PORT || 3000)),
  );
}
export default app;
