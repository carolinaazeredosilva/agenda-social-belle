-- YouTube Shorts junto com o Reels (botão "Agendar" da Agenda Social).
-- Pode rodar mais de uma vez sem problema.

-- 1. A fila de publicação aceita o YouTube e guarda o título do Short.
alter table public.ig_agendamentos add column if not exists titulo text;
alter table public.ig_agendamentos drop constraint if exists ig_agendamentos_rede_check;
alter table public.ig_agendamentos add constraint ig_agendamentos_rede_check
  check (rede in ('instagram', 'facebook', 'youtube'));

-- 2. Conexão com o canal. Uma linha só. Guarda a chave que renova o acesso, por isso
--    ninguém lê pelo app: sem políticas de RLS, só as funções do servidor (service_role).
create table if not exists public.yt_conta (
  id            int primary key default 1 check (id = 1),
  refresh_token text not null,
  canal_id      text not null,
  canal         text,
  conectado_em  timestamptz not null default now()
);
alter table public.yt_conta enable row level security;
revoke all on public.yt_conta from anon, authenticated;
grant select, insert, update, delete on public.yt_conta to service_role;

notify pgrst, 'reload schema';
