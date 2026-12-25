import {PGlite} from '@electric-sql/pglite'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
const db=new PGlite()
const migration=name=>db.exec(readFileSync('supabase/migrations/20261225000'+name+'.sql','utf8'))
await db.exec('create schema auth; create role anon; create role authenticated; create table auth.users(id uuid primary key default gen_random_uuid(),email text,email_confirmed_at timestamptz,raw_user_meta_data jsonb);')
await migration('1_care')
await db.exec("insert into auth.users(email) values('existing@example.org')")
await migration('2_accounts')
await db.exec(`update profiles set role='admin'; insert into auth.users(email,raw_user_meta_data) values('new@example.org','{"role":"admin"}')`)
await migration('2_accounts')
assert.deepEqual((await db.query('select role from user_accounts order by email')).rows.map(r=>r.role),['admin','family'])
await db.exec('set role authenticated')
await assert.rejects(db.query('select * from public.user_accounts'),{code:'42501'})
await assert.rejects(db.query("update profiles set role='admin'"),{code:'42501'})
await db.close()
console.log('Account migration and access tests passed')
