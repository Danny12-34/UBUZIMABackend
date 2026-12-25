begin;
create table public.profiles(
 id uuid primary key references auth.users(id),
 name text not null,
 role text not null default 'family' check(role in ('family','clinician','coordinator','admin'))
);
create table public.services(name text primary key, description text not null, position int unique);
insert into public.services values
('Home Nursing','Vital signs, medication support, wound dressing, catheter care and personal hygiene.',1),
('Elderly Care','Daily assistance with bathing, meals and mobility, plus companionship and medication reminders.',2),
('Post-Hospital Care','Personalized support after discharge, including surgery, maternity and orthopedic recovery.',3),
('Chronic Disease Support','Ongoing monitoring, education and referral coordination for long-term conditions.',4),
('Palliative & Supportive Care','Comfort and compassionate support in partnership with families and doctors.',5),
('Rehabilitation Support','Coordinated visits with physiotherapists, occupational therapists and other specialists.',6),
('Wound Care','Dressing changes and wound monitoring at home.',7),
('Operative Care','Nursing support during recovery from surgery.',8),
('Other','Discuss your specific needs with a care coordinator.',9);
create table public.visits(
 id uuid primary key default gen_random_uuid(),
 family uuid not null references profiles, clinician uuid references profiles,
 service text not null references services, patient text not null, location text not null,
 phone text not null, needs text not null, preferred timestamptz not null, scheduled timestamptz,
 status text not null default 'Requested' check(status in ('Requested','Scheduled','In progress','Completed','Cancelled')),
 plan text, summary text, created timestamptz default now(),
 check(status in ('Requested','Cancelled') or (scheduled is not null and clinician is not null))
);
create unique index clinician_slot on visits(clinician,scheduled) where status in ('Scheduled','In progress');
create index family_visits on visits(family);
create table public.visit_history(
 id bigint generated always as identity primary key, visit uuid references visits,
 actor uuid references profiles, status text, changed timestamptz default now()
);
alter table profiles enable row level security;
alter table services enable row level security;
alter table visits enable row level security;
alter table visit_history enable row level security;
revoke all on profiles,services,visits,visit_history from anon,authenticated;
commit;
