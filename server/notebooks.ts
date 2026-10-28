// ─── Notebooks (tabela "notebooks" do Supabase) ─────────────────────────────────
import type { Plugin } from 'vite';
import { requireUser, readJson, sendJson, sendError, HttpError } from './auth';
import { db, run, selectAll, AUTOR_HEADER } from './supabase';
import { carregarCatalogo } from './catalogo';
import { withContractDefaults, type ContractFields } from '../src/contratos';

type History = { date: string, user: string, notes: string, actor: string }[];

interface NotebookRow extends Partial<ContractFields> {
  id: string;
  serial: string;
  model: string;
  user: string;
  delivery_date: string;
  return_date: string;
  notes: string;
  is_deleted?: boolean;
  history: History;
  created_at?: string;
}

// Linha do banco: colunas em português, datas em AAAA-MM-DD (null = sem data)
interface NotebookDb extends ContractFields {
  id: string;
  serie: string;
  modelo: string;
  usuario: string;
  data_entrega: string | null;
  data_devolucao: string | null;
  observacoes: string;
  historico: History;
  criado_em: string;
}

function fromDb(r: NotebookDb): NotebookRow {
  return withContractDefaults({
    id:            r.id,
    serial:        r.serie,
    model:         r.modelo,
    user:          r.usuario,
    delivery_date: r.data_entrega || '-',
    return_date:   r.data_devolucao || '-',
    notes:         r.observacoes,
    contrato:      r.contrato,
    valor_mensal:  r.valor_mensal == null ? null : Number(r.valor_mensal),
    fim_contrato:  r.fim_contrato,
    is_deleted:    false,
    created_at:    new Date(r.criado_em).toISOString(),
    history:       r.historico,
  }, r.serie);
}

// "criado_em" fica de fora: o banco preenche ao inserir e não muda nas atualizações
function toDb(n: NotebookRow): Omit<NotebookDb, 'criado_em'> {
  return {
    id:             n.id,
    serie:          n.serial,
    modelo:         n.model || '-',
    usuario:        n.user || 'ESTOQUE',
    data_entrega:   toDbDate(n.delivery_date),
    data_devolucao: toDbDate(n.return_date),
    observacoes:    n.notes || '',
    contrato:       n.contrato || '',
    valor_mensal:   n.valor_mensal ?? null,
    fim_contrato:   n.fim_contrato || '',
    historico:      n.history || [],
  };
}

// O portal manda AAAA-MM-DD (campos de data) ou DD/MM/AAAA (data de hoje); '-' = sem data
function toDbDate(text: string | undefined): string | null {
  const t = (text || '').trim();
  if (!t || t === '-') return null;
  const br = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(t);
  const iso = br ? `${br[3]}-${br[2].padStart(2, '0')}-${br[1].padStart(2, '0')}` : t;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(iso)) throw new HttpError(400, `Data inválida: "${t}". Use DD/MM/AAAA.`);
  return iso;
}

function sortNewestFirst(list: NotebookRow[]): NotebookRow[] {
  return [...list].sort((a, b) => (b.created_at || '').localeCompare(a.created_at || ''));
}

export function notebooksApiPlugin(): Plugin {
  return {
    name: 'notebooks-api',
    configureServer(server) {
      server.middlewares.use('/api/notebooks', (req, res) => {
        (async () => {
          const route = `${req.method} ${(req.url || '/').split('?')[0]}`;
          switch (route) {
            case 'GET /': {
              await requireUser(req);
              await carregarCatalogo();
              return sendJson(res, 200, sortNewestFirst((await selectAll<NotebookDb>('notebooks')).map(fromDb)));
            }
            case 'POST /upsert': {
              const user = await requireUser(req, 'editor');
              const items: NotebookRow[] = await readJson(req);
              if (!Array.isArray(items)) throw new HttpError(400, 'Esperado uma lista de itens.');
              await carregarCatalogo();
              const rows = items.map(item => toDb(withContractDefaults(item, item.serial)));
              if (rows.length) await run(db().from('notebooks').upsert(rows).setHeader(AUTOR_HEADER, user.email), 'Salvar notebooks');
              return sendJson(res, 200, { ok: true });
            }
            case 'POST /delete': {
              const user = await requireUser(req, 'editor');
              const ids: string[] = await readJson(req);
              if (!Array.isArray(ids)) throw new HttpError(400, 'Esperado uma lista de IDs.');
              if (ids.length) await run(db().from('notebooks').delete().in('id', ids).setHeader(AUTOR_HEADER, user.email), 'Excluir notebooks');
              return sendJson(res, 200, { ok: true });
            }
            case 'POST /reset': {
              const user = await requireUser(req, 'admin');
              await run(db().from('notebooks').delete().not('id', 'is', null).setHeader(AUTOR_HEADER, user.email), 'Limpar notebooks');
              return sendJson(res, 200, { ok: true });
            }
          }
          throw new HttpError(404, 'Rota não encontrada.');
        })().catch(err => sendError(res, err));
      });
    }
  };
}
