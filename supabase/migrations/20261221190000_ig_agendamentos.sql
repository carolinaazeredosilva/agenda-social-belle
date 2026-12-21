-- Publicação automática no Instagram e no Facebook (botão "Agendar na Meta" da Agenda Social).
-- Cada linha é uma peça para uma rede: o app grava a linha com a arte, a legenda e a hora;
-- a função ig-publicar roda a cada minuto (pg_cron abaixo) e publica quando chega a hora.
-- A Meta não deixa agendar Instagram pela API, então quem guarda o horário é esta tabela.

create table if not exists public.ig_agendamentos (
  id            uuid primary key default gen_random_uuid(),
  item_id       text not null,                 -- id do item na Agenda (f_<data>_<n> ou s_...)
  rede          text not null check (rede in ('instagram', 'facebook')),
  tipo          text not null check (tipo in ('foto', 'carrossel', 'reels', 'story')),
  midias        jsonb not null,                -- [{ "path": "<arquivo no bucket artes>", "video": false }, ...] na ordem
  legenda       text,
  quando        timestamptz not null,          -- hora de publicar
  grupo         text,                          -- stories da mesma sequência saem na ordem
  ordem         int not null default 0,
  status        text not null default 'pendente'
                check (status in ('pendente', 'processando', 'publicado', 'erro', 'cancelado')),
  etapa         jsonb not null default '{}'::jsonb,  -- ids dos contêineres da Meta enquanto o vídeo processa
  tentativas    int not null default 0,
  bloqueado_ate timestamptz,                   -- evita duas execuções mexendo na mesma linha
  erro          text,
  publicado_id  text,
  link          text,
  publicado_em  timestamptz,
  criado_em     timestamptz not null default now(),
  atualizado_em timestamptz not null default now()
);

create index if not exists ig_agendamentos_fila on public.ig_agendamentos (status, quando);
create index if not exists ig_agendamentos_item on public.ig_agendamentos (item_id);

create or replace function public.ig_agendamentos_touch() returns trigger
language plpgsql as $$ begin new.atualizado_em = now(); return new; end $$;

drop trigger if exists ig_agendamentos_touch on public.ig_agendamentos;
create trigger ig_agendamentos_touch before update on public.ig_agendamentos
  for each row execute function public.ig_agendamentos_touch();

alter table public.ig_agendamentos enable row level security;

-- Só a dona agenda, vê e cancela. Leitores da Agenda não veem nada.
drop policy if exists "dona tudo" on public.ig_agendamentos;
create policy "dona tudo" on public.ig_agendamentos for all to authenticated
  using (lower(auth.jwt() ->> 'email') = 'carolinaazeredosilva@gmail.com')
  with check (lower(auth.jwt() ->> 'email') = 'carolinaazeredosilva@gmail.com');

revoke all on public.ig_agendamentos from anon;
grant select, insert, update, delete on public.ig_agendamentos to authenticated;
grant select, insert, update, delete on public.ig_agendamentos to service_role;

-- Relógio: chama a função ig-publicar a cada minuto.
create extension if not exists pg_cron;
create extension if not exists pg_net;

do $$ begin
  perform cron.unschedule('ig-publicar');
exception when others then null;
end $$;

select cron.schedule(
  'ig-publicar',
  '* * * * *',
  $cron$
    select net.http_post(
      url := 'https://bthjozkfxppgvkzwfabh.supabase.co/functions/v1/ig-publicar',
      headers := '{"Content-Type": "application/json"}'::jsonb,
      body := '{"origem": "relogio"}'::jsonb
    );
  $cron$
);
