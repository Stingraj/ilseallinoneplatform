-- Undoes 20261226000000_studio_extras.sql. Certificates, quotes, shares, links and settings are lost; invoices stay.
-- Files that were shared stay in the bucket "documents", in the folder "shares": delete them under Storage.
begin;
drop view if exists public.website_links_public;
drop table if exists public.studio_settings, public.artwork_certificates, public.invoice_reminders, public.file_share_downloads, public.file_share_items, public.file_shares, public.website_links;
delete from public.invoices where kind = 'quote';
alter table public.invoices drop constraint if exists invoices_status_check;
alter table public.invoices drop column if exists kind, drop column if exists valid_until, drop column if exists paid_at, drop column if exists converted_invoice_id;
alter table public.invoices add constraint invoices_status_check check (status in ('unpaid', 'paid', 'overdue', 'cancelled'));
drop function if exists public.save_exhibition(uuid, timestamptz, jsonb, uuid[]);
drop view if exists public.website_exhibition_artworks;
alter table public.exhibition_artworks drop column if exists position;
alter table public.exhibitions drop column if exists invitation_campaign_id;
create view public.website_exhibition_artworks as
select ea.exhibition_id, w.*
from public.exhibition_artworks ea
join public.exhibitions e on e.id = ea.exhibition_id and e.is_published = true
join public.website_artworks w on w.id = ea.artwork_id;
grant select on public.website_exhibition_artworks to anon, authenticated;
commit;
