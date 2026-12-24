-- Undoes 20261224000000_phone_app.sql. Phones stop getting notifications. Replies stay in the history of each person,
-- but are no longer shown under the message they answered.
begin;
drop index if exists public.contact_interactions_enquiry_idx;
alter table public.contact_interactions drop column if exists enquiry_id;
drop table if exists public.app_devices;
commit;
