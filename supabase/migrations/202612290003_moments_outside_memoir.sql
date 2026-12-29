-- Only the original island keepsakes belong in the memoir. The existing
-- moment state still supports one-time awards and a missed animation on return.
begin;
create or replace function public.heart_island(
 op text default 'visit',token uuid default null,detail text default '',full_view boolean default false
) returns jsonb language plpgsql security definer set search_path='' as $$
declare result jsonb;
begin
 result:=heart_private.heart_island(op,token,detail,full_view);
 return result||jsonb_build_object('hearts',(select paired_hearts+beats from heart_private.island where singleton));
end $$;
commit;
