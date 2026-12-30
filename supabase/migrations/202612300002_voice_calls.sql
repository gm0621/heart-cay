-- Transient WebRTC rendezvous for the existing paired chat. No audio, ICE
-- candidates in cleartext, or long-lived credentials. No historical backfill.
begin;
set local lock_timeout='5s';
create table heart_private.voice_calls(
 id uuid primary key, room uuid not null references heart_private.chat_rooms(id),
 caller uuid not null, recipient uuid not null, source uuid not null, sink uuid,
 offer jsonb, answer jsonb, state text not null default 'ringing'
  check(state in ('ringing','talking','declined','missed','ended')),
 expires timestamptz not null, caller_live timestamptz, recipient_live timestamptz,
 relay boolean not null default false,
 check(caller<>recipient)
);
alter table heart_private.voice_calls enable row level security;
revoke all on heart_private.voice_calls from public,anon,authenticated;
create unique index voice_live on heart_private.voice_calls(room) where state in ('ringing','talking');
create index voice_expiry on heart_private.voice_calls(expires);
alter table heart_private.notices drop constraint notices_kind_check;
alter table heart_private.notices add constraint notices_kind_check check(kind in
 ('bottle','letter','reply','capsule','gift','full','miss','hug','beat','arrival','test','thought','invite','answer','chat','voice','missed'));

-- Expiry is also checked by the existing delivery worker. A deferred ring
-- never becomes a morning call. Only a missed-call row remains in the feed.
create function heart_private.finish_voice(c heart_private.voice_calls, reason text) returns void
language plpgsql set search_path='' as $$
begin
 update heart_private.voice_calls set state=reason,offer=null,answer=null,expires=clock_timestamp()+interval '2 minutes'
 where id=c.id;
 if reason='missed' then
  delete from heart_private.push_jobs where notice in
   (select id from heart_private.notices where kind='voice' and ref=c.id::text);
  update heart_private.notices set kind='missed',seen=false where kind='voice' and ref=c.id::text;
 else
  delete from heart_private.notices where kind='voice' and ref=c.id::text;
 end if;
 update public.heart_chat_tick set revision=revision+1 where singleton;
end $$;

create function heart_private.expire_voice() returns void language plpgsql set search_path='' as $$
declare c heart_private.voice_calls;
begin
 for c in select * from heart_private.voice_calls where expires<=clock_timestamp() for update loop
  if c.state in ('ringing','talking') then
   perform heart_private.finish_voice(c,case when c.state='ringing' then 'missed' else 'ended' end);
  else delete from heart_private.voice_calls where id=c.id;
  end if;
 end loop;
end $$;
revoke all on function heart_private.finish_voice(heart_private.voice_calls,text),heart_private.expire_voice() from public,anon,authenticated;

-- Preserve the original dispatcher, including private notifications, leases,
-- quiet hours, device ownership and all existing notice preferences.
alter function public.heart_push_claim() set schema heart_private;
revoke all on function heart_private.heart_push_claim() from public,anon,authenticated,service_role;
create function public.heart_push_claim() returns jsonb language plpgsql security definer set search_path='' as $$
declare batch jsonb;
begin
 perform heart_private.expire_voice();
 batch:=heart_private.heart_push_claim();
 return coalesce((select jsonb_agg(case when n.kind='voice' then
    item||jsonb_build_object('ringTTL',greatest(1,floor(extract(epoch from c.expires-clock_timestamp()))::int))
    else item end)
   from jsonb_array_elements(batch) as item
   join heart_private.notices n on n.id=(item->>'id')::uuid
   left join heart_private.voice_calls c on n.kind='voice' and c.id::text=n.ref
   where n.kind<>'voice' or (c.state='ringing' and c.expires>clock_timestamp())), '[]'::jsonb);
end $$;
revoke all on function public.heart_push_claim() from public,anon,authenticated;
grant execute on function public.heart_push_claim() to service_role;

create or replace function public.heart_alert(op text default 'list',params jsonb default '{}')
returns jsonb language plpgsql security definer set search_path='' as $$
begin
 if not heart_private.is_partner() then raise insufficient_privilege; end if;
 perform heart_private.expire_voice();
 if op='set' and params->>'key' in ('invite','answer','chat','voice') then
  if jsonb_typeof(params->'value') is distinct from 'boolean' then raise invalid_parameter_value; end if;
  insert into heart_private.notice_prefs(owner_id) values(auth.uid()) on conflict do nothing;
  update heart_private.notice_prefs set flags=flags||jsonb_build_object(params->>'key',params->'value')
   where owner_id=auth.uid();
  return heart_private.heart_alert('list',params);
 end if;
 return heart_private.heart_alert(op,params);
end $$;

create function public.heart_voice(op text default 'status',params jsonb default '{}') returns jsonb
language plpgsql security definer set search_path='' as $$
declare
 me uuid:=auth.uid(); a uuid:=heart_private.member_id(1); b uuid:=heart_private.member_id(2);
 room_id uuid; peer uuid; c heart_private.voice_calls; client uuid:=(params->>'device')::uuid;
 token uuid:=(params->>'id')::uuid; packet jsonb:=params->'packet'; stamp timestamptz;
 changed boolean:=false; mine boolean;
begin
 if not heart_private.is_partner() or a is null or b is null or me not in (a,b) or client is null then
  raise insufficient_privilege;
 end if;
 if op is null or op not in ('status','dial','answer','decline','end','live','relay')
    or (op<>'status' and token is null) then raise invalid_parameter_value; end if;
 peer:=case when me=a then b else a end;
 select id into room_id from heart_private.chat_rooms where first_member=a and second_member=b
  and key_tag=params->>'tag' for update;
 if not found then raise insufficient_privilege; end if;
 if op in ('dial','answer') and (jsonb_typeof(packet) is distinct from 'object'
   or coalesce(packet->>'nonce','') !~ '^[a-zA-Z0-9_-]{16}$'
   or length(coalesce(packet->>'sealed','')) not between 24 and 32000
   or packet->>'sealed' !~ '^[a-zA-Z0-9_-]+$') then raise invalid_parameter_value; end if;
 perform heart_private.expire_voice();
 stamp:=clock_timestamp();
 select * into c from heart_private.voice_calls where room=room_id
   and (case when token is null then state in ('ringing','talking') else id=token end) for update;
 if op='dial' and c.id is null then
  if exists(select 1 from heart_private.voice_calls where room=room_id and state in ('ringing','talking')) then
   return jsonb_build_object('state','busy');
  end if;
  insert into heart_private.voice_calls(id,room,caller,recipient,source,offer,expires)
   values(token,room_id,me,peer,client,jsonb_build_object('nonce',packet->>'nonce','sealed',packet->>'sealed'),
      stamp+interval '45 seconds') returning * into c;
  perform heart_private.enqueue_notice(peer,'voice',token::text,stamp);
  changed:=true;
 elsif c.id is null then return jsonb_build_object('state','idle');
 end if;
 mine:=me=c.caller;
 if (mine and c.source<>client) or (not mine and c.sink is not null and c.sink<>client) then
  return jsonb_build_object('state','elsewhere');
 end if;
 if (op='dial' and not mine) or (mine and op in ('answer','decline')) then raise insufficient_privilege; end if;
 if op='answer' and c.state='ringing' then
  update heart_private.voice_calls set sink=client,offer=null,answer=jsonb_build_object('nonce',packet->>'nonce','sealed',packet->>'sealed'),
   state='talking',caller_live=stamp,recipient_live=stamp,expires=stamp+interval '60 seconds'
   where id=token returning * into c;
  delete from heart_private.notices where kind='voice' and ref=token::text;
  changed:=true;
 elsif op='relay' and c.state='talking' and not c.relay then
  update heart_private.voice_calls set relay=true where id=token returning * into c;
  changed:=true;
 elsif op='live' and c.state='talking' then
  if mine then c.caller_live:=stamp; else c.recipient_live:=stamp; end if;
  update heart_private.voice_calls set caller_live=c.caller_live,recipient_live=c.recipient_live,
   expires=least(c.caller_live,c.recipient_live)+interval '60 seconds',
   answer=case when mine then null else answer end where id=token returning * into c;
 elsif (op='decline' and c.state='ringing') or (op='end' and (c.state='talking' or (mine and c.state='ringing'))) then
  c.state:=case when op='decline' then 'declined' when c.state='ringing' then 'missed' else 'ended' end;
  perform heart_private.finish_voice(c,c.state);
  return jsonb_build_object('state',c.state,'changed',true);
 end if;
 if changed then update public.heart_chat_tick set revision=revision+1 where singleton; end if;
 return jsonb_build_object('state',c.state,'id',c.id,'mine',mine,'changed',changed,
  'relay',c.relay and c.state='talking','seat',case when me=a then 1 else 2 end,
  'remaining',ceil(extract(epoch from c.expires-stamp)),
  'packet',case when mine then c.answer else c.offer end);
end $$;
revoke all on function public.heart_voice(text,jsonb) from public,anon;
grant execute on function public.heart_voice(text,jsonb) to authenticated;
notify pgrst,'reload schema';
commit;
