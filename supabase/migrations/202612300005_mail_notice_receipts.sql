-- The inbox is authoritative. Reading a notice (including "read all") must
-- never create a letter receipt or award points for opening a bottle.
begin;
set local lock_timeout='5s';

create function heart_private.acknowledge_open_mail() returns trigger
language plpgsql set search_path='' as $$
begin
  -- Receipts can only be written by the existing recipient-checked RPCs.
  update heart_private.notices n set seen=true
    where n.owner_id=auth.uid() and n.ref=new.letter::text and not n.seen
      and n.kind in ('letter','reply','bottle','capsule') and n.due<=now();
  return new;
end $$;
revoke all on function heart_private.acknowledge_open_mail() from public,anon,authenticated;

create trigger acknowledge_plain after insert or update of opened_at
 on heart_private.mail_receipts for each row when (new.opened_at is not null)
 execute function heart_private.acknowledge_open_mail();
create trigger acknowledge_bottle after insert
 on heart_private.reads for each row when (new.opened_at is not null)
 execute function heart_private.acknowledge_open_mail();

-- Reconcile old reminders only with evidence of an actual open by this
-- recipient. Keep unknown legacy mail, sealed capsules and all other events.
update heart_private.notices n set seen=true
 from public.heart_letters l
 where not n.seen and n.due<=now() and n.ref=l.id::text
   and n.kind in ('letter','reply','bottle','capsule')
   and (l.opens_at is null or l.opens_at<=now())
   and n.owner_id<>l.author
   and n.owner_id=case l.author
     when heart_private.member_id(1) then heart_private.member_id(2)
     when heart_private.member_id(2) then heart_private.member_id(1) end
   and ((l.bottle and exists(select from heart_private.reads r where r.letter=l.id and r.opened_at is not null))
     or (not l.bottle and exists(select from heart_private.mail_receipts r where r.letter=l.id and r.opened_at is not null)));
commit;
