import {createInterface} from 'node:readline/promises';
import {Writable} from 'node:stream';
import {existsSync,readFileSync,writeFileSync} from 'node:fs';
import {parseEnv} from 'node:util';
import {connectDatabase} from './database.mjs';
import {readPassword} from './password-input.mjs';
import {setTimeout as delay} from 'node:timers/promises';

let hidden=false,db;
const output=new Writable({write(chunk,encoding,done){
  if(!hidden) process.stdout.write(chunk);
  done();
}});
const ui=createInterface({input:process.stdin,output,terminal:true,historySize:0});
function requireValue(ok,message){
  if(!ok) throw Object.assign(new Error(message),{config:true});
}
try{
  requireValue(!existsSync('.env'),'backend/.env already exists. Run npm run supabase:check to test it.');
  const preset=existsSync('.pooler.local') ? readFileSync('.pooler.local','utf8').trim() : '';
  const uri=preset || (await ui.question('Session pooler URI (leave password placeholder unchanged) > ')).trim();
  const match=uri.match(/^postgres(?:ql)?:\/\/postgres\.([a-z0-9]+):(?:\[YOUR-(?:DATABASE-)?PASSWORD\]|%5BYOUR-(?:DATABASE-)?PASSWORD%5D)@([a-z0-9-]+\.pooler\.supabase\.com):5432\/postgres$/i);
  requireValue(match,'Use the Session pooler URI with [YOUR-PASSWORD] unchanged. Enter the actual password only at the hidden prompt.');
  const url='https://'+match[1]+'.supabase.co';
  const host=match[2];
  console.log('Project',url);
  const key=existsSync('.publishable.local') ? readFileSync('.publishable.local','utf8').trim() : (await ui.question('Publishable key (sb_publishable_...) > ')).trim();
  requireValue(/^sb_publishable_[a-zA-Z0-9_-]+$/.test(key),'Use the publishable key from Settings > API Keys.');
  const response=await fetch(url+'/auth/v1/settings',{headers:{apikey:key},signal:AbortSignal.timeout(12000)});
  requireValue(response.ok,'Check the project and publishable key.');
  requireValue((await response.json()).external?.email,'Enable the Email provider in Supabase Authentication first.');
  const password=await readPassword(async () => {
    process.stdout.write('Paste the current database password for postgres (hidden) > ');
    hidden=true;
    try { return await ui.question(''); }
    finally { hidden=false; console.log(); }
  }, prompt=>ui.question(prompt), key);
  const conn=new URL(uri);
  conn.password=encodeURIComponent(password);
  const config='SUPABASE_URL='+url+'\nSUPABASE_KEY='+key+'\nDATABASE_URL='+conn.href+'\nPORT=3000\n'+(existsSync('supabase-ca.crt')?'PG_CA=./supabase-ca.crt\n':'');
  db=connectDatabase(parseEnv(config));
  const clientConfig = new db.Client(db.options);
  requireValue(clientConfig.host === host && clientConfig.password === password,
    'The database settings did not parse correctly. No connection attempted.');
  console.log('Connecting to',host);
  for(let attempt=1; ; attempt++){
    try {
      await db.query('select 1');
      break;
    } catch(error) {
      if(!['ENOTFOUND','EAI_AGAIN'].includes(error.code) || attempt>=3) throw error;
      console.log('Temporary DNS failure. Retrying in '+(2*attempt)+' seconds...');
      await delay(2000*attempt);
    }
  }
  const {rows}=await db.query("select relname from pg_class where relnamespace='public'::regnamespace and relname in ('profiles','services','visits','visit_history','user_accounts')");
  const missing=[];
  if(!rows.length) missing.push('202612250001_care.sql');
  else requireValue(rows.filter(r=>r.relname!=='user_accounts').length===4,'Partial schema found. Review the existing tables before applying migrations.');
  if(!rows.some(r=>r.relname==='user_accounts')) missing.push('202612250002_accounts.sql');
  if(missing.length){
    console.log('Missing migrations:',missing.join(', '));
    requireValue((await ui.question('Apply these UbuzimaCare migrations to '+url+'? Type YES to continue > ')).trim()==='YES','Cancelled before making changes.');
    for(const file of missing) await db.query(readFileSync('supabase/migrations/'+file,'utf8'));
  }
  const result=await db.query("select count(*)::int as n from public.services");
  requireValue(result.rows[0].n>=9,'Service catalog incomplete.');
  await db.query('select verified,role from public.user_accounts limit 0');
  const secured=await db.query("select count(*)::int as n from pg_class where relnamespace='public'::regnamespace and relname in ('profiles','services','visits','visit_history') and relrowsecurity");
  requireValue(secured.rows[0].n===4,'Review row level security on all four care tables.');
  writeFileSync('.env',config,{flag:'wx',mode:0o600});
  console.log('Connected. Saved backend/.env. Restart the backend with nodemon server.js and refresh the frontend.');
}catch(e){
  if (['ENOTFOUND','EAI_AGAIN'].includes(e.code || e.cause?.code)) console.error('DNS could not resolve the Supabase '+(db?'pooler':'Auth endpoint')+'. Check your network and retry. No password reset is needed for this error.');
  else if (e.code==='28P01') console.error('PostgreSQL rejected the login (28P01). Check the current database password for this project. Paste it exactly as saved, without URL encoding.');
  else console.error(e.config?e.message:'Setup failed. Error code: '+(e.code||e.cause?.code||e.name));
  process.exitCode=1;
}finally{
  ui.close();
  await db?.end();
}
