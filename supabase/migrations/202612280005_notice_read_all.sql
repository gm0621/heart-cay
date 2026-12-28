-- Mark the viewer's notice feed in one transaction, without opening letters
-- or taking any of the actions linked to a notice.
begin;
create function public.heart_alert_seen_all(through_at timestamptz, device_endpoint text default null)
returns jsonb language plpgsql security definer set search_path='' as $$
declare
 me uuid:=auth.uid();
 marked integer;
begin
 if me is null or not heart_private.is_partner() then raise insufficient_privilege; end if;
 if through_at is null then raise invalid_parameter_value; end if;

 -- Match heart_alert('list') eligibility, including notices past the first
 -- 30 rows. The newest timestamp displayed by the client is the cutoff.
 update heart_private.notices n set seen=true
 where n.owner_id=me and not n.seen and n.due<=through_at
   and (n.kind<>'beat' or n.due>now()-interval '15 minutes')
   and heart_private.can_show(n);
 get diagnostics marked = row_count;

 return public.heart_alert('list',jsonb_build_object('endpoint',device_endpoint))
   || jsonb_build_object('marked',marked);
end $$;
revoke all on function public.heart_alert_seen_all(timestamptz,text) from public,anon;
grant execute on function public.heart_alert_seen_all(timestamptz,text) to authenticated;
commit;
