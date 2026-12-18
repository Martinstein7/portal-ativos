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
  -- DEVOLVIDA, PERDIDO, "PERDIDO - SINISTRO", "REVERSA: Nome"
  usuario         text not null default 'ESTOQUE',
  data_entrega    date,
  data_devolucao  date,
  observacoes     text not null default '',
  contrato        text not null default '',  -- número da proposta; vazio = fora do contrato
  valor_mensal    numeric(10, 2),            -- R$/mês na assinatura
  inicio_contrato date,                      -- assinatura do contrato ou instalação da máquina, o que vier depois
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
  situacao        text not null default 'ativo' check (situacao in ('ativo', 'estoque', 'devolvido', 'defeito', 'perdido')),
  observacoes     text not null default '',
  contrato        text not null default '',
  valor_mensal    numeric(10, 2),
  inicio_contrato date,
  fim_contrato    text not null default '' check (fim_contrato ~ '^(\d{4}-\d{2}|fora)?$'),
  historico       jsonb not null default '[]',
  criado_em       timestamptz not null default now(),
  atualizado_em   timestamptz not null default now()
);

-- ─── Monitores ──────────────────────────────────────────────────────────────────
create table if not exists monitores (
  id              uuid primary key default gen_random_uuid(),
  serie           text not null,
  modelo          text not null default '-',
  usuario         text not null default '-',  -- quem está com o monitor; '-' = ninguém
  situacao        text not null default 'ativo' check (situacao in ('ativo', 'estoque', 'defeito', 'perdido')),
  observacoes     text not null default '',
  contrato        text not null default '',
  valor_mensal    numeric(10, 2),
  inicio_contrato date,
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

-- Colunas acrescentadas depois da criação: em bancos que já existiam, entram aqui
alter table notebooks add column if not exists inicio_contrato date;
alter table celulares add column if not exists inicio_contrato date;
alter table monitores add column if not exists inicio_contrato date;
alter table monitores add column if not exists usuario text not null default '-';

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

-- ═══ Protocolo e lembretes ══════════════════════════════════════════════════════
-- O protocolo registra sozinho tudo o que muda nos equipamentos (gatilhos abaixo):
-- cadastro, exclusão e cada campo alterado, com quem fez, quando, o antes e o depois.
-- Também guarda os registros manuais ("Novo registro") e o que acontece com os
-- lembretes. Como os gatilhos rodam no banco, nenhuma alteração escapa, nem uma
-- feita direto no painel do Supabase (essa aparece com o autor "painel do Supabase").

create table if not exists protocolo (
  id              bigint generated always as identity primary key,
  criado_em       timestamptz not null default now(),
  autor           text not null,  -- e-mail de quem fez, enviado pelo servidor do portal
  origem          text not null check (origem in ('automatico', 'manual', 'historico')),
  acao            text not null check (acao in ('cadastro', 'alteracao', 'exclusao', 'registro', 'lembrete')),
  equipamento     text check (equipamento in ('notebook', 'celular', 'monitor')),
  equipamento_id  uuid,
  serie           text,
  descricao       text not null,
  alteracoes      jsonb not null default '[]'  -- [{ campo, antes, depois }]
);
create index if not exists protocolo_criado_em on protocolo (criado_em desc);
create index if not exists protocolo_serie on protocolo (serie);

-- ─── Lembretes (retiradas, entregas e o que mais tiver data marcada) ────────────
create table if not exists lembretes (
  id             uuid primary key default gen_random_uuid(),
  titulo         text not null check (length(trim(titulo)) > 0),
  data           date not null,
  equipamento    text check (equipamento in ('notebook', 'celular', 'monitor')),
  serie          text,
  observacoes    text not null default '',
  criado_por     text not null,
  criado_em      timestamptz not null default now(),
  concluido_em   timestamptz,
  concluido_por  text,
  atualizado_em  timestamptz not null default now()
);

create or replace trigger lembretes_atualizado_em before update on lembretes
  for each row execute function definir_atualizado_em();

-- ─── Funções dos gatilhos (schema "portal", que a API não expõe) ───────────────
create schema if not exists portal;

-- Quem fez a alteração: o servidor do portal manda o e-mail no cabeçalho x-portal-autor
create or replace function portal.autor() returns text
language sql stable as $$
  select case
    when nullif(current_setting('request.headers', true), '') is null then 'painel do Supabase'
    else coalesce(current_setting('request.headers', true)::json ->> 'x-portal-autor', 'API sem autor identificado')
  end;
$$;

create or replace function portal.data_br(valor text) returns text
language sql immutable as $$
  select case when coalesce(valor, '') = '' then '-' else to_char(valor::date, 'DD/MM/YYYY') end;
$$;

create or replace function portal.fim_br(valor text) returns text
language sql immutable as $$
  select case
    when coalesce(valor, '') = '' then '-'
    when valor = 'fora' then 'Fora do contrato'
    else substr(valor, 6, 2) || '/' || substr(valor, 1, 4)
  end;
$$;

-- Onde o equipamento está: "em ESTOQUE", "com Fulano (Vendas)", "Ativo, com Fulano"
create or replace function portal.onde_esta(tipo text, linha jsonb) returns text
language sql immutable as $$
  select case tipo
    when 'notebook' then
      case when linha ->> 'usuario' ~* '^(ESTOQUE|TREINAMENTO|QUEBRADA|DEVOLVIDA|PERDIDO|REVERSA)'
        then 'em ' || (linha ->> 'usuario') else 'com ' || (linha ->> 'usuario') end
    else  -- celular e monitor: situação e, se houver, com quem está
      initcap(linha ->> 'situacao') || case
        when coalesce(nullif(linha ->> 'usuario', ''), '-') = '-' then ''
        when linha ->> 'usuario' ~* '^estoque' then ', em estoque'
        else ', com ' || (linha ->> 'usuario') end
  end;
$$;

-- Frase de uma mudança de campo, do jeito que aparece no protocolo
create or replace function portal.frase(tipo text, campo text, rotulo text, de text, para text) returns text
language plpgsql immutable as $$
begin
  if campo = 'usuario' and tipo = 'notebook' then
    return case when para ~* '^(ESTOQUE|TREINAMENTO|QUEBRADA|DEVOLVIDA|PERDIDO|REVERSA)'
      then 'Status alterado para ' || para else 'Entregue para ' || para end
      || ' (antes estava ' || portal.onde_esta('notebook', jsonb_build_object('usuario', de)) || ')';
  elsif campo = 'usuario' then
    de := coalesce(nullif(de, ''), '-');
    para := coalesce(nullif(para, ''), '-');
    return case
      when para = '-' then 'Usuário removido (antes com ' || de || ')'
      when de = '-' then 'Entregue para ' || para
      else 'Usuário alterado para ' || para || ' (antes com ' || de || ')' end;
  elsif campo = 'situacao' then
    return 'Status alterado para ' || initcap(para) || ' (antes ' || initcap(de) || ')';
  elsif campo in ('data_entrega', 'data_devolucao', 'inicio_contrato') then
    return rotulo || ': ' || portal.data_br(de) || ' → ' || portal.data_br(para);
  elsif campo = 'observacoes' then
    return 'Observações alteradas';
  elsif campo = 'valor_mensal' then
    return rotulo || ': ' || coalesce('R$ ' || replace(de, '.', ','), '-') || ' → ' || coalesce('R$ ' || replace(para, '.', ','), '-');
  elsif campo = 'fim_contrato' then
    return rotulo || ': ' || portal.fim_br(de) || ' → ' || portal.fim_br(para);
  end if;
  return rotulo || ': ' || coalesce(nullif(de, ''), '-') || ' → ' || coalesce(nullif(para, ''), '-');
end;
$$;

-- Gatilho dos equipamentos: uma linha no protocolo por cadastro, exclusão ou alteração
create or replace function portal.registrar_movimentacao() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  tipo     text := case tg_table_name when 'notebooks' then 'notebook' when 'celulares' then 'celular' else 'monitor' end;
  nome     text := case tg_table_name when 'notebooks' then 'o notebook' when 'celulares' then 'o celular' else 'o monitor' end;
  antes    jsonb := case when tg_op <> 'INSERT' then to_jsonb(old) end;
  depois   jsonb := case when tg_op <> 'DELETE' then to_jsonb(new) end;
  linha    jsonb := coalesce(depois, antes);
  serie    text := coalesce(linha ->> 'serie', linha ->> 'imei');
  mudancas jsonb := '[]';
  frases   text[] := '{}';
  campo    text;
  rotulo   text;
begin
  if tg_op = 'INSERT' then
    insert into protocolo (autor, origem, acao, equipamento, equipamento_id, serie, descricao)
    values (portal.autor(), 'automatico', 'cadastro', tipo, (linha ->> 'id')::uuid, serie,
            format('Cadastrou %s %s (%s)', nome, serie, portal.onde_esta(tipo, linha)));
    return new;
  end if;

  if tg_op = 'DELETE' then
    insert into protocolo (autor, origem, acao, equipamento, equipamento_id, serie, descricao)
    values (portal.autor(), 'automatico', 'exclusao', tipo, (linha ->> 'id')::uuid, serie,
            format('Excluiu %s %s (estava %s)', nome, serie, portal.onde_esta(tipo, linha)));
    return old;
  end if;

  -- Alteração: compara campo a campo. O histórico e as datas técnicas ficam de fora.
  for campo, rotulo in
    select c.campo, c.rotulo from (values
      ('serie', 'Nº de série'), ('imei', 'IMEI'), ('modelo', 'Modelo'), ('usuario', 'Usuário'),
      ('situacao', 'Situação'), ('data_entrega', 'Data de entrega'), ('data_devolucao', 'Data de devolução'),
      ('observacoes', 'Observações'), ('contrato', 'Contrato'), ('valor_mensal', 'Valor mensal'),
      ('inicio_contrato', 'Início do contrato'), ('fim_contrato', 'Fim do contrato')
    ) as c(campo, rotulo)
  loop
    continue when not (depois ? campo);
    continue when (antes ->> campo) is not distinct from (depois ->> campo);
    mudancas := mudancas || jsonb_build_object('campo', rotulo, 'antes', antes ->> campo, 'depois', depois ->> campo);
    frases := frases || portal.frase(tipo, campo, rotulo, antes ->> campo, depois ->> campo);
  end loop;

  if cardinality(frases) > 0 then
    insert into protocolo (autor, origem, acao, equipamento, equipamento_id, serie, descricao, alteracoes)
    values (portal.autor(), 'automatico', 'alteracao', tipo, (linha ->> 'id')::uuid, serie,
            format('Atualizou %s %s: %s', nome, serie, array_to_string(frases, '; ')), mudancas);
  end if;
  return new;
end;
$$;

-- Gatilho dos lembretes: agendar, remarcar, editar, concluir, reabrir e excluir
create or replace function portal.registrar_lembrete() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  l     lembretes := coalesce(new, old);
  texto text;
begin
  if tg_op = 'INSERT' then
    texto := format('Agendou o lembrete "%s" para %s', l.titulo, portal.data_br(l.data::text));
  elsif tg_op = 'DELETE' then
    texto := format('Excluiu o lembrete "%s" (agendado para %s)', l.titulo, portal.data_br(l.data::text));
  elsif old.concluido_em is null and new.concluido_em is not null then
    texto := format('Concluiu o lembrete "%s" (agendado para %s)', l.titulo, portal.data_br(l.data::text));
  elsif old.concluido_em is not null and new.concluido_em is null then
    texto := format('Reabriu o lembrete "%s"', l.titulo);
  elsif old.data <> new.data then
    texto := format('Remarcou o lembrete "%s" de %s para %s', l.titulo, portal.data_br(old.data::text), portal.data_br(new.data::text));
  elsif (old.titulo, old.observacoes, old.equipamento, old.serie) is distinct from (new.titulo, new.observacoes, new.equipamento, new.serie) then
    texto := format('Editou o lembrete "%s"', l.titulo);
  else
    return new;
  end if;
  insert into protocolo (autor, origem, acao, equipamento, serie, descricao)
  values (portal.autor(), 'automatico', 'lembrete', l.equipamento, nullif(l.serie, ''), texto);
  return coalesce(new, old);
end;
$$;

create or replace trigger notebooks_protocolo after insert or update or delete on notebooks
  for each row execute function portal.registrar_movimentacao();
create or replace trigger celulares_protocolo after insert or update or delete on celulares
  for each row execute function portal.registrar_movimentacao();
create or replace trigger monitores_protocolo after insert or update or delete on monitores
  for each row execute function portal.registrar_movimentacao();
create or replace trigger lembretes_protocolo after insert or update or delete on lembretes
  for each row execute function portal.registrar_lembrete();

alter table protocolo enable row level security;
alter table lembretes enable row level security;
revoke all on protocolo, lembretes from anon, authenticated;

-- ─── Documentos (aba Documentos): PDFs de notas fiscais e contratos ─────────────
-- Bucket privado: só a chave secreta (servidor) lê e grava. A lista fica em
-- configuracoes → 'documentos' (ver src/documentos-regras.ts).
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('documentos', 'documentos', false, 10485760, '{application/pdf}')
on conflict (id) do nothing;
