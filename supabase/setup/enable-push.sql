-- Opt-in deployment step. Do not install in the preview database.
-- Set Vault secrets heart_function_url, heart_dispatch_token and heart_vapid_public first.
-- Requires pg_net, pg_cron, pgcrypto (extensions) and Vault. No private VAPID key in the database.
begin;
insert into heart_private.push_config(singleton,public_key)
 values(true,(select decrypted_secret from vault.decrypted_secrets where name='heart_vapid_public'))
 on conflict(singleton) do update set public_key=excluded.public_key;
create table heart_private.push_wakes(id uuid primary key,expires_at timestamptz not null);
alter table heart_private.push_wakes enable row level security;
revoke all on heart_private.push_wakes from public,anon,authenticated;
create function public.heart_push_take(wake_id uuid) returns jsonb
language plpgsql security definer set search_path='' as $$
begin
 delete from heart_private.push_wakes where id=wake_id and expires_at>clock_timestamp();
 if not found then return null; end if;
 return public.heart_push_claim();
end $$;
revoke all on function public.heart_push_take(uuid) from public,anon,authenticated;
grant execute on function public.heart_push_take(uuid) to service_role;

create function heart_private.wake_push() returns bigint
language plpgsql security definer set search_path='' as $$
declare address text; token text; sig text; nonce uuid:=gen_random_uuid();
begin
 select decrypted_secret into address from vault.decrypted_secrets where name='heart_function_url';
 select decrypted_secret into token from vault.decrypted_secrets where name='heart_dispatch_token';
 if address !~ '^https://[a-z0-9]+[.]supabase[.]co/functions/v1/heart-push$' or address is null
    or length(token)<32 or token is null then return null; end if;
 delete from heart_private.push_wakes where expires_at<=clock_timestamp();
 insert into heart_private.push_wakes values(nonce,clock_timestamp()+interval '60 seconds');
 sig:=encode(extensions.hmac('heart-push:v1:'||nonce::text,token,'sha256'),'hex');
 return net.http_post(url:=address,headers:=jsonb_build_object('Content-Type','application/json',
  'x-heart-wake',nonce::text,'x-heart-signature',sig),body:='{}'::jsonb,timeout_milliseconds:=30000);
end $$;
revoke all on function heart_private.wake_push() from public,anon,authenticated;
create or replace function heart_private.dispatch_push() returns void
language plpgsql security definer set search_path='' as $$
begin
 if exists(select from heart_private.push_jobs where ready<=now()) then perform heart_private.wake_push(); end if;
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
