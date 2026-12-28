-- Métricas da Agenda Social (Meta Ads, Google Ads, GA4 e Instagram). Antes ficavam em arquivos públicos do GitHub.
create table if not exists public.painel_dados (
  chave text primary key check (chave ~ '^(trafego|trafego-google|trafego-ga4|instagram)/[a-z0-9-]+\.json$|^insights\.json$'),
  dados jsonb not null,
  atualizado_em timestamptz not null default now()
);
alter table public.painel_dados enable row level security;

-- Só a Kaká e o Mário leem, com login. Ninguém grava pelo navegador.
drop policy if exists "equipe le" on public.painel_dados;
create policy "equipe le" on public.painel_dados for select to authenticated
  using (lower(auth.jwt() ->> 'email') in ('carolinaazeredosilva@gmail.com', 'mariocesarseibel@gmail.com'));

revoke all on public.painel_dados from anon, authenticated;
grant select on public.painel_dados to authenticated;
grant select, insert, update on public.painel_dados to service_role;
