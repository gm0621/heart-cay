-- Fresh projects only. Add the two approved lowercase addresses privately in the dashboard.
begin;
create schema if not exists heart_private;
revoke all on schema heart_private from public,anon,authenticated;
create table heart_private.partners (
 slot smallint primary key check (slot in (1,2)),
 email text unique not null check (email=lower(email))
);
alter table heart_private.partners enable row level security;
revoke all on heart_private.partners from public,anon,authenticated;
create function heart_private.is_partner() returns boolean
language sql stable security definer set search_path = '' as $$
 select exists(select 1 from heart_private.partners p join auth.users u on lower(u.email)=p.email where u.id=(select auth.uid()) and u.email_confirmed_at is not null and u.deleted_at is null);
$$;
revoke all on function heart_private.is_partner() from public,anon;
grant usage on schema heart_private to authenticated;
grant execute on function heart_private.is_partner() to authenticated;
create table public.heart_letters (
 id uuid primary key,
 author uuid not null default auth.uid(),
 created_at timestamptz not null default now(),
 sender text not null check(char_length(sender)<=10),
 recipient text not null check(char_length(recipient)<=10),
 body text not null check(char_length(trim(body)) between 1 and 1000),
 since date check(since between '1900-01-01' and (now() at time zone 'Asia/Taipei')::date),
 parent uuid references public.heart_letters(id) check(parent is null or parent<>id)
);
create index heart_letters_date on public.heart_letters(created_at desc,id desc);
alter table public.heart_letters enable row level security;
revoke all on public.heart_letters from anon,authenticated,public;
grant select on public.heart_letters to authenticated;
grant insert(id,sender,recipient,body,since,parent) on public.heart_letters to authenticated;
create policy partners_read on public.heart_letters for select to authenticated using ((select heart_private.is_partner()));
create policy partners_append on public.heart_letters for insert to authenticated with check ((select heart_private.is_partner()) and author=(select auth.uid()));
create function public.heart_access() returns boolean language sql stable security invoker set search_path='' as $$select heart_private.is_partner();$$;
revoke all on function public.heart_access() from public,anon;
grant execute on function public.heart_access() to authenticated;
commit;