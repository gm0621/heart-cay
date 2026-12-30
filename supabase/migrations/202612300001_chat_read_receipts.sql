-- Keep the existing ACL, member checks and receipt writes. Only the sender
-- sees the first read time, rounded down to the minute, until recall.
begin;
create or replace function public.heart_chat(op text default 'status',params jsonb default '{}')
returns jsonb language plpgsql security definer set search_path='' as $$
declare
 me uuid:=auth.uid(); a uuid; b uuid; partner uuid; receiver uuid;
 r heart_private.chat_rooms%rowtype; existing heart_private.chat_messages%rowtype;
 mid uuid; batch uuid[]; stamp timestamptz:=clock_timestamp();
 changed boolean:=false; n int; unread int; page jsonb; from_rev bigint; cutoff bigint;
begin
 if not heart_private.is_partner() then raise insufficient_privilege; end if;
 a:=heart_private.member_id(1); b:=heart_private.member_id(2);
 if a is null or b is null or a=b or me not in (a,b) then raise insufficient_privilege; end if;
 partner:=case when me=a then b else a end;
 if op is null or op not in ('status','pair','sync','older','send','ack','read','recall') then
  raise invalid_parameter_value;
 end if;
 if op='pair' then
  insert into heart_private.chat_rooms(first_member,second_member,key_tag) values(a,b,params->>'tag')
   on conflict(first_member,second_member) do nothing;
  changed:=found;
 end if;
 -- Lock through the read so the returned revision and batch always describe the same snapshot.
 select * into r from heart_private.chat_rooms where first_member=a and second_member=b for update;
 if r.id is null then
  if op='status' then return jsonb_build_object('tag',null,'unread',0); end if;
  raise insufficient_privilege;
 end if;
 if op<>'status' and r.key_tag is distinct from params->>'tag' then raise insufficient_privilege; end if;
 if op in ('send','recall') then
  mid:=(params->>'id')::uuid;
  if mid is null then raise invalid_parameter_value; end if;
  select * into existing from heart_private.chat_messages where room=r.id and token=mid;
  if found and existing.sender<>me then raise insufficient_privilege; end if;
  if op='send' then
   if existing.token is null then
    if params->>'sealed' is null then raise invalid_parameter_value; end if;
    insert into heart_private.chat_messages(room,token,sender,nonce,sealed,revision)
     values(r.id,mid,me,params->>'nonce',params->>'sealed',r.revision+1);
    changed:=true;
    -- One generic reminder per unread conversation, not one per line of text.
    delete from heart_private.notices where owner_id=partner and kind='chat' and seen;
    perform heart_private.enqueue_notice(partner,'chat',r.id::text,stamp);
   elsif existing.nonce is distinct from params->>'nonce' or
     (existing.removed is null and existing.sealed is distinct from params->>'sealed') then
    raise invalid_parameter_value;
   end if;
  else
   if existing.token is null then raise insufficient_privilege; end if;
   update heart_private.chat_messages set removed=stamp,sealed=null,revision=r.revision+1
    where room=r.id and token=mid and sender=me and removed is null;
   changed:=found; receiver:=partner;
  end if;
 elsif op in ('ack','read') then
  if jsonb_typeof(params->'ids') is distinct from 'array' or jsonb_array_length(params->'ids')>80 then
   raise invalid_parameter_value;
  end if;
  batch:=array(select jsonb_array_elements_text(params->'ids')::uuid);
  update heart_private.chat_messages set delivered=coalesce(delivered,stamp),
   opened=case when op='read' then stamp else opened end,revision=r.revision+1
   where room=r.id and sender=partner and token=any(batch) and removed is null
    and (delivered is null or (op='read' and opened is null));
  changed:=found;
  if op='read' then receiver:=me; end if;
 end if;
 if changed then
  if receiver is not null and not exists(select 1 from heart_private.chat_messages
    where room=r.id and sender<>receiver and removed is null and opened is null) then
   delete from heart_private.notices where owner_id=receiver and kind='chat' and ref=r.id::text;
  end if;
  update heart_private.chat_rooms set revision=revision+1 where id=r.id returning revision into r.revision;
  update public.heart_chat_tick set revision=revision+1 where singleton;
 end if;
 select count(*) into unread from heart_private.chat_messages
  where room=r.id and sender=partner and removed is null and opened is null;
 if op in ('sync','older') then
  cutoff:=(params->>'before')::bigint;
  from_rev:=(params->>'since')::bigint;
  if op='older' and cutoff is null then raise invalid_parameter_value; end if;
  if op='sync' and from_rev is not null then
   -- A single revision may cover many receipts. Never split one across fetches.
   r.revision:=least(r.revision,from_rev+40);
  else from_rev:=null;
  end if;
  select coalesce(jsonb_agg(jsonb_build_object(
    'id',token,'seq',seq,'mine',sender=me,'sent',sent,'nonce',nonce,'sealed',sealed,
    'delivered',delivered is not null,'read',opened is not null,'removed',removed is not null,
    'readAt',case when sender=me and removed is null then date_trunc('minute',opened) end
   ) order by seq),'[]'::jsonb) into page from (
    select * from heart_private.chat_messages where room=r.id
     and (op<>'older' or seq<cutoff)
     and (from_rev is null or revision>from_rev and revision<=r.revision)
    order by seq desc limit (case when from_rev is null then 40 end)
   ) m;
 end if;
 return jsonb_build_object('tag',r.key_tag,'seat',case when a=me then 1 else 2 end,
  'unread',unread,'changed',changed,'revision',r.revision,'items',page,
  'more',case when from_rev is null then exists(select from heart_private.chat_messages
    where room=r.id and seq<(page->0->>'seq')::bigint)
    else r.revision<(select revision from heart_private.chat_rooms where id=r.id) end);
end $$;
commit;
