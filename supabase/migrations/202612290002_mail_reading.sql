-- Keep bottle delivery, recalls and scheduled capsules on their original RPCs.
-- Plain mail has one recipient. Never infer a historical open from a notice.
begin;
create table heart_private.mail_receipts (
  letter uuid primary key references public.heart_letters(id),
  opened_at timestamptz
);
alter table heart_private.mail_receipts enable row level security;
revoke all on heart_private.mail_receipts from public,anon,authenticated;

create function heart_private.receive_plain_mail() returns trigger
language plpgsql security definer set search_path='' as $$
begin
  insert into heart_private.mail_receipts(letter) values(new.id);
  return new;
end $$;
revoke all on function heart_private.receive_plain_mail() from public,anon,authenticated;
create trigger receive_plain_mail after insert on public.heart_letters
  for each row when (not new.bottle) execute function heart_private.receive_plain_mail();

-- No arrival row on old mail means "unknown", never "unread".
-- Neither the sender nor notice-read operations can see or change a recipient's read state.
create function public.mail_state() returns jsonb
language sql stable security definer set search_path='' as $$
  select case when heart_private.is_partner() then public.bottle_state() || (
    select jsonb_build_object(
      'unread_mail',coalesce(jsonb_agg(l.id) filter(where r.letter is not null),'[]'::jsonb),
      'legacy_mail',coalesce(jsonb_agg(l.id) filter(where r.letter is null),'[]'::jsonb)
    )
    from public.heart_letters l left join heart_private.mail_receipts r on r.letter=l.id
    where not l.bottle and l.author<>auth.uid() and r.opened_at is null
  ) end
$$;

create function public.letter_open(mid uuid) returns boolean
language plpgsql security definer set search_path='' as $$
begin
  if not heart_private.is_partner() or not exists(
    select 1 from public.heart_letters where id=mid and not bottle and author<>auth.uid()
  ) then return false; end if;
  insert into heart_private.mail_receipts as r(letter,opened_at) values(mid,now())
    on conflict(letter) do update set opened_at=excluded.opened_at where r.opened_at is null;
  return true;
end $$;
revoke all on function public.mail_state(),public.letter_open(uuid) from public,anon;
grant execute on function public.mail_state(),public.letter_open(uuid) to authenticated;
commit;
