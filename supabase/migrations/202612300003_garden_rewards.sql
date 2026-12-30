-- Upgrade in one transaction. Old tickets, read states, heart totals, message
-- ciphertext and pair membership stay in place. No repeat rewards on replay.
begin;
set local lock_timeout='5s';
create function heart_private.garden_today() returns date language sql stable set search_path=''
 as $$ select (now() at time zone 'Asia/Taipei')::date $$;
create table heart_private.garden(
 singleton boolean primary key default true check(singleton),
 hearts bigint not null, sugar integer not null check(sugar between 0 and 100),
 mutual boolean not null default false, streak integer not null default 0,
 previous text, dates jsonb not null default '{}', agreed integer not null default 0,
 checked date, revision int not null default 0
);
-- Snapshot the shared progress under the same row lock used by both seats.
-- Do not roll out a partially initialized garden or run any member RPC.
do $$
begin
 perform 1 from heart_private.island where singleton for update;
 if not found or (select count(*) from heart_private.partners)<>2 then
  raise exception 'Unexpected shared garden state';
 end if;
 if exists(select 1 from heart_private.voice_calls where state in ('ringing','talking') and expires>clock_timestamp()) then
  raise exception 'Call in progress';
 end if;
end $$;
insert into heart_private.garden(hearts,sugar)
 select paired_hearts+beats,steps%10*10 from heart_private.island where singleton;
create table heart_private.garden_days(
 day date primary key, tasks jsonb not null default '{}',
 total integer not null default 0 check(total between 0 and 20), speakers integer not null default 0
);
create table heart_private.wraps(
 code text primary key, occasion text not null, due date not null,
 target int check(target in (1,2)), title text not null, wishes text,
 tier text not null, ready integer not null default 0,
 ticket bigint unique references heart_private.vouchers(ticket)
);
alter table heart_private.vouchers add column tier text, add column label text,
 add column wishes text, add column occasion text, add column opened_mask integer not null default 3;
alter table heart_private.garden enable row level security;
alter table heart_private.garden_days enable row level security;
alter table heart_private.wraps enable row level security;
revoke all on heart_private.garden,heart_private.garden_days,heart_private.wraps from public,anon,authenticated;

-- Draw only on a completed round. An exceptional wish needs both opt-ins.
create function heart_private.harvest() returns void language plpgsql set search_path='' as $$
declare
 g heart_private.garden; roll float:=random(); quality text; choices text[]; label_text text;
begin
 select * into strict g from heart_private.garden for update;
 if roll>=.99 and g.agreed=3 then
  quality:='special'; choices:=array['一日公主券','願望實現券'];
 elsif roll>=.9 or g.streak>=9 then
  quality:='rare'; choices:=array['電影約會券','指定晚餐券','海邊約會券'];
 elsif roll>=.65 then
  quality:='sweet'; choices:=array['甜點券','飲料券','肩頸按摩券'];
 else
  quality:='daily'; choices:=array['抱抱券','親親券','摸摸頭券'];
 end if;
 if g.previous is not null then choices:=array_remove(choices,g.previous); end if;
 label_text:=choices[1+floor(random()*cardinality(choices))::int];
 insert into heart_private.vouchers(kind,earned,tier,label,opened_mask)
 values(case label_text when '親親券' then 1 when '甜點券' then 2 when '肩頸按摩券' then 3
  when '電影約會券' then 4 when '海邊約會券' then 6 else 0 end,clock_timestamp(),quality,label_text,0);
 update heart_private.garden set hearts=hearts+1,previous=label_text,
  streak=case when quality in ('rare','special') then 0 else streak+1 end, mutual=false;
 insert into heart_private.keepsakes(kind,happened,first_only) values('full',clock_timestamp(),'full')
  on conflict(first_only) do nothing;
end $$;

-- Lock the same singleton before all contributions, including device imports.
create function heart_private.add_sugar(amount int, reciprocal boolean) returns void
language plpgsql set search_path='' as $$
declare g heart_private.garden; next_points integer; rounds bigint;
begin
 select steps/10 into strict rounds from heart_private.island where singleton for update;
 select * into strict g from heart_private.garden for update;
 next_points:=g.sugar+amount;
 if next_points>=100 and (g.mutual or reciprocal) then
  perform heart_private.harvest();
  rounds:=rounds+1;
  next_points:=next_points-100;
 else
  next_points:=least(100,next_points);
  if reciprocal then update heart_private.garden set mutual=true; end if;
 end if;
 update heart_private.garden set sugar=next_points;
 -- Retain tenth-steps for old readers and the original round notice trigger.
 update heart_private.island set steps=rounds*10+least(9,next_points/10) where singleton;
end $$;
create or replace function heart_private.credit_sweetness(local_steps int, interaction boolean)
returns heart_private.island language plpgsql set search_path='' as $$
declare r heart_private.island;
begin
 select * into strict r from heart_private.island where singleton for update;
 if not interaction and local_steps between 1 and 10 and local_steps>r.legacy then
  update heart_private.island set legacy=local_steps where singleton;
  perform heart_private.add_sugar(10*(local_steps-r.legacy),false);
 end if;
 select * into strict r from heart_private.island where singleton;
 return r;
end $$;
create function heart_private.garden_event(task text, speaker int default 0) returns void
language plpgsql set search_path='' as $$
declare
 today date:=heart_private.garden_today(); rec heart_private.garden_days; amount int; change int;
begin
 perform 1 from heart_private.island where singleton for update;
 insert into heart_private.garden_days(day) values(today) on conflict do nothing;
 select * into strict rec from heart_private.garden_days where day=today for update;
 if rec.tasks ? task then return; end if;
 if task='chat' then
  update heart_private.garden_days set speakers=speakers|speaker where day=today returning * into rec;
  if rec.speakers<>3 then return; end if;
 end if;
 amount:=case when task in ('invite','chat') then 5 when task in ('answer','beat','bottle','voice') then 10 end;
 if amount is null then raise invalid_parameter_value; end if;
 change:=least(20-rec.total,amount);
 -- A one-sided invitation cannot finish a round alone. Let the first
 -- reciprocal event cross the line and carry its excess into the next round.
 if task='invite' and exists(select from heart_private.garden where sugar>=95 and not mutual) then
  change:=0;
 end if;
 update heart_private.garden_days set tasks=tasks||jsonb_build_object(task,change),total=total+change where day=today;
 -- A reciprocal action still unlocks held progress at the daily cap.
 perform heart_private.add_sugar(change,task<>'invite');
end $$;
alter table heart_private.voice_calls add column both_since timestamptz, add column counted boolean not null default false;
create function heart_private.garden_trigger() returns trigger language plpgsql security definer set search_path='' as $$
begin
 if tg_table_name='moments' then
  if tg_op='INSERT' then perform heart_private.garden_event('invite');
  elsif old.answered is null and new.answered is not null then perform heart_private.garden_event('answer'); end if;
 elsif tg_table_name='reads' then
  if exists(select from public.heart_letters where id=new.letter and bottle and author<>auth.uid()) then
   perform heart_private.garden_event('bottle');
  end if;
 elsif tg_table_name='chat_messages' then
  perform heart_private.garden_event('chat',case when new.sender=heart_private.member_id(1) then 1 else 2 end);
 elsif tg_table_name='keepsakes' then
  if new.kind='beat' then perform heart_private.garden_event('beat'); end if;
 elsif tg_table_name='voice_calls' then
  if old.state='talking' and new.state='talking' and not new.counted then
   if new.caller_live<>old.caller_live or new.recipient_live<>old.recipient_live then
    if new.both_since is null and new.caller_live<>new.recipient_live then
     new.both_since:=greatest(new.caller_live,new.recipient_live);
    end if;
    if least(new.caller_live,new.recipient_live)>=new.both_since+interval '5 minutes' then
     perform heart_private.garden_event('voice');
     new.counted:=true;
    end if;
   end if;
  end if;
 end if;
 return new;
end $$;
create trigger garden_moment after insert or update of answered on heart_private.moments for each row execute function heart_private.garden_trigger();
create trigger garden_bottle after insert on heart_private.reads for each row execute function heart_private.garden_trigger();
create trigger garden_chat after insert on heart_private.chat_messages for each row execute function heart_private.garden_trigger();
create trigger garden_beat after insert on heart_private.keepsakes for each row execute function heart_private.garden_trigger();
create trigger garden_call before update of caller_live,recipient_live on heart_private.voice_calls for each row execute function heart_private.garden_trigger();

-- Replies now contribute via garden_moment. No second heart per reply.
create or replace function public.heart_moment(op text default 'list', gesture_key text default null, token uuid default null)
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
 stamp:=clock_timestamp(); today:=heart_private.garden_today();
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

-- Annual calendar. Only the two partners can see dates. The server decides
-- eligibility, never a client clock. The local fixture replaces garden_today.
create function heart_private.festival(d date) returns text language sql immutable set search_path='' as $$
 select coalesce(case to_char(d,'MMDD')
  when '0101' then '元旦' when '0214' then '情人節' when '0314' then '白色情人節'
  when '0520' then '我愛你日' when '1031' then '萬聖節' when '1225' then '聖誕節' when '1231' then '跨年夜' end,
  (select case d when spring then '春節' when stars then '七夕' when moon then '中秋節' end
   from (values
-- Gregorian equivalents of lunar 1/1, 7/7 and 8/15. HKO calendar tables.
-- https://www.hko.gov.hk/en/gts/time/conversion.htm
    (date '2026-02-17',date '2026-08-19',date '2026-09-25'),
    (date '2027-02-06',date '2027-08-08',date '2027-09-15'),
    (date '2028-01-26',date '2028-08-26',date '2028-10-03'),
    (date '2029-02-13',date '2029-08-16',date '2029-09-22'),
    (date '2030-02-03',date '2030-08-05',date '2030-09-12'),
    (date '2031-01-23',date '2031-08-24',date '2031-10-01'),
    (date '2032-02-11',date '2032-08-12',date '2032-09-19'),
    (date '2033-01-31',date '2033-08-01',date '2033-09-08'),
    (date '2034-02-19',date '2034-08-20',date '2034-09-27'),
    (date '2035-02-08',date '2035-08-10',date '2035-09-16'),
    (date '2036-01-28',date '2036-08-28',date '2036-10-04'),
    (date '2037-02-15',date '2037-08-17',date '2037-09-24'),
    (date '2038-02-04',date '2038-08-07',date '2038-09-13'),
    (date '2039-01-24',date '2039-08-26',date '2039-10-02'),
    (date '2040-02-12',date '2040-08-14',date '2040-09-20'),
    (date '2041-02-01',date '2041-08-03',date '2041-09-10'),
    (date '2042-01-22',date '2042-08-22',date '2042-09-28'),
    (date '2043-02-10',date '2043-08-11',date '2043-09-17'),
    (date '2044-01-30',date '2044-07-31',date '2044-10-05'),
    (date '2045-02-17',date '2045-08-19',date '2045-09-25'),
    (date '2046-02-06',date '2046-08-08',date '2046-09-15'),
    (date '2047-01-26',date '2047-08-27',date '2047-10-04'),
    (date '2048-02-14',date '2048-08-16',date '2048-09-22'),
    (date '2049-02-02',date '2049-08-05',date '2049-09-11'),
    (date '2050-01-23',date '2050-08-23',date '2050-09-30')
   ) as lunar(spring,stars,moon) where d in (spring,stars,moon)))
$$;
create function heart_private.on_date(d date, md text) returns boolean language sql immutable set search_path='' as $$
 select coalesce(to_char(d,'MM-DD')=right(md,5) or
  (right(md,5)='02-29' and to_char(d,'MM-DD')='02-28' and extract(month from d+1)=3),false)
$$;
create function heart_private.birthday_options() returns text[] language sql immutable set search_path='' as $$
 select array['今日我最大券','生日願望券','生日大餐券','真心告白券','神祕驚喜券']
$$;
create function heart_private.plan_days(today date) returns void language plpgsql set search_path='' as $$
declare g heart_private.garden; d date; y text; feast text; days int; anniversary date;
 name text; recipient int; key text;
begin
 select * into strict g from heart_private.garden for update;
 if g.checked>=today then return; end if;
 d:=coalesce(g.checked+1,today);
 while d<=today loop
  y:=to_char(d,'YYYY');
  feast:=heart_private.festival(d);
  name:=case feast when '元旦' then '新年願望券' when '情人節' then '浪漫約會券'
    when '七夕' then '星空約會券' when '聖誕節' then '聖誕交換禮物券' end;
  if name is not null then
   insert into heart_private.wraps(code,occasion,due,title,tier)
    values('fest-'||y||feast,y||' '||feast,d,name,'holiday') on conflict do nothing;
  end if;
  for recipient in 1..2 loop
   if heart_private.on_date(d,g.dates->>('birth'||recipient)) then
    key:='birth-'||recipient||'-'||y;
    insert into heart_private.wraps(code,occasion,due,title,tier,target)
     values(key,y||' 生日',d,(heart_private.birthday_options())[1+floor(random()*5)::int],'birthday',recipient)
     on conflict do nothing;
   end if;
  end loop;
  days:=d-(g.dates->>'start')::date+1;
  name:=case days when 100 then '百日甜蜜券' when 365 then '一週年紀念券'
   when 520 then '我愛你告白券' when 999 then '長長久久券' when 1314 then '一生一世券' end;
  if name is not null then
   insert into heart_private.wraps(code,occasion,due,title,tier)
    values('once-'||days,'相伴第 '||days||' 天',d,name,'eternal') on conflict do nothing;
  end if;
  anniversary:=coalesce(g.dates->>'wedding',g.dates->>'start')::date;
  if anniversary<d and heart_private.on_date(d,anniversary::text)
    and (g.dates ? 'wedding' or d-anniversary>366) then
   insert into heart_private.wraps(code,occasion,due,title,tier)
    values('year-'||y,y||case when g.dates ? 'wedding' then ' 結婚紀念日' else ' 相戀紀念日' end,d,'雙人旅行券','eternal') on conflict do nothing;
  end if;
  d:=d+1;
 end loop;
 update heart_private.garden set checked=today;
end $$;
create function heart_private.deliver_wraps(today date) returns void language plpgsql set search_path='' as $$
declare w heart_private.wraps; new_ticket bigint;
begin
 for w in select * from heart_private.wraps where ticket is null and due<=today and (target is not null or ready=3)
  order by due,code for update loop
  insert into heart_private.vouchers(kind,earned,giver,given,tier,label,wishes,occasion,opened_mask)
  values(5,clock_timestamp(),3-w.target,case when w.target is not null then clock_timestamp() end,
   w.tier,w.title,w.wishes,w.occasion,coalesce(3-w.target,0)) returning ticket into new_ticket;
  update heart_private.wraps set ticket=new_ticket where code=w.code;
 end loop;
end $$;

-- The RPC never returns an unreleased title, selection or note to its recipient.
create function heart_private.garden_command(op text, args jsonb, token uuid, me int, today date) returns boolean
language plpgsql set search_path='' as $$
declare
 g heart_private.garden; plan jsonb:='{}'; k text; val text; opts text[]:=heart_private.birthday_options();
 target_seat int:=3-me; due_day date; code_key text; name text:=trim(args->>'title'); msg text:=trim(coalesce(args->>'wishes',''));
begin
 if token is null or args is null or jsonb_typeof(args)<>'object' then raise invalid_parameter_value; end if;
 select * into strict g from heart_private.garden for update;
 insert into heart_private.island_actions values(me,token) on conflict do nothing;
 if not found then return false; end if;
 if op='dates' then
  if (args->>'revision')::int is distinct from g.revision then return false; end if;
  foreach k in array array['birth1','birth2','start','wedding'] loop
   val:=nullif(args->>k,'');
   if val is null then continue; end if;
   if k like 'birth%' then
    if val !~ '^[0-9]{2}-[0-9]{2}$' or to_char(('2000-'||val)::date,'MM-DD')<>val then raise invalid_parameter_value; end if;
   elsif val !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$' or val::date not between date '1900-01-01' and today then
    raise invalid_parameter_value;
   end if;
   plan:=plan||jsonb_build_object(k,val);
  end loop;
  if exists(select from heart_private.wraps where tier='birthday' and ticket is null and due>today
    and (plan->>('birth'||target)) is distinct from (g.dates->>('birth'||target))) then return false; end if;
  update heart_private.garden set dates=plan,revision=revision+1,checked=today-1,
   agreed=case when args->'agree'='true'::jsonb then agreed|me else agreed&(3-me) end;
  perform heart_private.plan_days(today);
 elsif op in ('craft','birthday') then
  if coalesce(char_length(name),0) not between 1 and 30 or char_length(msg)>140 then raise invalid_parameter_value; end if;
  if op='birthday' then
   val:=g.dates->>('birth'||target_seat);
   if val is null or not(name=any(opts)) then raise invalid_parameter_value; end if;
   due_day:=today+1;
   while not heart_private.on_date(due_day,val) loop due_day:=due_day+1; end loop;
   code_key:='birth-'||target_seat||'-'||to_char(due_day,'YYYY');
   insert into heart_private.wraps(code,occasion,due,title,wishes,tier,target)
    values(code_key,to_char(due_day,'YYYY')||' 生日',due_day,name,msg,'birthday',target_seat)
    on conflict(code) do update set title=excluded.title,wishes=excluded.wishes
     where heart_private.wraps.ticket is null and heart_private.wraps.due>today;
  else
   due_day:=(args->>'due')::date;
   if due_day is null or due_day<today or due_day>today+3660 then raise invalid_parameter_value; end if;
   insert into heart_private.wraps(code,occasion,due,title,wishes,tier,target)
    values('craft-'||me||'-'||token,'親手製作',due_day,name,msg,'custom',target_seat);
  end if;
 elsif op='unwrap' then
  update heart_private.wraps set ready=ready|me where code=args->>'code' and target is null
   and ticket is null and due<=today and (ready&me)=0;
  if not found then return false; end if;
 elsif op='ack' then
  update heart_private.vouchers set opened_mask=opened_mask|me where ticket=(args->>'id')::bigint and (opened_mask&me)=0;
  return found;
 else raise invalid_parameter_value;
 end if;
 update public.heart_moment_tick set revision=revision+1 where singleton;
 return true;
end $$;
create or replace function public.heart_island(
 op text default 'visit', token uuid default null, detail text default '', full_view boolean default false
) returns jsonb language plpgsql security definer set search_path='' as $$
declare
 me int; g heart_private.garden; daily heart_private.garden_days; today date:=heart_private.garden_today();
 more boolean:=op in ('dates','craft','birthday','unwrap','ack'); ok boolean; result jsonb; feast text;
begin
 if not heart_private.is_partner() then raise insufficient_privilege; end if;
 me:=case auth.uid() when heart_private.member_id(1) then 1 when heart_private.member_id(2) then 2 end;
 if me is null then raise insufficient_privilege; end if;
 result:=heart_private.heart_island(case when more then 'visit' else op end,token,detail,full_view);
 perform heart_private.plan_days(today);
 if more then
  ok:=heart_private.garden_command(op,detail::jsonb,token,me,today);
  result:=result||jsonb_build_object('done',ok);
 end if;
 perform heart_private.deliver_wraps(today);
 select * into strict g from heart_private.garden;
 select * into daily from heart_private.garden_days where day=today;
 feast:=heart_private.festival(today);
 if heart_private.on_date(today,g.dates->>'birth1') or heart_private.on_date(today,g.dates->>'birth2') then feast:='生日'; end if;
 result:=result||jsonb_build_object('seat',me,'today',today,'feast',feast,'start',g.dates->>'start',
  'hearts',g.hearts,'points',g.sugar,'mutual',g.mutual,'earned',coalesce(daily.total,0),
  'tasks',coalesce(daily.tasks,'{}'::jsonb),'speakers',coalesce(daily.speakers,0),
  'presents',exists(select from heart_private.wraps where ticket is null and due<=today)
   or exists(select from heart_private.vouchers where (opened_mask&me)=0));
 if full_view then
  result:=result||jsonb_build_object(
   'dates',g.dates,'revision',g.revision,'wishesOn',(g.agreed&me)<>0,'bothAgreed',g.agreed=3,
   'birthdays',heart_private.birthday_options(),
   'boxes',coalesce((select jsonb_agg(jsonb_build_object('code',code,'day',due,'occasion',occasion,
     'mine',(ready&me)<>0,'theirs',(ready&(3-me))<>0) order by due,code)
     from heart_private.wraps where due<=today and target is null and ticket is null),'[]'),
   'outgoing',coalesce((select jsonb_agg(jsonb_build_object('title',title,'day',due,'tier',tier,'wishes',wishes) order by due)
     from heart_private.wraps where ticket is null and target=3-me and due>today),'[]'),
   'tickets',coalesce((select jsonb_agg(jsonb_build_object('id',ticket,'kind',kind,'earned',earned,
     'mine',giver=me,'given',given,'used',used,'label',label,'tier',tier,'wishes',wishes,'occasion',occasion,
     'fresh',(opened_mask&me)=0) order by ticket desc) from heart_private.vouchers),'[]'));
 end if;
 return result;
end $$;
revoke all on function heart_private.garden_today(),heart_private.garden_event(text,int),
 heart_private.garden_trigger(),heart_private.harvest(),heart_private.add_sugar(int,boolean),
 heart_private.birthday_options(),heart_private.on_date(date,text),heart_private.festival(date),
 heart_private.plan_days(date),heart_private.deliver_wraps(date),heart_private.garden_command(text,jsonb,uuid,int,date)
 from public,anon,authenticated;
revoke all on function public.heart_island(text,uuid,text,boolean) from public,anon;
grant execute on function public.heart_island(text,uuid,text,boolean) to authenticated;
do $$
begin
 if not exists(select from heart_private.garden g join heart_private.island i using(singleton)
  where g.hearts=i.paired_hearts+i.beats and g.sugar=(i.steps%10)*10) or
  exists(select from heart_private.vouchers where opened_mask<>3 or tier is not null) or
  exists(select from heart_private.wraps) or exists(select from heart_private.garden_days) then
  raise exception 'Unexpected initial reward state';
 end if;
end $$;
notify pgrst,'reload schema';
commit;
