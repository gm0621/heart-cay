begin;
alter table public.heart_letters add column bottle boolean not null default false, add column opens_at timestamptz, add constraint timed_bottle check(opens_at is null or (bottle and isfinite(opens_at)));
grant insert(bottle,opens_at) on public.heart_letters to authenticated;
create policy bottle_seal on public.heart_letters as restrictive for select to authenticated using(opens_at is null or opens_at<=now());
create table heart_private.reads(letter uuid primary key references public.heart_letters(id), opened_at timestamptz not null default now());
alter table heart_private.reads enable row level security;
revoke all on heart_private.reads from public,anon,authenticated;
create function public.bottle_state() returns jsonb language sql stable security definer set search_path='' as $$
select case when heart_private.is_partner() then jsonb_build_object(
'unread',coalesce((select jsonb_agg(l.id) from public.heart_letters l where l.bottle and l.author<>auth.uid() and (l.opens_at is null or l.opens_at<=now()) and not exists(select 1 from heart_private.reads r where r.letter=l.id)),'[]'::jsonb),
'sealed',coalesce((select jsonb_agg(jsonb_build_object('id',id,'opens',opens_at,'mine',author=auth.uid()) order by opens_at) from public.heart_letters where opens_at>now()),'[]'::jsonb)) end;
$$;
create function public.bottle_open(mid uuid) returns boolean language plpgsql security definer set search_path='' as $$
begin
 if not heart_private.is_partner() then return false; end if;
 insert into heart_private.reads(letter) select id from public.heart_letters where id=mid and bottle and author<>auth.uid() and (opens_at is null or opens_at<=now()) on conflict do nothing;
 return exists(select 1 from heart_private.reads where letter=mid);
end $$;
revoke all on function public.bottle_state(),public.bottle_open(uuid) from public,anon;
grant execute on function public.bottle_state(),public.bottle_open(uuid) to authenticated;
commit;