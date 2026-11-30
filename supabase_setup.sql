-- Jalankan sekali di Supabase: SQL Editor -> New query -> Run
create table if not exists app_state (
  id      text primary key,
  data    jsonb  not null,
  version bigint not null default 1
);

-- Kunci tabel dari akses publik. Server memakai secret/service key yang melewati RLS.
alter table app_state enable row level security;
