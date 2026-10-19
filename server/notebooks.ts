// ─── Planilha local de Notebooks (substitui a tabela "notebooks" do Supabase) ───
// Na primeira execução é populada a partir da aba "CONTROLE MAQUINAS" de
// Controle_2026.xlsx, se ela existir na raiz do projeto.
import { promises as fs } from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import ExcelJS from 'exceljs';
import type { Plugin } from 'vite';
import { requireUser, readJson, sendJson, sendError, HttpError } from './auth';
import { cellText, columnReader, CONTRACT_COLUMNS, contractCellValues, styleContractCells, readContractCells, migrateContractColumns } from './planilha';
import { withContractDefaults, type ContractFields } from '../src/contratos';

const NOTEBOOKS_FILE = path.resolve(__dirname, '..', 'Notebooks.xlsx');
const SEED_FILE = path.resolve(__dirname, '..', 'Controle_2026.xlsx');

interface NotebookRow extends Partial<ContractFields> {
  id: string;
  serial: string;
  model: string;
  user: string;
  delivery_date: string;
  return_date: string;
  notes: string;
  is_deleted?: boolean;
  history: { date: string, user: string, notes: string, actor: string }[];
  created_at?: string;
}

async function writeNotebooksFile(list: NotebookRow[]): Promise<void> {
  const workbook = new ExcelJS.Workbook();
  workbook.creator = 'Gestão de Ativos';
  workbook.created = new Date();

  const sheet = workbook.addWorksheet('Notebooks', { views: [{ state: 'frozen', ySplit: 1 }] });
  sheet.columns = [
    { header: 'Nº de Série',             key: 'serial',        width: 20 },
    { header: 'Modelo',                  key: 'model',         width: 25 },
    { header: 'Usuário / Status',        key: 'user',          width: 28 },
    { header: 'Data de Entrega',         key: 'delivery_date', width: 16 },
    { header: 'Data de Devolução',       key: 'return_date',   width: 16 },
    { header: 'Observações',             key: 'notes',         width: 40 },
    ...CONTRACT_COLUMNS,
    { header: 'ID (uso interno)',        key: 'id',            width: 10 },
    { header: 'Criado em (uso interno)', key: 'created_at',    width: 10 },
    { header: 'Histórico (uso interno)', key: 'history',       width: 10 },
  ];

  const headerRow = sheet.getRow(1);
  headerRow.eachCell(cell => {
    cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF132E88' } };
    cell.font = { color: { argb: 'FFFFFFFF' }, bold: true, name: 'Inter', size: 11 };
    cell.alignment = { vertical: 'middle', horizontal: 'center' };
  });
  headerRow.height = 28;

  list.forEach(n => {
    const row = sheet.addRow({
      serial:        n.serial,
      model:         n.model || '-',
      user:          n.user || 'ESTOQUE',
      delivery_date: n.delivery_date || '-',
      return_date:   n.return_date || '-',
      notes:         n.notes || '',
      ...contractCellValues(n),
      id:            n.id,
      created_at:    n.created_at || '',
      history:       JSON.stringify(n.history || [])
    });
    styleContractCells(row);
    ['id', 'created_at', 'history'].forEach(key => {
      row.getCell(key).font = { size: 8, color: { argb: 'FFAAAAAA' } };
    });
  });

  const buffer = await workbook.xlsx.writeBuffer();

  // Pasta sincronizada pelo OneDrive pode bloquear o arquivo por instantes
  const MAX_ATTEMPTS = 5;
  for (let attempt = 1; attempt <= MAX_ATTEMPTS; attempt++) {
    try {
      await fs.writeFile(NOTEBOOKS_FILE, Buffer.from(buffer));
      return;
    } catch (err: any) {
      const isLocked = err.code === 'EBUSY' || err.code === 'EPERM';
      if (!isLocked || attempt === MAX_ATTEMPTS) {
        if (isLocked) {
          throw new Error('O arquivo Notebooks.xlsx está aberto em outro programa (ex: Excel). Feche-o e tente novamente.');
        }
        throw err;
      }
      await new Promise(resolve => setTimeout(resolve, 300));
    }
  }
}

async function readSeedFile(): Promise<NotebookRow[]> {
  try {
    await fs.access(SEED_FILE);
  } catch {
    return [];
  }
  const workbook = new ExcelJS.Workbook();
  await workbook.xlsx.readFile(SEED_FILE);
  const sheet = workbook.worksheets.find(ws => ws.name.trim().toUpperCase() === 'CONTROLE MAQUINAS') || workbook.worksheets[0];
  if (!sheet) return [];

  const now = new Date().toISOString();
  const today = new Date().toLocaleDateString('pt-BR');
  const list: NotebookRow[] = [];
  sheet.eachRow((row, rowNumber) => {
    if (rowNumber === 1) return; // cabeçalho
    const serial = cellText(row.getCell(1).value);
    if (!serial) return;
    const user = cellText(row.getCell(2).value) || 'ESTOQUE';
    const lastUser = cellText(row.getCell(3).value);
    list.push({
      id: crypto.randomUUID(),
      serial,
      model: '-',
      user,
      delivery_date: '-',
      return_date: '-',
      notes: lastUser ? `Último usuário: ${lastUser}` : '',
      ...withContractDefaults({}, serial),
      is_deleted: false,
      created_at: now,
      history: [{ date: today, user, notes: 'Importado de Controle_2026.xlsx', actor: 'sistema' }]
    });
  });
  return list;
}

async function readNotebooksFile(): Promise<NotebookRow[]> {
  try {
    await fs.access(NOTEBOOKS_FILE);
  } catch {
    const seed = await readSeedFile(); // primeira execução
    await writeNotebooksFile(seed);
    return seed;
  }

  const workbook = new ExcelJS.Workbook();
  await workbook.xlsx.readFile(NOTEBOOKS_FILE);
  const sheet = workbook.worksheets[0];
  if (!sheet) return [];

  const cols = columnReader(sheet);
  const list: NotebookRow[] = [];
  sheet.eachRow((row, rowNumber) => {
    if (rowNumber === 1) return;
    const serial = cols.text(row, 'Nº de Série');
    if (!serial) return;
    let history: NotebookRow['history'] = [];
    try { history = JSON.parse(cols.text(row, 'Histórico (uso interno)') || '[]'); } catch { history = []; }
    list.push(withContractDefaults({
      id:            cols.text(row, 'ID (uso interno)') || crypto.randomUUID(),
      serial,
      model:         cols.text(row, 'Modelo') || '-',
      user:          cols.text(row, 'Usuário / Status') || 'ESTOQUE',
      delivery_date: cols.text(row, 'Data de Entrega') || '-',
      return_date:   cols.text(row, 'Data de Devolução') || '-',
      notes:         cols.text(row, 'Observações'),
      ...readContractCells(row, cols),
      is_deleted:    false,
      created_at:    cols.text(row, 'Criado em (uso interno)'),
      history
    }, serial));
  });
  return list;
}

// Escritas em fila: duas pessoas salvando ao mesmo tempo não se sobrescrevem
let queue: Promise<unknown> = Promise.resolve();
function mutate(fn: (list: NotebookRow[]) => NotebookRow[]): Promise<void> {
  const run = queue.then(async () => {
    const list = await readNotebooksFile();
    await writeNotebooksFile(fn(list));
  });
  queue = run.catch(() => {});
  return run;
}

function sortNewestFirst(list: NotebookRow[]): NotebookRow[] {
  return [...list].sort((a, b) => (b.created_at || '').localeCompare(a.created_at || ''));
}

export function notebooksApiPlugin(): Plugin {
  return {
    name: 'notebooks-api',
    configureServer(server) {
      queue = queue.then(() => migrateContractColumns(NOTEBOOKS_FILE, readNotebooksFile, writeNotebooksFile))
        .catch(err => console.error('Falha ao migrar Notebooks.xlsx:', err.message));
      server.middlewares.use('/api/notebooks', (req, res) => {
        (async () => {
          const route = `${req.method} ${(req.url || '/').split('?')[0]}`;
          switch (route) {
            case 'GET /': {
              await requireUser(req);
              await queue;
              return sendJson(res, 200, sortNewestFirst(await readNotebooksFile()));
            }
            case 'POST /upsert': {
              await requireUser(req, 'editor');
              const items: NotebookRow[] = await readJson(req);
              if (!Array.isArray(items)) throw new HttpError(400, 'Esperado uma lista de itens.');
              const now = new Date().toISOString();
              await mutate(list => {
                const byId = new Map(list.map(n => [n.id, n]));
                items.forEach(item => {
                  const existing = byId.get(item.id);
                  byId.set(item.id, withContractDefaults({ ...item, created_at: existing?.created_at || item.created_at || now }, item.serial));
                });
                return [...byId.values()];
              });
              return sendJson(res, 200, { ok: true });
            }
            case 'POST /delete': {
              await requireUser(req, 'editor');
              const ids: string[] = await readJson(req);
              if (!Array.isArray(ids)) throw new HttpError(400, 'Esperado uma lista de IDs.');
              const remove = new Set(ids);
              await mutate(list => list.filter(n => !remove.has(n.id)));
              return sendJson(res, 200, { ok: true });
            }
            case 'POST /reset': {
              await requireUser(req, 'admin');
              await mutate(() => []);
              return sendJson(res, 200, { ok: true });
            }
          }
          throw new HttpError(404, 'Rota não encontrada.');
        })().catch(err => sendError(res, err));
      });
    }
  };
}
