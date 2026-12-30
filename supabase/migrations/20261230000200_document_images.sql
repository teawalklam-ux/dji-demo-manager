-- Keep photos independent of retail catalog imports. No public object URLs.
create table public.document_images (
  model text primary key check (length(model) between 1 and 360),
  image text not null check (length(image) <= 300000 and image ~ '^data:image/jpeg;base64,/9j/[A-Za-z0-9+/]+={0,2}$'),
  width int not null check (width between 1 and 640),
  height int not null check (height between 1 and 640),
  source text not null check (length(source) between 1 and 300)
);
alter table public.document_images enable row level security;
revoke all on public.document_images from public, anon, authenticated;
grant select, insert, update on public.document_images to authenticated;

create policy image_reader on public.document_images for select to authenticated
  using (exists (select 1 from public.document_catalog));

create policy image_admin on public.document_images for all to authenticated
  using (exists (select 1 from public.profiles where id = (select auth.uid())
    and status = 'active' and role in ('admin','super_admin')));
