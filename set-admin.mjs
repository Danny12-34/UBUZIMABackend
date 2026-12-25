import {connectDatabase} from './database.mjs';

const email = process.argv[2]?.trim().toLowerCase();
if (!email || !email.includes('@')) throw Error('Supply the verified account email.');
const db = connectDatabase(process.env);
try {
  const {rows} = await db.query(`
    with target as (
      select id from auth.users
      where lower(email)=$1 and email_confirmed_at is not null
        and deleted_at is null and (banned_until is null or banned_until < now())
      for update
    )
    update public.profiles p set role='admin'
    where p.id in (select id from target) and (select count(*) from target)=1
      and not exists(select 1 from public.visits v
        where (v.family=p.id or v.clinician=p.id)
          and v.status not in ('Completed','Cancelled'))
    returning p.role`,[email]);
  if(rows.length===1) console.log('Administrator role confirmed for',email);
  else {
    console.error('No change. Register and verify this email first. Active visits or disabled accounts prevent promotion.');
    process.exitCode=1;
  }
} finally {await db.end();}
