// ─── Monitores (tabela "monitores" do Supabase) ─────────────────────────────────
// O portal envia a lista inteira a cada gravação (ver src/services/monitores.ts).
import type { Plugin } from 'vite';
import { requireUser, readJson, sendJson, sendError, HttpError } from './auth';
import { replaceTable, selectAll } from './supabase';
import { carregarCatalogo } from './catalogo';
import { toDbDate } from './datas';
import { withContractDefaults, type ContractFields } from '../src/contratos';

type History = { date: string, user: string, notes: string, actor: string }[];
type Status = 'ativo' | 'estoque' | 'defeito' | 'perdido';
const STATUS: Status[] = ['ativo', 'estoque', 'defeito', 'perdido'];

interface MonitorRow extends Partial<ContractFields> {
  id: string;
  serial: string;
  model: string;
  user: string;
  status: Status;
  notes: string;
  history: History;
}

// Linha do banco: colunas em português, início do contrato em AAAA-MM-DD (null = sem data)
interface MonitorDb extends Omit<ContractFields, 'inicio_contrato'> {
  inicio_contrato: string | null;
  id: string;
  serie: string;
  modelo: string;
  usuario: string;
  situacao: Status;
  observacoes: string;
  historico: History;
}

function fromDb(r: MonitorDb): MonitorRow {
  return withContractDefaults({
    id:           r.id,
    serial:       r.serie,
    model:        r.modelo,
    user:         r.usuario === '-' ? '' : (r.usuario || ''),
    status:       r.situacao,
    notes:        r.observacoes,
    contrato:     r.contrato,
    valor_mensal: r.valor_mensal == null ? null : Number(r.valor_mensal),
    inicio_contrato: r.inicio_contrato || '',
    fim_contrato: r.fim_contrato,
    history:      r.historico,
  }, r.serie);
}

function toDb(m: MonitorRow): MonitorDb {
  return {
    id:           m.id,
    serie:        m.serial,
    modelo:       m.model || '-',
    usuario:      (m.user || '').trim() || '-',
    situacao:     STATUS.includes(m.status) ? m.status : 'ativo',
    observacoes:  m.notes || '',
    contrato:     m.contrato || '',
    valor_mensal: m.valor_mensal ?? null,
    inicio_contrato: toDbDate(m.inicio_contrato),
    fim_contrato: m.fim_contrato || '',
    historico:    m.history || [],
  };
}

export function monitoresApiPlugin(): Plugin {
  return {
    name: 'monitores-api',
    configureServer(server) {
      server.middlewares.use('/api/monitores', (req, res) => {
        (async () => {
          if (req.method === 'GET') {
            await requireUser(req);
            await carregarCatalogo();
            return sendJson(res, 200, (await selectAll<MonitorDb>('monitores')).map(fromDb));
          }
          if (req.method === 'POST') {
            const user = await requireUser(req, 'editor');
            const list: MonitorRow[] = await readJson(req);
            if (!Array.isArray(list)) throw new HttpError(400, 'Esperado uma lista de monitores.');
            await replaceTable('monitores', list.map(toDb), user.email);
            return sendJson(res, 200, { ok: true });
          }
          throw new HttpError(405, 'Método não permitido.');
        })().catch(err => sendError(res, err));
      });
    }
  };
}
