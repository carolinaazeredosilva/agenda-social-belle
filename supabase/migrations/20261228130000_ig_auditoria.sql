-- Auditoria do agendamento: trava contra duplicata e registro do que a Meta mostra de verdade.
-- Pode rodar mais de uma vez sem problema.

-- 1. "pulado": a hora chegou, mas o mesmo conteúdo já estava no ar (publicado por fora ou em outro item).
alter table public.ig_agendamentos drop constraint if exists ig_agendamentos_status_check;
alter table public.ig_agendamentos add constraint ig_agendamentos_status_check
  check (status in ('pendente', 'processando', 'publicado', 'erro', 'cancelado', 'pulado'));

-- repetir: a Kaká confirmou que quer publicar de novo um conteúdo repetido.
alter table public.ig_agendamentos add column if not exists repetir boolean not null default false;
-- conferencia: resultado da última conferência com a rede. { "ok": true|false, "em": <hora>, "alerta": <texto>, "link": <url> }
alter table public.ig_agendamentos add column if not exists conferencia jsonb;

-- 2. Trava no banco: cada arte de um item só entra uma vez por rede, não importa quantos cliques, abas ou aparelhos.
--    ordem % 10 é a posição da arte dentro do item (o app grava posição na sequência x 10 + arte).
--    Para agendar de novo é preciso cancelar o agendamento anterior.
create unique index if not exists ig_agendamentos_sem_repetir
  on public.ig_agendamentos (item_id, rede, (ordem % 10)) where status <> 'cancelado';

-- 3. Cópia do que está publicado de verdade no Instagram e no Facebook (e do programado na página do Facebook).
--    Gravada pela função ig-publicar. sig é a miniatura em cinza usada para reconhecer a mesma imagem.
create table if not exists public.ig_meta_midias (
  id       text primary key,                    -- id da Meta
  rede     text not null check (rede in ('instagram', 'facebook')),
  tipo     text not null check (tipo in ('feed', 'story', 'programado')),
  legenda  text,
  link     text,
  quando   timestamptz not null,
  sig      text,
  visto_em timestamptz not null default now()
);
create index if not exists ig_meta_midias_quando on public.ig_meta_midias (rede, tipo, quando);

-- Uma linha só: quando foi a última conferência e o que não deu para ler.
create table if not exists public.ig_auditoria (
  id            int primary key default 1 check (id = 1),
  conferido_em  timestamptz not null default 'epoch',
  erros         jsonb not null default '[]'::jsonb
);
insert into public.ig_auditoria (id) values (1) on conflict do nothing;

alter table public.ig_meta_midias enable row level security;
alter table public.ig_auditoria enable row level security;
drop policy if exists "dona le" on public.ig_meta_midias;
create policy "dona le" on public.ig_meta_midias for select to authenticated
  using (lower(auth.jwt() ->> 'email') = 'carolinaazeredosilva@gmail.com');
drop policy if exists "dona le" on public.ig_auditoria;
create policy "dona le" on public.ig_auditoria for select to authenticated
  using (lower(auth.jwt() ->> 'email') = 'carolinaazeredosilva@gmail.com');
revoke all on public.ig_meta_midias, public.ig_auditoria from anon, authenticated;
grant select on public.ig_meta_midias, public.ig_auditoria to authenticated;
grant select, insert, update, delete on public.ig_meta_midias, public.ig_auditoria to service_role;

notify pgrst, 'reload schema';
