begin;
-- Supabase Auth owns credentials. Never copy password hashes into public.
create or replace function public.ubuzima_new_account()
returns trigger language plpgsql security definer set search_path = ''
as $$
begin
  insert into public.profiles(id,name,role)
  values(new.id,left(coalesce(nullif(trim(new.raw_user_meta_data->>'name'),''),new.email,'Member'),80),'family')
  on conflict(id) do nothing;
  return new;
end;
$$;
revoke all on function public.ubuzima_new_account() from public,anon,authenticated;
drop trigger if exists ubuzima_signup on auth.users;
create trigger ubuzima_signup after insert on auth.users
for each row execute function public.ubuzima_new_account();

insert into public.profiles(id,name,role)
select id,left(coalesce(nullif(trim(raw_user_meta_data->>'name'),''),email,'Member'),80),'family'
from auth.users on conflict(id) do nothing;

create or replace view public.user_accounts with (security_invoker=true) as
select p.id,p.name,u.email,p.role,u.email_confirmed_at is not null as verified
from public.profiles p join auth.users u on u.id=p.id;
revoke all on public.user_accounts from public,anon,authenticated;
commit;
