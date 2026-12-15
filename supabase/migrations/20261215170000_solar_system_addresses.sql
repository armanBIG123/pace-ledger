-- Each solar system's own web address. PaceLedger is one site with more
-- than one address: big-pace-ledger.com for everyone, and a solar system
-- can have its own (Fides: https://portal.fidesinsurancegroup.com, added in
-- Cloudflare to the same PaceLedger site). Links made for a solar system's
-- people go to its address: recruit invites, client intake forms, Chat
-- alerts and promotion emails (the server functions), and the invite and
-- intake links the app copies. Without one, links stay on APP_URL
-- (big-pace-ledger.com).
--
-- Only an https:// address with no path, so a link can't be pointed
-- anywhere else.

alter table public.solar_systems
  add column if not exists app_url text;

do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'solar_systems_app_url_check') then
    alter table public.solar_systems
      add constraint solar_systems_app_url_check check (app_url is null or app_url ~ '^https://[a-z0-9]([a-z0-9-]*[a-z0-9])?(\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)+$');
  end if;
end $$;

update public.solar_systems
   set app_url = 'https://portal.fidesinsurancegroup.com'
 where short_name = 'FIDES' and app_url is null;
