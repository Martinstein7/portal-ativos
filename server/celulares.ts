// ─── Celulares (tabela "celulares" do Supabase) ─────────────────────────────────
// O portal envia a lista inteira a cada gravação (ver src/services/celulares.ts).
import type { Plugin } from 'vite';
import { requireUser, readJson, sendJson, sendError, HttpError } from './auth';
import { replaceTable, selectAll } from './supabase';
import { carregarCatalogo } from './catalogo';
import { toDbDate } from './datas';
import { withContractDefaults, type ContractFields } from '../src/contratos';

type History = { date: string, user: string, notes: string, actor: string }[];
type Status = 'ativo' | 'estoque' | 'devolvido' | 'defeito' | 'perdido';
const STATUS: Status[] = ['ativo', 'estoque', 'devolvido', 'defeito', 'perdido'];

interface CelularRow extends Partial<ContractFields> {
  id: string;
  imei: string;
  model: string;
  user: string;
  status: Status;
  notes: string;
  history: History;
}

// Linha do banco: colunas em português, início do contrato em AAAA-MM-DD (null = sem data)
interface CelularDb extends Omit<ContractFields, 'inicio_contrato'> {
  inicio_contrato: string | null;
  id: string;
  imei: string;
  modelo: string;
  usuario: string;
  situacao: Status;
  observacoes: string;
  historico: History;
}

function fromDb(r: CelularDb): CelularRow {
  return withContractDefaults({
    id:           r.id,
    imei:         r.imei,
    model:        r.modelo,
    user:         r.usuario,
    status:       r.situacao,
    notes:        r.observacoes,
    contrato:     r.contrato,
    valor_mensal: r.valor_mensal == null ? null : Number(r.valor_mensal),
    inicio_contrato: r.inicio_contrato || '',
    fim_contrato: r.fim_contrato,
    history:      r.historico,
  }, r.imei);
}

function toDb(c: CelularRow): CelularDb {
  return {
    id:           c.id,
    imei:         c.imei,
    modelo:       c.model || '-',
    usuario:      c.user || '-',
    situacao:     STATUS.includes(c.status) ? c.status : 'ativo',
    observacoes:  c.notes || '',
    contrato:     c.contrato || '',
    valor_mensal: c.valor_mensal ?? null,
    inicio_contrato: toDbDate(c.inicio_contrato),
    fim_contrato: c.fim_contrato || '',
    historico:    c.history || [],
  };
}

export function celularesApiPlugin(): Plugin {
  return {
    name: 'celulares-api',
    configureServer(server) {
      server.middlewares.use('/api/celulares', (req, res) => {
        (async () => {
          if (req.method === 'GET') {
            await requireUser(req);
            await carregarCatalogo();
            return sendJson(res, 200, (await selectAll<CelularDb>('celulares')).map(fromDb));
          }
          if (req.method === 'POST') {
            const user = await requireUser(req, 'editor');
            const list: CelularRow[] = await readJson(req);
            if (!Array.isArray(list)) throw new HttpError(400, 'Esperado uma lista de celulares.');
            await replaceTable('celulares', list.map(toDb), user.email);
            return sendJson(res, 200, { ok: true });
          }
          throw new HttpError(405, 'Método não permitido.');
        })().catch(err => sendError(res, err));
      });
    }
  };
}
