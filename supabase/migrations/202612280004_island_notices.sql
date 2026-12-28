-- Additive. No backfill, mail edits, member changes, or changes to the progress RPC.
begin;
create table heart_private.push_config(
 singleton boolean primary key default true check(singleton), public_key text not null
);
create table heart_private.notice_prefs(
 owner_id uuid primary key references auth.users(id) on delete cascade,
 flags jsonb not null default '{"private":true,"quiet":true,"arrival":false}'
);
create table heart_private.push_devices(
 id uuid primary key default gen_random_uuid(),
 owner_id uuid not null references auth.users(id) on delete cascade,
 endpoint text not null unique, keys jsonb not null
);
create table heart_private.notices(
 id uuid primary key default gen_random_uuid(),
 owner_id uuid not null references auth.users(id) on delete cascade,
 kind text not null check(kind in ('bottle','letter','reply','capsule','gift','full','miss','hug','beat','arrival','test')),
 ref text not null, due timestamptz not null default now(), seen boolean not null default false,
 unique(owner_id,kind,ref)
);
create index notice_date on heart_private.notices(owner_id,due desc);
create table heart_private.push_jobs(
 notice uuid references heart_private.notices on delete cascade,
 device uuid references heart_private.push_devices on delete cascade,
 ready timestamptz not null, attempts int not null default 0, lease uuid,
 primary key(notice,device)
);
create index push_due on heart_private.push_jobs(ready);
alter table heart_private.push_config enable row level security;
alter table heart_private.notice_prefs enable row level security;
alter table heart_private.push_devices enable row level security;
alter table heart_private.notices enable row level security;
alter table heart_private.push_jobs enable row level security;
revoke all on heart_private.push_config,heart_private.notice_prefs,heart_private.push_devices,
 heart_private.notices,heart_private.push_jobs from public,anon,authenticated;

create function heart_private.member_id(n int) returns uuid
language sql stable set search_path='' as $$
 select u.id from heart_private.partners p join auth.users u on p.email=lower(u.email)
 where p.slot=n and u.deleted_at is null and u.email_confirmed_at is not null
$$;

create function heart_private.can_show(n heart_private.notices) returns boolean
language sql stable set search_path='' as $$
 select n.due<=now() and (
   n.kind not in ('bottle','letter','reply','capsule') or exists(
    select 1 from public.heart_letters l where l.id::text=n.ref and (l.opens_at is null or l.opens_at<=now())
    and not exists(select 1 from heart_private.bottle_recalls r where r.letter=l.id)
    and not exists(select 1 from heart_private.bottle_hides h where h.letter=l.id and h.viewer=n.owner_id)
   )
 )
$$;

create function heart_private.enqueue_notice(recipient uuid, category text, target text,
 at_time timestamptz default now(), only_device uuid default null) returns void
language plpgsql set search_path='' as $$
declare nid uuid; opts jsonb;
begin
 if recipient is null then return; end if;
 select flags into opts from heart_private.notice_prefs where owner_id=recipient;
 if category='arrival' and not coalesce((opts->>'arrival')::boolean,false) then return; end if;
 insert into heart_private.notices(owner_id,kind,ref,due) values(recipient,category,target,at_time)
 on conflict do nothing returning id into nid;
 if nid is null or not coalesce((opts->>category)::boolean,true) then return; end if;
 insert into heart_private.push_jobs(notice,device,ready)
 select nid,d.id,at_time from heart_private.push_devices d
 where d.owner_id=recipient and (only_device is null or d.id=only_device);
end $$;

create function heart_private.island_notice() returns trigger
language plpgsql security definer set search_path='' as $$
declare a uuid:=heart_private.member_id(1); b uuid:=heart_private.member_id(2); receiver uuid;
begin
 if tg_table_name='heart_letters' then
  receiver:=case new.author when a then b when b then a end;
  perform heart_private.enqueue_notice(receiver,case when new.opens_at is not null then 'capsule'
   when new.parent is not null then 'reply' when new.bottle then 'bottle' else 'letter' end,
   new.id::text,greatest(now(),new.opens_at));
 elsif tg_table_name='vouchers' then
  if old.giver is null and new.giver is not null then
   perform heart_private.enqueue_notice(case new.giver when 1 then b else a end,'gift',new.ticket::text);
  end if;
 elsif tg_table_name='island' then
  if new.steps/10>old.steps/10 then
   perform heart_private.enqueue_notice(a,'full',(new.steps/10)::text);
   perform heart_private.enqueue_notice(b,'full',(new.steps/10)::text);
  end if;
 elsif tg_table_name='islanders' then
  if tg_op='INSERT' or new.seen-old.seen>interval '30 minutes' then
   perform heart_private.enqueue_notice(case new.seat when 1 then b else a end,'arrival',new.seen::text);
  end if;
 end if;
 return new;
end $$;
create trigger mail_notice after insert on public.heart_letters for each row execute function heart_private.island_notice();
create trigger gift_notice after update of giver on heart_private.vouchers for each row execute function heart_private.island_notice();
create trigger round_notice after update of steps on heart_private.island for each row execute function heart_private.island_notice();
create trigger arrival_notice after insert or update of seen on heart_private.islanders for each row execute function heart_private.island_notice();
revoke all on function heart_private.member_id(int),heart_private.can_show(heart_private.notices),
 heart_private.enqueue_notice(uuid,text,text,timestamptz,uuid),heart_private.island_notice() from public,anon,authenticated;

-- The authenticated user supplies neither the recipient nor the text of a push.
create function public.heart_alert(op text default 'list', params jsonb default '{}')
returns jsonb language plpgsql security definer set search_path='' as $$
declare
 me uuid:=auth.uid(); other_id uuid; prefs jsonb; ep text:=params->>'endpoint';
 target text; nid uuid; did uuid; result text:='ok'; rows_json jsonb;
begin
 if not heart_private.is_partner() then raise insufficient_privilege; end if;
 other_id:=case me when heart_private.member_id(1) then heart_private.member_id(2) else heart_private.member_id(1) end;
 if op<>'list' then
  insert into heart_private.notice_prefs(owner_id) values(me) on conflict do nothing;
  perform 1 from heart_private.notice_prefs where owner_id=me for update;
 end if;
 if op='set' then
  if params->>'key' in ('bottle','letter','reply','gift','capsule','miss','hug','full','beat','arrival','private','quiet')
     and jsonb_typeof(params->'value')='boolean' then
   update heart_private.notice_prefs set flags=flags||jsonb_build_object(params->>'key',params->'value') where owner_id=me;
  else raise invalid_parameter_value; end if;
 elsif op='subscribe' then
  if ep is null or length(ep)>1800 or ep !~ '^https://(fcm[.]googleapis[.]com|[a-z0-9-]+[.]notify[.]windows[.]com|updates[.]push[.]services[.]mozilla[.]com|web[.]push[.]apple[.]com)/[a-zA-Z0-9_./%:~+=?-]+$'
    or coalesce(params#>>'{keys,p256dh}','') !~ '^[A-Za-z0-9_-]{87}$'
    or coalesce(params#>>'{keys,auth}','') !~ '^[A-Za-z0-9_-]{22}$' then raise invalid_parameter_value; end if;
  if exists(select 1 from heart_private.push_devices where endpoint=ep and owner_id<>me) then raise insufficient_privilege; end if;
  if (select count(*) from heart_private.push_devices where owner_id=me and endpoint<>ep)>=12 then raise program_limit_exceeded; end if;
  insert into heart_private.push_devices(owner_id,endpoint,keys)
  values(me,ep,jsonb_build_object('p256dh',params#>>'{keys,p256dh}','auth',params#>>'{keys,auth}'))
  on conflict(endpoint) do update set keys=excluded.keys where heart_private.push_devices.owner_id=me
  returning id into did;
  if did is null then raise insufficient_privilege; end if;
 elsif op='off' then
  delete from heart_private.push_devices where endpoint=ep and owner_id=me;
 elsif op='test' then
  select id into did from heart_private.push_devices where endpoint=ep and owner_id=me;
  if did is null then raise insufficient_privilege; end if;
  if exists(select 1 from heart_private.notices where owner_id=me and kind='test' and due>now()-interval '15 seconds') then
   result:='wait';
  else perform heart_private.enqueue_notice(me,'test',gen_random_uuid()::text,now(),did); end if;
 elsif op in ('miss','beat','hug') then
  if other_id is null then raise insufficient_privilege; end if;
  target:=(params->>'id')::uuid::text;
  if target is null then raise invalid_parameter_value; end if;
  if op='hug' then
   if not exists(select 1 from heart_private.notices where id=target::uuid and owner_id=me and kind='miss') then
    raise insufficient_privilege;
   end if;
   update heart_private.notices set seen=true where id=target::uuid and owner_id=me;
  end if;
  if exists(select 1 from heart_private.notices where owner_id=other_id and kind=op and ref=target) then result:='sent';
  elsif exists(select 1 from heart_private.notices where owner_id=other_id and kind=op and due>now()-interval '1 minute') then result:='wait';
  else perform heart_private.enqueue_notice(other_id,op,target); end if;
 elsif op='seen' then
  update heart_private.notices n set seen=true where n.id=(params->>'id')::uuid and n.owner_id=me and heart_private.can_show(n);
 elsif op is distinct from 'list' then raise invalid_parameter_value;
 end if;
 select flags into prefs from heart_private.notice_prefs where owner_id=me;
 select coalesce(jsonb_agg(jsonb_build_object('id',n.id,'kind',n.kind,'ref',n.ref,'at',n.due,'seen',n.seen,
  'replied',n.kind='miss' and exists(select 1 from heart_private.notices h where h.owner_id=other_id and h.kind='hug' and h.ref=n.id::text))
  order by n.due desc),'[]') into rows_json from (
   select * from heart_private.notices m where owner_id=me and heart_private.can_show(m)
   and (kind<>'beat' or due>now()-interval '15 minutes')
   order by due desc limit 30
  ) n;
 return jsonb_build_object('status',result,'items',rows_json,
  'flags',coalesce(prefs,'{"private":true,"quiet":true,"arrival":false}'),
  'key',(select public_key from heart_private.push_config where singleton),
  'enabled',exists(select 1 from heart_private.push_devices where endpoint=ep and owner_id=me));
end $$;
revoke all on function public.heart_alert(text,jsonb) from public,anon;
grant execute on function public.heart_alert(text,jsonb) to authenticated;

-- Claim individual devices with a lease. Recheck membership, visibility and preferences
-- at send time. No letters, names, email addresses or coupon descriptions leave Postgres.
create function public.heart_push_claim() returns jsonb
language plpgsql security definer set search_path='' as $$
declare job record; local_now timestamp:=now() at time zone 'Asia/Taipei';
 batch jsonb:='[]'; ticket uuid; delayed timestamptz;
begin
 delete from heart_private.notices where due<now()-interval '30 days';
 for job in
  select j.*,d.endpoint,d.keys,n.kind,n.due,n.seen,n.owner_id,n.ref,p.flags,
   heart_private.can_show(n) as visible
  from heart_private.push_jobs j join heart_private.push_devices d on j.device=d.id
   join heart_private.notices n on j.notice=n.id and n.owner_id=d.owner_id
   join heart_private.notice_prefs p on p.owner_id=d.owner_id
  where j.ready<=now() order by j.ready limit 24 for update of j skip locked
 loop
  delayed:=null;
  if job.attempts>=5 or job.seen or not job.visible
   or not coalesce(job.owner_id in (heart_private.member_id(1),heart_private.member_id(2)),false)
   or not coalesce((job.flags->>job.kind)::boolean,job.kind<>'arrival')
   or job.due<now()-(case when job.kind in ('beat','arrival','test') then interval '15 minutes' else interval '24 hours' end)
   or (job.kind='gift' and exists(select 1 from heart_private.vouchers v where v.ticket::text=job.ref and v.used is not null))
   or (job.kind in ('bottle','reply','capsule') and exists(select 1 from heart_private.reads where letter::text=job.ref)) then
    delete from heart_private.push_jobs where notice=job.notice and device=job.device;
    continue;
  end if;
  if job.kind<>'test' and coalesce((job.flags->>'quiet')::boolean,true) and
    (local_now::time>='23:00' or local_now::time<'08:00') then
    delayed:=(local_now::date+case when local_now::time>='23:00' then 1 else 0 end+time '08:00') at time zone 'Asia/Taipei';
    update heart_private.push_jobs set ready=delayed where notice=job.notice and device=job.device;
    continue;
  end if;
  ticket:=gen_random_uuid();
  update heart_private.push_jobs set attempts=attempts+1,ready=now()+interval '90 seconds',lease=ticket
   where notice=job.notice and device=job.device;
  batch:=batch||jsonb_build_array(jsonb_build_object('lease',ticket,'endpoint',job.endpoint,'keys',job.keys,
   'id',job.notice,'kind',case when job.kind<>'test' and coalesce((job.flags->>'private')::boolean,true) then 'private' else job.kind end));
 end loop;
 return batch;
end $$;
create function public.heart_push_complete(receipt uuid,outcome text) returns void
language plpgsql security definer set search_path='' as $$
begin
 if outcome='gone' then
  delete from heart_private.push_devices where id in (select device from heart_private.push_jobs where lease=receipt);
 elsif outcome='ok' then delete from heart_private.push_jobs where lease=receipt;
 elsif outcome='retry' then
  update heart_private.push_jobs set lease=null,ready=now()+interval '30 seconds'*power(2,attempts-1) where lease=receipt;
 else raise invalid_parameter_value; end if;
end $$;
revoke all on function public.heart_push_claim(),public.heart_push_complete(uuid,text) from public,anon,authenticated;
grant execute on function public.heart_push_claim(),public.heart_push_complete(uuid,text) to service_role;
commit;
