-- Apply once, after notice_read_all. No historical invitation or reward is replayed.
begin;
-- Freeze only hearts that came from past rounds. Existing and future beats
-- remain in their own counter. Solo progress continues to earn vouchers.
alter table heart_private.island add column paired_hearts bigint not null default 0;
update heart_private.island set paired_hearts=steps/10 where singleton;

create table heart_private.moments (
 id uuid primary key default gen_random_uuid(),
 sender uuid not null, recipient uuid not null check(sender<>recipient),
 gesture text not null check(gesture in ('miss','hug','kiss','walk','pat','lean')),
 day_key date not null, times integer not null default 1 check(times>0),
 created timestamptz not null, answered timestamptz,
 sender_played boolean not null default false, recipient_played boolean not null default false
);
create unique index thought_per_day on heart_private.moments(sender,recipient,day_key) where gesture='miss';
create unique index waiting_moment on heart_private.moments(sender,recipient,gesture)
 where gesture<>'miss' and answered is null;
create table heart_private.moment_requests (
 actor uuid not null, request uuid not null, moment uuid not null references heart_private.moments,
 primary key(actor,request)
);
alter table heart_private.moments enable row level security;
alter table heart_private.moment_requests enable row level security;
revoke all on heart_private.moments,heart_private.moment_requests from public,anon,authenticated;

-- Only a change counter travels over Realtime. Actual data stays behind
-- member-checked RPCs. The local fixture provides the same wake-up via SSE.
create table public.heart_moment_tick (
 singleton boolean primary key default true check(singleton), revision bigint not null default 0
);
insert into public.heart_moment_tick default values;
alter table public.heart_moment_tick enable row level security;
revoke all on public.heart_moment_tick from public,anon,authenticated;
grant select on public.heart_moment_tick to authenticated;
create policy members_only on public.heart_moment_tick for select to authenticated
 using ((select heart_private.is_partner()));
do $$ begin
 if exists(select from pg_publication where pubname='supabase_realtime' and not puballtables) then
   alter publication supabase_realtime add table public.heart_moment_tick;
 end if;
end $$;

-- Thoughts have an inbox marker only, never a delivery job.
alter table heart_private.notices drop constraint notices_kind_check;
alter table heart_private.notices add constraint notices_kind_check check(kind in
 ('bottle','letter','reply','capsule','gift','full','miss','hug','beat','arrival','test','thought','invite','answer'));

-- Preserve the existing RPCs, including their authorization, serialization,
-- and push device ownership checks. Only their public wrappers are callable.
alter function public.heart_alert(text,jsonb) set schema heart_private;
revoke all on function heart_private.heart_alert(text,jsonb) from public,anon,authenticated;
create function public.heart_alert(op text default 'list',params jsonb default '{}')
returns jsonb language plpgsql security definer set search_path='' as $$
begin
 if not heart_private.is_partner() then raise insufficient_privilege; end if;
 if op='set' and params->>'key' in ('invite','answer') then
   if jsonb_typeof(params->'value') is distinct from 'boolean' then raise invalid_parameter_value; end if;
   insert into heart_private.notice_prefs(owner_id) values(auth.uid()) on conflict do nothing;
   update heart_private.notice_prefs set flags=flags||jsonb_build_object(params->>'key',params->'value')
    where owner_id=auth.uid();
   return heart_private.heart_alert('list',params);
 end if;
 return heart_private.heart_alert(op,params);
end $$;
revoke all on function public.heart_alert(text,jsonb) from public,anon;
grant execute on function public.heart_alert(text,jsonb) to authenticated;

alter function public.heart_island(text,uuid,text,boolean) set schema heart_private;
revoke all on function heart_private.heart_island(text,uuid,text,boolean) from public,anon,authenticated;
create function public.heart_island(
 op text default 'visit',token uuid default null,detail text default '',full_view boolean default false
) returns jsonb language plpgsql security definer set search_path='' as $$
declare result jsonb; history jsonb;
begin
 result:=heart_private.heart_island(op,token,detail,full_view);
 result:=result||jsonb_build_object('hearts',(select paired_hearts+beats from heart_private.island where singleton));
 if full_view then
   -- A completed moment IS the dated memory. No separate insert to duplicate.
   select coalesce(jsonb_agg(jsonb_build_object('kind','paired','at',answered,'gesture',gesture,'event',id)
    order by answered desc),'[]'::jsonb) into history from heart_private.moments
    where answered is not null and auth.uid() in (sender,recipient)
     and sender in (heart_private.member_id(1),heart_private.member_id(2))
     and recipient in (heart_private.member_id(1),heart_private.member_id(2));
   result:=jsonb_set(result,'{memories}',(result->'memories')||history);
 end if;
 return result;
end $$;
revoke all on function public.heart_island(text,uuid,text,boolean) from public,anon;
grant execute on function public.heart_island(text,uuid,text,boolean) to authenticated;

create function public.heart_moment(op text default 'list', gesture_key text default null, token uuid default null)
returns jsonb language plpgsql security definer set search_path='' as $$
declare
 me uuid:=auth.uid(); other_id uuid; m heart_private.moments%rowtype;
 stamp timestamptz; today date; changed boolean:=false; status text:='ok';
 results jsonb; pref jsonb; channel text;
begin
 if not heart_private.is_partner() then raise insufficient_privilege; end if;
 other_id:=case me when heart_private.member_id(1) then heart_private.member_id(2) else heart_private.member_id(1) end;
 if other_id is null or me=other_id then raise insufficient_privilege; end if;
 if op is distinct from 'list' then
   if token is null then raise invalid_parameter_value; end if;
   perform 1 from heart_private.island where singleton for update;
 end if;
 stamp:=clock_timestamp(); today:=(stamp at time zone 'Asia/Taipei')::date;
 if op='send' then
   if gesture_key is null or gesture_key not in ('miss','hug','kiss','walk','pat','lean') then
    raise invalid_parameter_value;
   end if;
   select x.* into m from heart_private.moment_requests r join heart_private.moments x on x.id=r.moment
    where r.actor=me and r.request=token and x.recipient=other_id;
   if found then
     status:='repeat';
   else
     select * into m from heart_private.moments where sender=me and recipient=other_id and gesture=gesture_key
      and case when gesture_key='miss' then day_key=today else answered is null end;
     if not found then
       insert into heart_private.moments(sender,recipient,gesture,day_key,created)
        values(me,other_id,gesture_key,today,stamp) returning * into m;
       if gesture_key='miss' then
         insert into heart_private.notices(owner_id,kind,ref,due) values(other_id,'thought',m.id::text,stamp);
       else channel:='invite';
       end if;
       changed:=true;
     elsif gesture_key='miss' then
       update heart_private.moments set times=times+1 where id=m.id returning * into m;
       changed:=true;
     else status:='merged';
     end if;
     insert into heart_private.moment_requests values(me,token,m.id);
   end if;
 elsif op='answer' then
   select * into m from heart_private.moments where id=token and recipient=me and sender=other_id;
   if not found then raise insufficient_privilege; end if;
   if m.answered is null then
     update heart_private.moments set answered=stamp where id=m.id returning * into m;
     update heart_private.island set paired_hearts=paired_hearts+1 where singleton;
     update heart_private.notices set seen=true where owner_id=me and kind in ('thought','invite') and ref=m.id::text;
     channel:='answer';changed:=true;
   else status:='repeat';
   end if;
 elsif op='played' then
   update heart_private.moments set sender_played=sender_played or sender=me,
    recipient_played=recipient_played or recipient=me
    where id=token and answered is not null and me in (sender,recipient) and other_id in (sender,recipient)
    returning * into m;
   if not found then raise insufficient_privilege; end if;
   update heart_private.notices set seen=true where owner_id=me and kind='answer' and ref=m.id::text;
 elsif op is distinct from 'list' then raise invalid_parameter_value;
 end if;
 if channel is not null then
   -- Carry forward opt-outs from the older miss / hug channels until the
   -- member explicitly chooses a preference for the corresponding new type.
   select flags into pref from heart_private.notice_prefs where owner_id=other_id;
   if coalesce((pref->>channel)::boolean,(pref->>(case channel when 'invite' then 'miss' else 'hug' end))::boolean,true) then
     perform heart_private.enqueue_notice(other_id,channel,m.id::text,stamp);
   else
     insert into heart_private.notices(owner_id,kind,ref,due) values(other_id,channel,m.id::text,stamp);
   end if;
 end if;
 if changed then update public.heart_moment_tick set revision=revision+1 where singleton; end if;
 -- Independent of the rolling notice window, including after "read all".
 select coalesce(jsonb_agg(jsonb_build_object('id',x.id,'gesture',x.gesture,'mine',x.sender=me,
   'day',x.day_key,'times',x.times,'answered',x.answered,'played',
   case when x.sender=me then x.sender_played else x.recipient_played end)
   order by coalesce(x.answered,x.created) desc),'[]'::jsonb) into results
 from heart_private.moments x where me in (x.sender,x.recipient) and other_id in (x.sender,x.recipient)
 and (x.answered is null or not (case when x.sender=me then x.sender_played else x.recipient_played end)
   or (x.gesture='miss' and x.day_key=today));
 return jsonb_build_object('status',status,'items',results,'today',today,'now',clock_timestamp(),
    'event',m.id,'times',m.times,'changed',changed);
end $$;
revoke all on function public.heart_moment(text,text,uuid) from public,anon;
grant execute on function public.heart_moment(text,text,uuid) to authenticated;
commit;
