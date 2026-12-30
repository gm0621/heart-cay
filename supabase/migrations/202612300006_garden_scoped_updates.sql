-- Bottle receipts and daily tasks commit together. Scope every garden write
-- to the one shared row so the hosted UPDATE guard accepts the transaction.
-- Use the shell-aware harvest. No receipt backfill, rewards, or ACL changes.
begin;
set local lock_timeout='5s';

create or replace function heart_private.harvest() returns void language plpgsql set search_path='' as $$
declare
 g heart_private.garden; roll float:=random(); quality text; choices text[]; label_text text;
 upgrade boolean:=false;
begin
 select * into strict g from heart_private.garden for update;
 -- Preserve natural rare/special draws and pity progress until a lower draw is eligible.
 if roll<.9 and g.streak<9 then
  update heart_private.shell_packs set redeemed_at=clock_timestamp()
   where goal=20 and opened_at is not null and redeemed_at is null
   and a=heart_private.member_id(1) and b=heart_private.member_id(2);
  upgrade:=found;
 end if;
 if roll>=.99 and g.agreed=3 then
  quality:='special'; choices:=array['一日公主券','願望實現券'];
 elsif upgrade or roll>=.9 or g.streak>=9 then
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
  streak=case when quality in ('rare','special') then 0 else streak+1 end, mutual=false where singleton;
 insert into heart_private.keepsakes(kind,happened,first_only) values('full',clock_timestamp(),'full')
  on conflict(first_only) do nothing;
end $$;

create or replace function heart_private.add_sugar(amount int, reciprocal boolean) returns void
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
  if reciprocal then update heart_private.garden set mutual=true where singleton; end if;
 end if;
 update heart_private.garden set sugar=next_points where singleton;
 -- Retain tenth-steps for old readers and the original round notice trigger.
 update heart_private.island set steps=rounds*10+least(9,next_points/10) where singleton;
end $$;

create or replace function heart_private.plan_days(today date) returns void language plpgsql set search_path='' as $$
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
 update heart_private.garden set checked=today where singleton;
end $$;

create or replace function heart_private.garden_command(op text, args jsonb, token uuid, me int, today date) returns boolean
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
   agreed=case when args->'agree'='true'::jsonb then agreed|me else agreed&(3-me) end where singleton;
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

commit;
