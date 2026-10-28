-- ─── Banco do Portal de Ativos (Supabase / Postgres) ─────────────────────
-- Cole este arquivo inteiro no SQL Editor do projeto e clique em "Run".
-- Pode rodar de novo sem problema: o que já existe é mantido.
--
-- Só o servidor do portal acessa estas tabelas, com a chave secreta (service_role),
-- que ignora o RLS. O RLS ligado sem nenhuma política bloqueia a chave pública:
-- quem tiver só a URL do projeto não consegue ler nada.

-- Mantém "atualizado_em" com a hora da última alteração de cada linha
create or replace function definir_atualizado_em() returns trigger
language plpgsql as $$
begin
  new.atualizado_em := now();
  return new;
end;
$$;

-- ─── Notebooks ──────────────────────────────────────────────────────────────────
create table if not exists notebooks (
  id              uuid primary key default gen_random_uuid(),
  serie           text not null,
  modelo          text not null default '-',
  -- "Nome (Área)" de quem usa, ou a situação: ESTOQUE, TREINAMENTO, QUEBRADA,
  -- DEVOLVIDA, PERDIDO, "REVERSA: Nome"
  usuario         text not null default 'ESTOQUE',
  data_entrega    date,
  data_devolucao  date,
  observacoes     text not null default '',
  contrato        text not null default '',  -- número da proposta; vazio = fora do contrato
  valor_mensal    numeric(10, 2),            -- R$/mês na assinatura
  fim_contrato    text not null default '' check (fim_contrato ~ '^(\d{4}-\d{2}|fora)?$'), -- 'AAAA-MM' ou 'fora'
  historico       jsonb not null default '[]', -- [{ date, user, notes, actor }]
  criado_em       timestamptz not null default now(),
  atualizado_em   timestamptz not null default now()
);

-- ─── Celulares ──────────────────────────────────────────────────────────────────
create table if not exists celulares (
  id              uuid primary key default gen_random_uuid(),
  imei            text not null,
  modelo          text not null default '-',
  usuario         text not null default '-',
  situacao        text not null default 'ativo' check (situacao in ('ativo', 'devolvido', 'defeito', 'perdido')),
  observacoes     text not null default '',
  contrato        text not null default '',
  valor_mensal    numeric(10, 2),
  fim_contrato    text not null default '' check (fim_contrato ~ '^(\d{4}-\d{2}|fora)?$'),
  historico       jsonb not null default '[]',
  criado_em       timestamptz not null default now(),
  atualizado_em   timestamptz not null default now()
);

-- ─── Monitores (sem vínculo de usuário) ─────────────────────────────────────────
create table if not exists monitores (
  id              uuid primary key default gen_random_uuid(),
  serie           text not null,
  modelo          text not null default '-',
  situacao        text not null default 'ativo' check (situacao in ('ativo', 'estoque', 'defeito', 'perdido')),
  observacoes     text not null default '',
  contrato        text not null default '',
  valor_mensal    numeric(10, 2),
  fim_contrato    text not null default '' check (fim_contrato ~ '^(\d{4}-\d{2}|fora)?$'),
  historico       jsonb not null default '[]',
  criado_em       timestamptz not null default now(),
  atualizado_em   timestamptz not null default now()
);

-- ─── Acessos ao portal (login local, não é o Supabase Auth) ─────────────────────
create table if not exists usuarios_portal (
  email      text primary key check (email = lower(email)),
  papel      text not null check (papel in ('viewer', 'editor', 'admin')),
  salt       text,
  hash       text,         -- senha em hash scrypt; vazio enquanto o convite não foi aceito
  convite    text unique,  -- token do link de convite
  criado_em  timestamptz not null default now()
);

-- ─── Configurações ──────────────────────────────────────────────────────────────
-- 'segredo_sessao'     chave que assina as sessões de login
-- 'catalogo_contratos' propostas, preços e números de série (antes data/contratos.json)
create table if not exists configuracoes (
  chave          text primary key,
  valor          jsonb not null,
  atualizado_em  timestamptz not null default now()
);

create or replace trigger notebooks_atualizado_em before update on notebooks
  for each row execute function definir_atualizado_em();
create or replace trigger celulares_atualizado_em before update on celulares
  for each row execute function definir_atualizado_em();
create or replace trigger monitores_atualizado_em before update on monitores
  for each row execute function definir_atualizado_em();
create or replace trigger configuracoes_atualizado_em before update on configuracoes
  for each row execute function definir_atualizado_em();

-- ─── Acesso: só a chave secreta ─────────────────────────────────────────────────
alter table notebooks       enable row level security;
alter table celulares       enable row level security;
alter table monitores       enable row level security;
alter table usuarios_portal enable row level security;
alter table configuracoes   enable row level security;

revoke all on notebooks, celulares, monitores, usuarios_portal, configuracoes from anon, authenticated;
