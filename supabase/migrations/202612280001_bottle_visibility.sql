-- Apply after the original inbox and bottle migrations. Keep letters and reply links intact.
begin;
create table heart_private.bottle_hides (
  viewer uuid not null,
  letter uuid not null references public.heart_letters(id),
  hidden_at timestamptz not null default now(),
  primary key (viewer, letter)
);
create table heart_private.bottle_recalls (
  letter uuid primary key references public.heart_letters(id),
  recalled_at timestamptz not null default now()
);
alter table heart_private.bottle_hides enable row level security;
alter table heart_private.bottle_recalls enable row level security;
revoke all on heart_private.bottle_hides, heart_private.bottle_recalls from public, anon, authenticated;

create function heart_private.bottle_visible(mid uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select not exists (select 1 from heart_private.bottle_recalls where letter=mid)
     and not exists (select 1 from heart_private.bottle_hides where viewer=auth.uid() and letter=mid);
$$;
revoke all on function heart_private.bottle_visible(uuid) from public, anon;
grant execute on function heart_private.bottle_visible(uuid) to authenticated;
-- Additional restriction only. Membership and date policies still apply to every query.
create policy visible_bottles on public.heart_letters as restrictive for select to authenticated
  using (not bottle or heart_private.bottle_visible(id));

create function public.bottle_manage(mid uuid, action text) returns boolean
language plpgsql security definer set search_path = '' as $$
declare
  actor uuid := auth.uid();
  sender_id uuid;
begin
  if not heart_private.is_partner() then return false; end if;
  -- Serialize a restore and a recall of the same bottle without modifying the letter.
  select author into sender_id from public.heart_letters where id=mid and bottle for update;
  if not found then return false; end if;
  if action='recall' then
    if sender_id<>actor then return false; end if;
    insert into heart_private.bottle_recalls(letter) values(mid) on conflict do nothing;
  elsif exists (select 1 from heart_private.bottle_recalls where letter=mid) then
    return false;
  elsif action='hide' then
    insert into heart_private.bottle_hides(viewer,letter) values(actor,mid) on conflict do nothing;
  elsif action='restore' then
    delete from heart_private.bottle_hides where viewer=actor and letter=mid;
  else
    return false;
  end if;
  return true;
end $$;
revoke all on function public.bottle_manage(uuid,text) from public, anon;
grant execute on function public.bottle_manage(uuid,text) to authenticated;

-- Delivery metadata must obey the same restrictions as the inbox, even for older clients.
create or replace function public.bottle_state() returns jsonb
language sql stable security definer set search_path = '' as $$
  select case when heart_private.is_partner() then jsonb_build_object(
    'unread', coalesce((
      select jsonb_agg(l.id) from public.heart_letters l
      where l.bottle and l.author<>auth.uid() and (l.opens_at is null or l.opens_at<=now())
        and heart_private.bottle_visible(l.id)
        and not exists (select 1 from heart_private.reads r where r.letter=l.id)
    ), '[]'::jsonb),
    'sealed', coalesce((
      select jsonb_agg(jsonb_build_object('id',id,'opens',opens_at,'mine',author=auth.uid()) order by opens_at)
      from public.heart_letters where opens_at>now() and heart_private.bottle_visible(id)
    ), '[]'::jsonb),
    'hidden', coalesce((
      select jsonb_agg(jsonb_build_object('id',l.id,'mine',l.author=auth.uid(),
        'created',case when l.opens_at is null then l.created_at end,'opens',l.opens_at) order by h.hidden_at desc)
      from heart_private.bottle_hides h join public.heart_letters l on l.id=h.letter
      where h.viewer=auth.uid() and not exists (
        select 1 from heart_private.bottle_recalls r where r.letter=l.id
      )
    ), '[]'::jsonb)
  ) end;
$$;

create or replace function public.bottle_open(mid uuid) returns boolean
language plpgsql security definer set search_path = '' as $$
begin
  if not heart_private.is_partner() or not exists (
    select 1 from public.heart_letters where id=mid and bottle and author<>auth.uid()
      and (opens_at is null or opens_at<=now()) and heart_private.bottle_visible(id)
  ) then return false; end if;
  insert into heart_private.reads(letter) values(mid) on conflict do nothing;
  return true;
end $$;
revoke all on function public.bottle_state(), public.bottle_open(uuid) from public, anon;
grant execute on function public.bottle_state(), public.bottle_open(uuid) to authenticated;
commit;
