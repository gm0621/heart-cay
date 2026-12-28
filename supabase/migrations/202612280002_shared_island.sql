-- Additive only. Existing inbox, letter policies and partner slots stay untouched.
begin;
create table heart_private.island (
 singleton boolean primary key default true check(singleton),
 steps bigint not null default 0,
 legacy int not null default 0 check(legacy between 0 and 10),
 beats bigint not null default 0
);
insert into heart_private.island default values;
create table heart_private.islanders (
 seat smallint primary key check(seat in (1,2)),
 seen timestamptz not null,
 imported boolean not null default false,
 gesture uuid, started timestamptz, pulse timestamptz, rewarded boolean not null default false
);
create table heart_private.island_actions (
 seat smallint not null, request_id uuid not null, primary key(seat,request_id)
);
create table heart_private.vouchers (
 ticket bigint generated always as identity primary key,
 kind int not null check(kind between 0 and 6),
 earned timestamptz not null,
 giver smallint check(giver in (1,2)),
 given timestamptz, used timestamptz
);
create table heart_private.keepsakes (
 seq bigint generated always as identity primary key,
 kind text not null, happened timestamptz not null, caption text,
 first_only text unique
);
alter table heart_private.island enable row level security;
alter table heart_private.islanders enable row level security;
alter table heart_private.island_actions enable row level security;
alter table heart_private.vouchers enable row level security;
alter table heart_private.keepsakes enable row level security;
revoke all on heart_private.island,heart_private.islanders,heart_private.island_actions,
 heart_private.vouchers,heart_private.keepsakes from public,anon,authenticated;

-- One row serializes both seats. No client supplies an actor, award, or timestamp.
create function public.heart_island(
 op text default 'visit', token uuid default null, detail text default '', full_view boolean default false
) returns jsonb language plpgsql security definer set search_path='' as $$
declare
 me smallint;
 island_row heart_private.island%rowtype;
 mine heart_private.islanders%rowtype;
 partner heart_private.islanders%rowtype;
 stamp timestamptz;
 lag_limit constant interval := interval '1800 milliseconds';
 overlap_ms int := 0;
 partner_active boolean;
 old_rounds bigint;
 previous int;
 done boolean := true;
 result jsonb;
begin
 if not heart_private.is_partner() then raise insufficient_privilege; end if;
 select p.slot into strict me from heart_private.partners p join auth.users u
   on lower(u.email)=p.email where u.id=auth.uid();
 select * into strict island_row from heart_private.island where singleton for update;
 stamp := clock_timestamp();
 old_rounds := island_row.steps / 10;
 insert into heart_private.islanders(seat,seen) values(me,stamp)
 on conflict(seat) do update set seen=excluded.seen returning * into mine;
 select * into partner from heart_private.islanders where seat=3-me;
 partner_active := coalesce(partner.pulse >= stamp-lag_limit and not partner.rewarded,false);
 if not mine.imported then
   insert into heart_private.keepsakes(kind,happened,first_only) values('arrival',stamp,'arrival')
     on conflict(first_only) do nothing;
 end if;
 if op in ('touch','hug','gift','use','note') then
   if token is null then raise invalid_parameter_value; end if;
   insert into heart_private.island_actions values(me,token) on conflict do nothing;
   done := found;
 end if;
 if not done then
   null; -- Replay after a dropped response. Return the current state.
 elsif op='init' then
   if not mine.imported then
     if detail is null or detail !~ '^(10|[0-9])$' then raise invalid_parameter_value; end if;
     previous := greatest(island_row.legacy,detail::int);
     island_row.steps := island_row.steps + previous - island_row.legacy;
     island_row.legacy := previous;
     update heart_private.islanders set imported=true where seat=me;
   end if;
 elsif op in ('touch','hug') then
   island_row.steps := island_row.steps+1;
   if op='hug' then
     insert into heart_private.keepsakes(kind,happened,first_only) values('hug',stamp,'hug')
       on conflict(first_only) do nothing;
   end if;
 elsif op='fireworks' then
   insert into heart_private.keepsakes(kind,happened,first_only) values('fireworks',stamp,'fireworks')
     on conflict(first_only) do nothing;
 elsif op='gift' then
   update heart_private.vouchers set giver=me,given=stamp where ticket=detail::bigint and giver is null;
   done := found;
 elsif op='use' then
   update heart_private.vouchers set used=stamp where ticket=detail::bigint and giver=3-me and used is null;
   done := found;
 elsif op='note' then
   if detail is null or char_length(trim(detail)) not between 1 and 120 then raise invalid_parameter_value; end if;
   insert into heart_private.keepsakes(kind,happened,caption) values('note',stamp,trim(detail));
 elsif op='release' then
   update heart_private.islanders set started=null,pulse=null where seat=me and gesture=token;
 elsif op='pulse' then
   if token is null then raise invalid_parameter_value; end if;
   if mine.gesture is distinct from token then
     mine.rewarded := false;
     mine.started := stamp;
   elsif mine.pulse is null or mine.pulse < stamp-lag_limit then
     mine.started := stamp;
   end if;
   -- Both devices must report three seconds of overlapping presence. A final
   -- pulse from just one device cannot extend the other device's press.
   if partner_active and not mine.rewarded then
     overlap_ms := greatest(0,floor(1000*extract(epoch from
       (partner.pulse-greatest(mine.started,partner.started))))::int);
     if overlap_ms >= 3000 then
       mine.rewarded := true;
       island_row.beats := island_row.beats+1;
       update heart_private.islanders set rewarded=true where seat=3-me;
       insert into heart_private.keepsakes(kind,happened) values('beat',stamp);
       insert into heart_private.keepsakes(kind,happened,first_only) values('fireworks',stamp,'fireworks'),('hug',stamp,'hug')
         on conflict(first_only) do nothing;
     end if;
   end if;
   update heart_private.islanders set gesture=token,started=mine.started,pulse=stamp,rewarded=mine.rewarded where seat=me;
 elsif op is distinct from 'visit' then raise invalid_parameter_value;
 end if;
 if island_row.steps/10>old_rounds then
   insert into heart_private.vouchers(kind,earned) values(floor(random()*7)::int,stamp);
   insert into heart_private.keepsakes(kind,happened,first_only) values('full',stamp,'full')
     on conflict(first_only) do nothing;
 end if;
 if op in ('init','touch','hug') or overlap_ms>=3000 then
   update heart_private.island set steps=island_row.steps,legacy=island_row.legacy,beats=island_row.beats where singleton;
 end if;
 result := jsonb_build_object('points',island_row.steps%10*10,'rounds',island_row.steps/10,'beats',island_row.beats,
    'online',coalesce(partner.seen>stamp-interval '32 seconds',false),'holding',partner_active,
    'ms',least(3000,overlap_ms),'done',done);
 if full_view then
   result := result || jsonb_build_object(
     'tickets',coalesce((select jsonb_agg(jsonb_build_object('id',ticket,'kind',kind,'earned',earned,
       'mine',giver=me,'given',given,'used',used) order by ticket desc) from heart_private.vouchers),'[]'::jsonb),
     'memories',coalesce((select jsonb_agg(jsonb_build_object('kind',kind,'at',happened,'note',caption)
       order by seq desc) from heart_private.keepsakes),'[]'::jsonb)
   );
 end if;
 return result;
end $$;
revoke all on function public.heart_island(text,uuid,text,boolean) from public,anon;
grant execute on function public.heart_island(text,uuid,text,boolean) to authenticated;
commit;
