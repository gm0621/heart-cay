-- No plaintext, pairing codes, or keys. A new pair of account IDs has a separate room.
begin;
create table heart_private.chat_rooms(
 id uuid primary key default gen_random_uuid(),
 first_member uuid not null, second_member uuid not null,
 unique(first_member,second_member), check(first_member<>second_member),
 key_tag text not null check(key_tag ~ '^[a-f0-9]{64}$'),
 revision bigint not null default 0
);
create table heart_private.chat_messages(
 room uuid not null references heart_private.chat_rooms,
 seq bigint generated always as identity,
 token uuid not null, sender uuid not null,
 nonce text not null check(nonce ~ '^[A-Za-z0-9_-]{16}$'),
 sealed text check(length(sealed) between 23 and 5500 and sealed ~ '^[A-Za-z0-9_-]+$'),
 sent timestamptz not null default clock_timestamp(),
 delivered timestamptz, opened timestamptz, removed timestamptz,
 revision bigint not null,
 primary key(room,seq), unique(room,token), unique(room,nonce),
 check((removed is null)=(sealed is not null))
);
create index chat_changes on heart_private.chat_messages(room,revision);
create index chat_new on heart_private.chat_messages(room,sender) where opened is null and removed is null;
alter table heart_private.chat_rooms enable row level security;
alter table heart_private.chat_messages enable row level security;
revoke all on heart_private.chat_rooms,heart_private.chat_messages from public,anon,authenticated;

-- Realtime publishes only an invalidation counter. Fetch encrypted changes through the member RPC.
create table public.heart_chat_tick(
 singleton boolean primary key default true check(singleton),revision bigint not null default 0
);
insert into public.heart_chat_tick default values;
alter table public.heart_chat_tick enable row level security;
revoke all on public.heart_chat_tick from public,anon,authenticated;
grant select on public.heart_chat_tick to authenticated;
create policy chat_members on public.heart_chat_tick for select to authenticated using ((select heart_private.is_partner()));
do $$ begin
 if exists(select from pg_publication where pubname='supabase_realtime' and not puballtables) then
  alter publication supabase_realtime add table public.heart_chat_tick;
 end if;
end $$;

alter table heart_private.notices drop constraint notices_kind_check;
alter table heart_private.notices add constraint notices_kind_check check(kind in
 ('bottle','letter','reply','capsule','gift','full','miss','hug','beat','arrival','test','thought','invite','answer','chat'));

-- Retain the existing alert implementation, with one more opt-out.
create or replace function public.heart_alert(op text default 'list',params jsonb default '{}')
returns jsonb language plpgsql security definer set search_path='' as $$
begin
 if not heart_private.is_partner() then raise insufficient_privilege; end if;
 if op='set' and params->>'key' in ('invite','answer','chat') then
   if jsonb_typeof(params->'value') is distinct from 'boolean' then raise invalid_parameter_value; end if;
   insert into heart_private.notice_prefs(owner_id) values(auth.uid()) on conflict do nothing;
   update heart_private.notice_prefs set flags=flags||jsonb_build_object(params->>'key',params->'value')
    where owner_id=auth.uid();
   return heart_private.heart_alert('list',params);
 end if;
 return heart_private.heart_alert(op,params);
end $$;

create function public.heart_chat(op text default 'status',params jsonb default '{}')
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
    'delivered',delivered is not null,'read',opened is not null,'removed',removed is not null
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
revoke all on function public.heart_chat(text,jsonb) from public,anon;
grant execute on function public.heart_chat(text,jsonb) to authenticated;
commit;
