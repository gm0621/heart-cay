-- Login progress is the maximum legacy contribution across both partners and
-- all browsers. New shared interactions survive imports and are never reimported.
begin;
create function heart_private.credit_sweetness(local_steps int, interaction boolean)
returns heart_private.island language plpgsql security invoker set search_path='' as $$
declare
 current_row heart_private.island%rowtype;
 prior_steps bigint;
 stamp timestamptz;
begin
 if local_steps is null or local_steps not between 0 and 10 or interaction is null
    or (interaction and local_steps<>0) then raise invalid_parameter_value; end if;

 select * into strict current_row from heart_private.island where singleton for update;
 if not interaction and local_steps<=current_row.legacy then return current_row; end if;
 prior_steps := current_row.steps;
 -- The total is never reset. One call adds at most 10 steps, crossing at most one round.
 update heart_private.island
    set steps=steps + case when interaction then 1 else local_steps-legacy end,
        legacy=greatest(legacy,local_steps)
  where singleton returning * into current_row;
 if current_row.steps/10>prior_steps/10 then
   stamp := clock_timestamp();
   insert into heart_private.vouchers(kind,earned) values(floor(random()*7)::int,stamp);
   insert into heart_private.keepsakes(kind,happened,first_only) values('full',stamp,'full')
     on conflict(first_only) do nothing;
 end if;
 return current_row;
end $$;
revoke all on function heart_private.credit_sweetness(int,boolean) from public,anon,authenticated;

-- One row serializes both seats. No client supplies an actor, award, or timestamp.
create or replace function public.heart_island(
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
 done boolean := true;
 result jsonb;
begin
 if not heart_private.is_partner() then raise insufficient_privilege; end if;
 select p.slot into strict me from heart_private.partners p join auth.users u
   on lower(u.email)=p.email where u.id=auth.uid();
 select * into strict island_row from heart_private.island where singleton for update;
 stamp := clock_timestamp();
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
   if detail is null or detail !~ '^(10|[0-9])$' then raise invalid_parameter_value; end if;
   -- imported records participation only. A later device can still have a higher local value.
   island_row := heart_private.credit_sweetness(detail::int,false);
   if not mine.imported then
     update heart_private.islanders set imported=true where seat=me;
   end if;
 elsif op in ('touch','hug') then
   island_row := heart_private.credit_sweetness(0,true);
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
 if overlap_ms>=3000 then
   update heart_private.island set beats=island_row.beats where singleton;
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
