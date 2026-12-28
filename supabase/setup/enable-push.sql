-- Opt-in deployment step. Do not install in the preview database.
-- Set Vault secrets heart_function_url, heart_dispatch_token and heart_vapid_public first.
-- Requires pg_net, pg_cron and Vault. No private VAPID key in the database.
begin;
insert into heart_private.push_config(singleton,public_key)
 values(true,(select decrypted_secret from vault.decrypted_secrets where name='heart_vapid_public'))
 on conflict(singleton) do update set public_key=excluded.public_key;
create or replace function heart_private.dispatch_push() returns void
language plpgsql security definer set search_path='' as $$
declare address text; token text;
begin
 if not exists(select from heart_private.push_jobs where ready<=now()) then return; end if;
 select decrypted_secret into address from vault.decrypted_secrets where name='heart_function_url';
 select decrypted_secret into token from vault.decrypted_secrets where name='heart_dispatch_token';
 if address !~ '^https://[a-z0-9]+[.]supabase[.]co/functions/v1/heart-push$' or address is null
    or length(token)<32 or token is null then return; end if;
 perform net.http_post(url:=address,headers:=jsonb_build_object('Content-Type','application/json','x-heart-dispatch',token),
  body:='{}'::jsonb,timeout_milliseconds:=30000);
end $$;
create or replace function heart_private.signal_push() returns trigger
language plpgsql security definer set search_path='' as $$
begin
 begin
  perform heart_private.dispatch_push();
 exception when others then
  -- Do not roll back a letter if the network extension is unavailable. Cron retries.
  null;
 end;
 return null;
end $$;
revoke all on function heart_private.dispatch_push(),heart_private.signal_push() from public,anon,authenticated;
create trigger start_push after insert on heart_private.push_jobs for each statement execute function heart_private.signal_push();
select cron.schedule('heart-push-retry','* * * * *','select heart_private.dispatch_push()');
select cron.schedule('heart-notice-cleanup','17 3 * * *',$job$delete from heart_private.notices where due<now()-interval '30 days'$job$);
commit;
