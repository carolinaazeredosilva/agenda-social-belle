-- Tarefas do evento Gestão de Estética (painel "Gestão de Estética" da Agenda Social).
-- As tarefas ficam só aqui no banco, atrás do login: nunca no código do site, que é público.
-- Pode rodar mais de uma vez sem problema.

create table if not exists public.evento_tarefas (
  id              uuid primary key default gen_random_uuid(),
  titulo          text not null,
  area            text[] not null default '{}',   -- categorias; uma tarefa pode ter duas
  responsavel     text[] not null default '{}',   -- pode ter dois
  prazo           date not null,
  inicio          date,
  status          text not null default 'A fazer'
                  check (status in ('A fazer', 'Em andamento', 'Aguardando aprovação', 'Feito')),
  depende_de      text,
  onde_acompanhar text,
  marco           text,                           -- nome curto quando é uma data-chave; 'Evento' é o próprio evento
  feito_em        timestamptz,
  criado_em       timestamptz not null default now(),
  atualizado_em   timestamptz not null default now()
);
create index if not exists evento_tarefas_prazo on public.evento_tarefas (prazo);

-- "Atrasado" não é status: o painel calcula pelo prazo. feito_em acompanha o status aqui no banco.
create or replace function public.evento_tarefas_touch() returns trigger
language plpgsql set search_path = '' as $$
begin
  new.atualizado_em = now();
  if new.status = 'Feito' then new.feito_em = coalesce(new.feito_em, now());
  else new.feito_em = null; end if;
  return new;
end $$;

drop trigger if exists evento_tarefas_touch on public.evento_tarefas;
create trigger evento_tarefas_touch before insert or update on public.evento_tarefas
  for each row execute function public.evento_tarefas_touch();

alter table public.evento_tarefas enable row level security;

-- Só a dona vê e edita. Leitores da Agenda não veem nada.
drop policy if exists "dona tudo" on public.evento_tarefas;
create policy "dona tudo" on public.evento_tarefas for all to authenticated
  using (lower(auth.jwt() ->> 'email') = 'carolinaazeredosilva@gmail.com')
  with check (lower(auth.jwt() ->> 'email') = 'carolinaazeredosilva@gmail.com');

revoke all on public.evento_tarefas from anon;
grant select, insert, update, delete on public.evento_tarefas to authenticated;
grant select, insert, update, delete on public.evento_tarefas to service_role;

notify pgrst, 'reload schema';
