// ─── Conexão com o banco (Supabase) ─────────────────────────────────────────────
// Usa a chave secreta (SUPABASE_SERVICE_ROLE_KEY no .env), que ignora o RLS: só o
// servidor a conhece. O navegador nunca fala direto com o Supabase, só com /api/...
// As tabelas são criadas por supabase/schema.sql.
import { createClient, type SupabaseClient } from '@supabase/supabase-js';

let client: SupabaseClient | null = null;

export function connectSupabase(env: Record<string, string>) {
  if (!env.SUPABASE_URL || !env.SUPABASE_SERVICE_ROLE_KEY) {
    throw new Error('Preencha SUPABASE_URL e SUPABASE_SERVICE_ROLE_KEY no .env (veja .env.example).');
  }
  client = createClient(env.SUPABASE_URL, env.SUPABASE_SERVICE_ROLE_KEY, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
}

export function db(): SupabaseClient {
  if (!client) throw new Error('Banco não conectado: connectSupabase() não foi chamado.');
  return client;
}

/** Devolve os dados da consulta, ou lança o erro do banco dizendo o que se tentava fazer. */
export async function run<T = any>(query: PromiseLike<{ data: T | null; error: { message: string } | null }>, what: string): Promise<T> {
  const { data, error } = await query;
  if (error) throw new Error(`${what}: ${error.message}`);
  return data as T;
}

/** Lê a tabela inteira. O Supabase entrega no máximo 1000 linhas por consulta, então lê em páginas. */
export async function selectAll<T>(table: string): Promise<T[]> {
  const PAGE = 1000;
  const all: T[] = [];
  for (let from = 0; ; from += PAGE) {
    const page = await run<T[]>(db().from(table).select('*').order('id').range(from, from + PAGE - 1), `Ler ${table}`);
    all.push(...page);
    if (page.length < PAGE) return all;
  }
}

/**
 * Cabeçalho com o e-mail de quem está gravando. Os gatilhos do protocolo (supabase/schema.sql)
 * o leem para registrar o autor de cada alteração. Toda gravação deve enviá-lo.
 */
export const AUTOR_HEADER = 'x-portal-autor';

/**
 * Grava a lista inteira de uma tabela (celulares e monitores são salvos assim):
 * insere ou atualiza as linhas enviadas e depois apaga as que ficaram de fora.
 * Nessa ordem, uma falha no meio deixa linhas a mais, nunca perde nenhuma.
 */
export async function replaceTable(table: string, rows: { id: string }[], autor: string) {
  if (rows.length) await run(db().from(table).upsert(rows).setHeader(AUTOR_HEADER, autor), `Salvar ${table}`);
  const remove = db().from(table).delete();
  const ids = rows.map(r => r.id);
  await run((ids.length ? remove.not('id', 'in', `(${ids.join(',')})`) : remove.not('id', 'is', null)).setHeader(AUTOR_HEADER, autor), `Salvar ${table}`);
}
