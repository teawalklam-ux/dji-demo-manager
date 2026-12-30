-- No operational data in the static site or migration history.
create table public.document_access (
  user_id uuid primary key references public.profiles(id) on delete cascade
);
create table public.document_catalog (
  id boolean primary key default true check (id),
  revision int not null default 0,
  catalog jsonb not null default '{}' check (jsonb_typeof(catalog) = 'object')
);
insert into public.document_catalog (id) values (true);
create table public.document_presets (
  user_id uuid primary key references public.profiles(id) on delete cascade,
  presets jsonb not null check (jsonb_typeof(presets) = 'object')
);
alter table public.document_access enable row level security;
alter table public.document_catalog enable row level security;
alter table public.document_presets enable row level security;
revoke all on public.document_access, public.document_catalog, public.document_presets from public, anon, authenticated;
grant select, insert, delete on public.document_access to authenticated;
grant select, update (catalog, revision) on public.document_catalog to authenticated;
grant select, insert, update on public.document_presets to authenticated;

create policy access_self on public.document_access for select to authenticated
  using (user_id = (select auth.uid()));
create policy access_owner on public.document_access for all to authenticated
  using (exists (select 1 from public.profiles where id = (select auth.uid())
         and status = 'active' and role = 'super_admin'));

create policy catalog_reader on public.document_catalog for select to authenticated
  using (exists (select 1 from public.profiles p where p.id = (select auth.uid())
    and p.status = 'active' and (p.role in ('admin','super_admin')
      or exists (select 1 from public.document_access a where a.user_id = p.id))));
create policy catalog_admin on public.document_catalog for update to authenticated
  using (exists (select 1 from public.profiles where id = (select auth.uid())
         and status = 'active' and role in ('admin','super_admin')));
create policy presets_owner on public.document_presets for all to authenticated
  using (user_id = (select auth.uid()) and exists (select 1 from public.document_catalog));
