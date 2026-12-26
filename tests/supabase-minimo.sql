-- Só para testes, num Postgres vazio: o que o Supabase já traz pronto (papéis, esquema auth e o acesso automático às funções novas do esquema public).
-- "dono" faz o papel do postgres do Supabase, que aplica o SQL do projeto: não é superusuário, passa pela RLS e não é dono das tabelas do Auth.
create role anon; create role authenticated; create role service_role bypassrls;
create role supabase_auth_admin; create role dono bypassrls;
create schema auth authorization supabase_auth_admin;
set role supabase_auth_admin;
create table auth.users (id uuid primary key, email text);
create table auth.sessions (id uuid primary key, user_id uuid);
alter table auth.users enable row level security; alter table auth.sessions enable row level security;
create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('teste.uid', true), '')::uuid $$;
create function auth.jwt() returns jsonb language sql stable as $$ select nullif(current_setting('teste.jwt', true), '')::jsonb $$;
grant usage on schema auth to anon, authenticated, service_role, dono;
grant all on auth.users, auth.sessions to dono;
reset role;
do $$ begin execute format('alter database %I owner to dono', current_database()); end $$;
grant all on schema public to dono;
alter default privileges for role dono in schema public grant execute on functions to anon, authenticated, service_role;
