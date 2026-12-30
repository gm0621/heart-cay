-- A shell is a completed row. No mutable wallet, duplicate memoir, or push job.
begin;
set local lock_timeout='5s';

create table heart_private.wishes (
 a uuid not null, b uuid not null, id uuid not null,
 title text not null check(char_length(title) between 1 and 60),
 author uuid not null, proposed_at timestamptz not null default clock_timestamp(),
 withdrawn boolean not null default false, agreed_at timestamptz,
 reporter uuid, report uuid, mood text check(char_length(mood)<=120),
 photo text check(octet_length(photo)<=195000),
 confirmed_by uuid, completed_at timestamptz, shell_no int check(shell_no between 1 and 100),
 primary key (a,b,id), unique (a,b,shell_no),
 check(a<>b and author in (a,b) and reporter in (a,b) and confirmed_by in (a,b)),
 check((reporter is null)=(report is null) and (report is null or agreed_at is not null)),
 check((completed_at is null)=(confirmed_by is null) and (completed_at is null)=(shell_no is null)),
 check(completed_at is null or (reporter is not null and reporter<>confirmed_by and not withdrawn))
);
create table heart_private.shell_packs (
 a uuid not null, b uuid not null, goal int not null check(goal in (5,10,20,50,100)),
 variant int not null default floor(random()*6)::int,
 unlocked_at timestamptz not null default clock_timestamp(), opened_at timestamptz, redeemed_at timestamptz,
 primary key(a,b,goal), foreign key(a,b,goal) references heart_private.wishes(a,b,shell_no)
);
alter table heart_private.wishes enable row level security;
alter table heart_private.shell_packs enable row level security;
revoke all on heart_private.wishes,heart_private.shell_packs from public,anon,authenticated;

create function public.heart_wishes(op text default 'list',params jsonb default '{}')
returns jsonb language plpgsql security definer set search_path='' as $$
declare
 me uuid:=auth.uid(); first_id uuid:=heart_private.member_id(1); second_id uuid:=heart_private.member_id(2);
 target uuid:=(params->>'id')::uuid; caption text:=btrim(params->>'title');
 picture text:=nullif(params->>'photo',''); words text:=nullif(btrim(params->>'mood'),'');
 changed boolean:=false; n int; items jsonb; packs jsonb; bytes bytea;
begin
 if not coalesce(heart_private.is_partner(),false) or me is null or first_id is null or second_id is null
  or first_id=second_id or me not in (first_id,second_id) then raise insufficient_privilege; end if;
 if op='photo' then
  return (select jsonb_build_object('photo',w.photo) from heart_private.wishes w
   where w.a=first_id and w.b=second_id and w.id=target and w.report is not null and not w.withdrawn);
 end if;
 -- Serialize both seats and devices with the same lock used for reward draws.
 if op<>'list' then
  perform 1 from heart_private.garden for update;
  case op
  when 'add' then
   if target is null or caption is null or char_length(caption) not between 1 and 60 or caption!~'[^[:space:]]'
    then raise invalid_parameter_value; end if;
   insert into heart_private.wishes(a,b,id,author,title)
    select first_id,second_id,target,me,caption
    where (select count(*) from heart_private.wishes where a=first_id and b=second_id and not withdrawn)<100
    and not exists(select from heart_private.wishes where a=first_id and b=second_id and not withdrawn and title=caption)
    on conflict do nothing;
   changed:=found;
  when 'agree' then
   update heart_private.wishes set agreed_at=clock_timestamp()
    where a=first_id and b=second_id and id=target and author<>me and agreed_at is null and not withdrawn;
   changed:=found;
  when 'withdraw' then
   update heart_private.wishes set withdrawn=true
    where a=first_id and b=second_id and id=target and author=me and agreed_at is null and not withdrawn;
   changed:=found;
  when 'report' then
   if picture is not null then
    if octet_length(picture)>195000 or picture!~'^data:image/jpeg;base64,/9j/[a-zA-Z0-9+/]*={0,2}$'
     then raise invalid_parameter_value; end if;
    bytes:=decode(substr(picture,24),'base64');
    if octet_length(bytes)<32 or right(encode(bytes,'hex'),4)<>'ffd9' then raise invalid_parameter_value; end if;
   end if;
   update heart_private.wishes set reporter=me,report=gen_random_uuid(),mood=words,photo=picture
    where a=first_id and b=second_id and id=target and agreed_at is not null and report is null and not withdrawn;
   changed:=found;
  when 'undo' then
   update heart_private.wishes set reporter=null,report=null,photo=null,mood=null
    where a=first_id and b=second_id and id=target and report=(params->>'report')::uuid and completed_at is null;
   changed:=found;
  when 'confirm' then
   select count(*)+1 into n from heart_private.wishes where a=first_id and b=second_id and completed_at is not null;
   update heart_private.wishes set confirmed_by=me,completed_at=clock_timestamp(),shell_no=n
    where a=first_id and b=second_id and id=target and report=(params->>'report')::uuid
     and reporter<>me and completed_at is null and not withdrawn and n<=100;
   changed:=found;
   if changed and n in (5,10,20,50,100) then
    insert into heart_private.shell_packs(a,b,goal) values(first_id,second_id,n);
   end if;
  when 'open' then
   update heart_private.shell_packs set opened_at=clock_timestamp()
    where a=first_id and b=second_id and goal=(params->>'goal')::int and opened_at is null;
   changed:=found;
  else raise invalid_parameter_value;
  end case;
  if changed then update public.heart_moment_tick set revision=revision+1 where singleton; end if;
 end if;
 -- Keep JPEGs out of sync payloads and unopened surprises private. One statement for a consistent snapshot.
 select (select jsonb_agg(jsonb_build_object('id',id,'title',title,'mine',author=me,'agreed',agreed_at,
     'report',report,'reported',reporter=me,'mood',mood,'photo',photo is not null,'at',completed_at,'number',shell_no)
     order by shell_no desc nulls last,proposed_at desc,id)
    from heart_private.wishes where a=first_id and b=second_id and not withdrawn),
  (select jsonb_agg(jsonb_build_object('goal',goal,'opened',opened_at,'redeemed',redeemed_at,
     'variant',case when opened_at is not null then variant end) order by goal)
    from heart_private.shell_packs where a=first_id and b=second_id)
 into items,packs;
 return jsonb_build_object('changed',changed,'items',coalesce(items,'[]'),'packs',coalesce(packs,'[]'));
end $$;
revoke all on function public.heart_wishes(text,jsonb) from public,anon;
grant execute on function public.heart_wishes(text,jsonb) to authenticated;

-- Only future daily/sweet draws qualify. Never replace a stored voucher.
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
  streak=case when quality in ('rare','special') then 0 else streak+1 end, mutual=false;
 insert into heart_private.keepsakes(kind,happened,first_only) values('full',clock_timestamp(),'full')
  on conflict(first_only) do nothing;
end $$;

revoke all on function heart_private.harvest() from public,anon,authenticated;
notify pgrst,'reload schema';
commit;
