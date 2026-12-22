// ─── Notebooks, celulares, monitores e catálogo de contratos ─────────────────────
// Mesmas regras e colunas de server/notebooks.ts, celulares.ts, monitores.ts e
// catalogo.ts (o servidor do Vite), trocando o supabase-js pelo UrlFetchApp.
import { loadCatalogo, withContractDefaults, type CatalogoContratos, type ContractFields } from '../../src/contratos';
import { exigirUsuario } from './acesso';
import { HttpError, excluir, excluirIds, filtroIgual, selecionar, selectAll, substituirTabela, upsert } from './supabase';

type Historico = { date: string, user: string, notes: string, actor: string }[];

// O portal manda AAAA-MM-DD (campos de data) ou DD/MM/AAAA (data de hoje); '-' = sem data
function dataDoBanco(texto: string | undefined): string | null {
  const t = (texto || '').trim();
  if (!t || t === '-') return null;
  const br = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(t);
  const iso = br ? `${br[3]}-${br[2].padStart(2, '0')}-${br[1].padStart(2, '0')}` : t;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(iso)) throw new HttpError(400, `Data inválida: "${t}". Use DD/MM/AAAA.`);
  return iso;
}

/**
 * Cada chamada do portal é uma execução nova do script, sem memória da anterior:
 * o catálogo é lido do banco sempre que uma rota precisa das regras de contrato.
 */
function carregarCatalogo(): CatalogoContratos {
  const [linha] = selecionar<{ valor: CatalogoContratos }>('configuracoes', filtroIgual('chave', 'catalogo_contratos'), 'valor');
  const catalogo = linha?.valor ?? { contratos: [] };
  loadCatalogo(catalogo);
  return catalogo;
}

function lista<T>(corpo: unknown, oQue: string): T[] {
  if (!Array.isArray(corpo)) throw new HttpError(400, `Esperado uma lista de ${oQue}.`);
  return corpo;
}

// ─── Notebooks ───────────────────────────────────────────────────────────────────
interface Notebook extends Partial<ContractFields> {
  id: string; serial: string; model: string; user: string;
  delivery_date: string; return_date: string; notes: string;
  is_deleted?: boolean; history: Historico; created_at?: string;
}
interface NotebookDb extends Omit<ContractFields, 'inicio_contrato'> {
  inicio_contrato: string | null;
  id: string; serie: string; modelo: string; usuario: string;
  data_entrega: string | null; data_devolucao: string | null;
  observacoes: string; historico: Historico; criado_em: string;
}

function notebookDoBanco(r: NotebookDb): Notebook {
  return withContractDefaults({
    id: r.id, serial: r.serie, model: r.modelo, user: r.usuario,
    delivery_date: r.data_entrega || '-', return_date: r.data_devolucao || '-',
    notes: r.observacoes, contrato: r.contrato,
    valor_mensal: r.valor_mensal == null ? null : Number(r.valor_mensal),
    inicio_contrato: r.inicio_contrato || '', fim_contrato: r.fim_contrato,
    is_deleted: false, created_at: new Date(r.criado_em).toISOString(), history: r.historico,
  }, r.serie);
}

// "criado_em" fica de fora: o banco preenche ao inserir e não muda nas atualizações
function notebookParaBanco(n: Notebook): Omit<NotebookDb, 'criado_em'> {
  return {
    id: n.id, serie: n.serial, modelo: n.model || '-', usuario: n.user || 'ESTOQUE',
    data_entrega: dataDoBanco(n.delivery_date), data_devolucao: dataDoBanco(n.return_date),
    observacoes: n.notes || '', contrato: n.contrato || '', valor_mensal: n.valor_mensal ?? null,
    inicio_contrato: dataDoBanco(n.inicio_contrato), fim_contrato: n.fim_contrato || '',
    historico: n.history || [],
  };
}

// ─── Celulares ───────────────────────────────────────────────────────────────────
type SituacaoCelular = 'ativo' | 'estoque' | 'devolvido' | 'defeito' | 'perdido';
const SITUACOES_CELULAR: SituacaoCelular[] = ['ativo', 'estoque', 'devolvido', 'defeito', 'perdido'];
interface Celular extends Partial<ContractFields> {
  id: string; imei: string; model: string; user: string;
  status: SituacaoCelular; notes: string; history: Historico;
}
interface CelularDb extends Omit<ContractFields, 'inicio_contrato'> {
  inicio_contrato: string | null;
  id: string; imei: string; modelo: string; usuario: string;
  situacao: SituacaoCelular; observacoes: string; historico: Historico;
}

function celularDoBanco(r: CelularDb): Celular {
  return withContractDefaults({
    id: r.id, imei: r.imei, model: r.modelo, user: r.usuario, status: r.situacao,
    notes: r.observacoes, contrato: r.contrato,
    valor_mensal: r.valor_mensal == null ? null : Number(r.valor_mensal),
    inicio_contrato: r.inicio_contrato || '', fim_contrato: r.fim_contrato, history: r.historico,
  }, r.imei);
}

function celularParaBanco(c: Celular): CelularDb {
  return {
    id: c.id, imei: c.imei, modelo: c.model || '-', usuario: c.user || '-',
    situacao: SITUACOES_CELULAR.includes(c.status) ? c.status : 'ativo',
    observacoes: c.notes || '', contrato: c.contrato || '', valor_mensal: c.valor_mensal ?? null,
    inicio_contrato: dataDoBanco(c.inicio_contrato), fim_contrato: c.fim_contrato || '',
    historico: c.history || [],
  };
}

// ─── Monitores ───────────────────────────────────────────────────────────────────
type SituacaoMonitor = 'ativo' | 'estoque' | 'defeito' | 'perdido';
const SITUACOES_MONITOR: SituacaoMonitor[] = ['ativo', 'estoque', 'defeito', 'perdido'];
interface Monitor extends Partial<ContractFields> {
  id: string; serial: string; model: string; user: string;
  status: SituacaoMonitor; notes: string; history: Historico;
}
interface MonitorDb extends Omit<ContractFields, 'inicio_contrato'> {
  inicio_contrato: string | null;
  id: string; serie: string; modelo: string; usuario: string;
  situacao: SituacaoMonitor; observacoes: string; historico: Historico;
}

function monitorDoBanco(r: MonitorDb): Monitor {
  return withContractDefaults({
    id: r.id, serial: r.serie, model: r.modelo,
    user: r.usuario === '-' ? '' : (r.usuario || ''),
    status: r.situacao, notes: r.observacoes, contrato: r.contrato,
    valor_mensal: r.valor_mensal == null ? null : Number(r.valor_mensal),
    inicio_contrato: r.inicio_contrato || '', fim_contrato: r.fim_contrato, history: r.historico,
  }, r.serie);
}

function monitorParaBanco(m: Monitor): MonitorDb {
  return {
    id: m.id, serie: m.serial, modelo: m.model || '-', usuario: (m.user || '').trim() || '-',
    situacao: SITUACOES_MONITOR.includes(m.status) ? m.status : 'ativo',
    observacoes: m.notes || '', contrato: m.contrato || '', valor_mensal: m.valor_mensal ?? null,
    inicio_contrato: dataDoBanco(m.inicio_contrato), fim_contrato: m.fim_contrato || '',
    historico: m.history || [],
  };
}

// ─── Rotas ───────────────────────────────────────────────────────────────────────
export const rotasDeEquipamentos: Record<string, (corpo: any) => unknown> = {
  'GET /api/contratos/catalogo': () => {
    exigirUsuario();
    return carregarCatalogo();
  },

  'GET /api/notebooks': () => {
    exigirUsuario();
    carregarCatalogo();
    return selectAll<NotebookDb>('notebooks').map(notebookDoBanco)
      .sort((a, b) => (b.created_at || '').localeCompare(a.created_at || ''));
  },
  'POST /api/notebooks/upsert': corpo => {
    const usuario = exigirUsuario('editor');
    const itens = lista<Notebook>(corpo, 'itens');
    carregarCatalogo();
    upsert('notebooks', itens.map(i => notebookParaBanco(withContractDefaults(i, i.serial))), usuario.email, 'Salvar notebooks');
    return { ok: true };
  },
  'POST /api/notebooks/delete': corpo => {
    const usuario = exigirUsuario('editor');
    excluirIds('notebooks', lista<string>(corpo, 'IDs'), usuario.email, 'Excluir notebooks');
    return { ok: true };
  },
  'POST /api/notebooks/reset': () => {
    const usuario = exigirUsuario('admin');
    excluir('notebooks', 'id=not.is.null', usuario.email, 'Limpar notebooks');
    return { ok: true };
  },

  'GET /api/celulares': () => {
    exigirUsuario();
    carregarCatalogo();
    return selectAll<CelularDb>('celulares').map(celularDoBanco);
  },
  'POST /api/celulares': corpo => {
    const usuario = exigirUsuario('editor');
    substituirTabela('celulares', lista<Celular>(corpo, 'celulares').map(celularParaBanco), usuario.email);
    return { ok: true };
  },

  'GET /api/monitores': () => {
    exigirUsuario();
    carregarCatalogo();
    return selectAll<MonitorDb>('monitores').map(monitorDoBanco);
  },
  'POST /api/monitores': corpo => {
    const usuario = exigirUsuario('editor');
    substituirTabela('monitores', lista<Monitor>(corpo, 'monitores').map(monitorParaBanco), usuario.email);
    return { ok: true };
  },
};
