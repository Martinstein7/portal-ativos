import { defineConfig, loadEnv, type Plugin } from 'vite';
import { promises as fs } from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import ExcelJS from 'exceljs';
import { authApiPlugin, requireUser, sendError } from './server/auth';
import { notebooksApiPlugin } from './server/notebooks';
import { catalogoApiPlugin } from './server/catalogo';
import { columnReader, CONTRACT_COLUMNS, contractCellValues, styleContractCells, readContractCells, migrateContractColumns } from './server/planilha';
import { withContractDefaults, type ContractFields } from './src/contratos';

// ─── Planilha local de Celulares ────────────────────────────────────────────────
// Vive dentro do próprio projeto e é lida/gravada pelo servidor de dev do Vite
// (Node tem acesso livre ao disco — nada de pedir permissão de arquivo no navegador).
const CELULARES_FILE = path.resolve(__dirname, 'Celulares.xlsx');
// ─── Planilha local de Monitores (mesmo esquema, sem vínculo de usuário) ────────
const MONITORES_FILE = path.resolve(__dirname, 'Monitores.xlsx');

interface CelularRow extends Partial<ContractFields> {
  id: string;
  imei: string;
  model: string;
  user: string;
  status: 'ativo' | 'devolvido' | 'defeito' | 'perdido';
  notes: string;
  history: { date: string, user: string, notes: string, actor: string }[];
}

const STATUS_LABEL: Record<CelularRow['status'], string> = {
  ativo: 'Ativo', devolvido: 'Devolvido', defeito: 'Defeito', perdido: 'Perdido'
};
const STATUS_COLOR: Record<CelularRow['status'], string> = {
  ativo: 'FFF59E0B', devolvido: 'FF14B8A6', defeito: 'FF6366F1', perdido: 'FFF87171'
};

async function writeCelularesFile(list: CelularRow[]): Promise<void> {
  const workbook = new ExcelJS.Workbook();
  workbook.creator = 'Gestão de Ativos';
  workbook.created = new Date();

  const sheet = workbook.addWorksheet('Celulares', { views: [{ state: 'frozen', ySplit: 1 }] });
  sheet.columns = [
    { header: 'IMEI / Nº de Série', key: 'imei',    width: 24 },
    { header: 'Modelo',             key: 'model',   width: 22 },
    { header: 'Usuário',            key: 'user',    width: 24 },
    { header: 'Situação',           key: 'status',  width: 14 },
    { header: 'Observações',        key: 'notes',   width: 35 },
    ...CONTRACT_COLUMNS,
    { header: 'Histórico (uso interno)', key: 'history', width: 10 },
  ];

  const headerRow = sheet.getRow(1);
  headerRow.eachCell(cell => {
    cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF7C3AED' } };
    cell.font = { color: { argb: 'FFFFFFFF' }, bold: true, name: 'Inter', size: 11 };
    cell.alignment = { vertical: 'middle', horizontal: 'center' };
  });
  headerRow.height = 28;

  list.forEach(c => {
    const row = sheet.addRow({
      imei:    c.imei,
      model:   c.model || '-',
      user:    c.user || '-',
      status:  STATUS_LABEL[c.status] || 'Ativo',
      notes:   c.notes || '',
      ...contractCellValues(c),
      history: JSON.stringify(c.history || [])
    });
    styleContractCells(row);
    const statusCell = row.getCell('status');
    statusCell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: STATUS_COLOR[c.status] || STATUS_COLOR.ativo } };
    statusCell.font = { color: { argb: 'FFFFFFFF' }, bold: true };
    statusCell.alignment = { horizontal: 'center' };
    row.getCell('history').font = { size: 8, color: { argb: 'FFAAAAAA' } };
  });

  const buffer = await workbook.xlsx.writeBuffer();

  // O arquivo vive numa pasta sincronizada pelo OneDrive, que às vezes o bloqueia
  // por uma fração de segundo enquanto sincroniza — algumas tentativas resolvem isso.
  const MAX_ATTEMPTS = 5;
  for (let attempt = 1; attempt <= MAX_ATTEMPTS; attempt++) {
    try {
      await fs.writeFile(CELULARES_FILE, Buffer.from(buffer));
      return;
    } catch (err: any) {
      const isLocked = err.code === 'EBUSY' || err.code === 'EPERM';
      if (!isLocked || attempt === MAX_ATTEMPTS) {
        if (isLocked) {
          throw new Error('O arquivo Celulares.xlsx está aberto em outro programa (ex: Excel). Feche-o e tente novamente.');
        }
        throw err;
      }
      await new Promise(resolve => setTimeout(resolve, 300));
    }
  }
}

async function readCelularesFile(): Promise<CelularRow[]> {
  try {
    await fs.access(CELULARES_FILE);
  } catch {
    await writeCelularesFile([]); // primeira execução: cria a planilha só com o cabeçalho
    return [];
  }

  const workbook = new ExcelJS.Workbook();
  await workbook.xlsx.readFile(CELULARES_FILE);
  const sheet = workbook.worksheets[0];
  if (!sheet) return [];

  const cols = columnReader(sheet);
  const celulares: CelularRow[] = [];
  sheet.eachRow((row, rowNumber) => {
    if (rowNumber === 1) return; // cabeçalho
    const imei = cols.text(row, 'IMEI / Nº de Série');
    if (!imei) return;
    const statusRaw = cols.text(row, 'Situação').toLowerCase();
    const status: CelularRow['status'] = statusRaw.includes('devolv') ? 'devolvido'
      : statusRaw.includes('defeito') ? 'defeito'
      : statusRaw.includes('perdid') ? 'perdido'
      : 'ativo';
    let history: CelularRow['history'] = [];
    try { history = JSON.parse(cols.text(row, 'Histórico (uso interno)') || '[]'); } catch { history = []; }
    celulares.push(withContractDefaults({
      id: `${rowNumber}`,
      imei,
      model: cols.text(row, 'Modelo'),
      user: cols.text(row, 'Usuário'),
      status,
      notes: cols.text(row, 'Observações'),
      ...readContractCells(row, cols),
      history,
    }, imei));
  });
  return celulares;
}

// ─── Monitores ───────────────────────────────────────────────────────────────────
interface MonitorRow extends Partial<ContractFields> {
  id: string;
  serial: string;
  model: string;
  status: 'ativo' | 'estoque' | 'defeito' | 'perdido';
  notes: string;
  history: { date: string, user: string, notes: string, actor: string }[];
}

const MONITOR_STATUS_LABEL: Record<MonitorRow['status'], string> = {
  ativo: 'Ativo', estoque: 'Estoque', defeito: 'Defeito', perdido: 'Perdido'
};
const MONITOR_STATUS_COLOR: Record<MonitorRow['status'], string> = {
  ativo: 'FFF59E0B', estoque: 'FF10B981', defeito: 'FF6366F1', perdido: 'FFF87171'
};

async function writeMonitoresFile(list: MonitorRow[]): Promise<void> {
  const workbook = new ExcelJS.Workbook();
  workbook.creator = 'Gestão de Ativos';
  workbook.created = new Date();

  const sheet = workbook.addWorksheet('Monitores', { views: [{ state: 'frozen', ySplit: 1 }] });
  sheet.columns = [
    { header: 'Nº de Série',            key: 'serial',  width: 24 },
    { header: 'Modelo',                 key: 'model',   width: 40 },
    { header: 'Situação',               key: 'status',  width: 14 },
    { header: 'Observações',            key: 'notes',   width: 35 },
    ...CONTRACT_COLUMNS,
    { header: 'Histórico (uso interno)', key: 'history', width: 10 },
  ];

  const headerRow = sheet.getRow(1);
  headerRow.eachCell(cell => {
    cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF7C3AED' } };
    cell.font = { color: { argb: 'FFFFFFFF' }, bold: true, name: 'Inter', size: 11 };
    cell.alignment = { vertical: 'middle', horizontal: 'center' };
  });
  headerRow.height = 28;

  list.forEach(m => {
    const row = sheet.addRow({
      serial:  m.serial,
      model:   m.model || '-',
      status:  MONITOR_STATUS_LABEL[m.status] || 'Ativo',
      notes:   m.notes || '',
      ...contractCellValues(m),
      history: JSON.stringify(m.history || [])
    });
    styleContractCells(row);
    const statusCell = row.getCell('status');
    statusCell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: MONITOR_STATUS_COLOR[m.status] || MONITOR_STATUS_COLOR.ativo } };
    statusCell.font = { color: { argb: 'FFFFFFFF' }, bold: true };
    statusCell.alignment = { horizontal: 'center' };
    row.getCell('history').font = { size: 8, color: { argb: 'FFAAAAAA' } };
  });

  const buffer = await workbook.xlsx.writeBuffer();

  const MAX_ATTEMPTS = 5;
  for (let attempt = 1; attempt <= MAX_ATTEMPTS; attempt++) {
    try {
      await fs.writeFile(MONITORES_FILE, Buffer.from(buffer));
      return;
    } catch (err: any) {
      const isLocked = err.code === 'EBUSY' || err.code === 'EPERM';
      if (!isLocked || attempt === MAX_ATTEMPTS) {
        if (isLocked) {
          throw new Error('O arquivo Monitores.xlsx está aberto em outro programa (ex: Excel). Feche-o e tente novamente.');
        }
        throw err;
      }
      await new Promise(resolve => setTimeout(resolve, 300));
    }
  }
}

async function readMonitoresFile(): Promise<MonitorRow[]> {
  try {
    await fs.access(MONITORES_FILE);
  } catch {
    await writeMonitoresFile([]); // primeira execução: cria a planilha só com o cabeçalho
    return [];
  }

  const workbook = new ExcelJS.Workbook();
  await workbook.xlsx.readFile(MONITORES_FILE);
  const sheet = workbook.worksheets[0];
  if (!sheet) return [];

  const cols = columnReader(sheet);
  const monitores: MonitorRow[] = [];
  sheet.eachRow((row, rowNumber) => {
    if (rowNumber === 1) return; // cabeçalho
    const serial = cols.text(row, 'Nº de Série');
    if (!serial) return;
    const statusRaw = cols.text(row, 'Situação').toLowerCase();
    const status: MonitorRow['status'] = statusRaw.includes('estoque') ? 'estoque'
      : statusRaw.includes('defeito') ? 'defeito'
      : statusRaw.includes('perdid') ? 'perdido'
      : 'ativo';
    let history: MonitorRow['history'] = [];
    try { history = JSON.parse(cols.text(row, 'Histórico (uso interno)') || '[]'); } catch { history = []; }
    monitores.push(withContractDefaults({
      id: `${rowNumber}`,
      serial,
      model: cols.text(row, 'Modelo'),
      status,
      notes: cols.text(row, 'Observações'),
      ...readContractCells(row, cols),
      history,
    }, serial));
  });
  return monitores;
}

function monitoresApiPlugin(): Plugin {
  return {
    name: 'monitores-api',
    configureServer(server) {
      migrateContractColumns(MONITORES_FILE, readMonitoresFile, writeMonitoresFile)
        .catch(err => console.error('Falha ao migrar Monitores.xlsx:', err.message));
      server.middlewares.use('/api/monitores', (req, res) => {
        if (req.method === 'GET') {
          readMonitoresFile()
            .then(data => {
              res.setHeader('Content-Type', 'application/json');
              res.end(JSON.stringify(data));
            })
            .catch(err => {
              res.statusCode = 500;
              res.end(JSON.stringify({ error: err.message }));
            });
          return;
        }
        if (req.method === 'POST') {
          let body = '';
          req.on('data', chunk => { body += chunk; });
          req.on('end', () => {
            Promise.resolve()
              .then(() => writeMonitoresFile(JSON.parse(body || '[]')))
              .then(() => {
                res.setHeader('Content-Type', 'application/json');
                res.end(JSON.stringify({ ok: true }));
              })
              .catch(err => {
                res.statusCode = 500;
                res.end(JSON.stringify({ error: err.message }));
              });
          });
          return;
        }
        res.statusCode = 405;
        res.end();
      });
    }
  };
}

function celularesApiPlugin(): Plugin {
  return {
    name: 'celulares-api',
    configureServer(server) {
      migrateContractColumns(CELULARES_FILE, readCelularesFile, writeCelularesFile)
        .catch(err => console.error('Falha ao migrar Celulares.xlsx:', err.message));
      server.middlewares.use('/api/celulares', (req, res) => {
        if (req.method === 'GET') {
          readCelularesFile()
            .then(data => {
              res.setHeader('Content-Type', 'application/json');
              res.end(JSON.stringify(data));
            })
            .catch(err => {
              res.statusCode = 500;
              res.end(JSON.stringify({ error: err.message }));
            });
          return;
        }
        if (req.method === 'POST') {
          let body = '';
          req.on('data', chunk => { body += chunk; });
          req.on('end', () => {
            Promise.resolve()
              .then(() => writeCelularesFile(JSON.parse(body || '[]')))
              .then(() => {
                res.setHeader('Content-Type', 'application/json');
                res.end(JSON.stringify({ ok: true }));
              })
              .catch(err => {
                res.statusCode = 500;
                res.end(JSON.stringify({ error: err.message }));
              });
          });
          return;
        }
        res.statusCode = 405;
        res.end();
      });
    }
  };
}

// IP da máquina na rede local — usado para montar links de convite que funcionem
// em outros computadores mesmo quando o admin abre o portal via localhost.
function getLanHost(): string {
  const addresses = Object.values(os.networkInterfaces())
    .flat()
    .filter(a => a && a.family === 'IPv4' && !a.internal)
    .map(a => a!.address);
  return addresses.find(a => /^(192\.168|10\.|172\.(1[6-9]|2\d|3[01])\.)/.test(a)) || addresses[0] || '';
}

// Celulares e monitores: leitura exige login; gravação exige Editor ou Admin.
// Registrado antes das APIs para barrar a requisição antes de tocar na planilha.
function planilhasGuardPlugin(): Plugin {
  return {
    name: 'planilhas-guard',
    configureServer(server) {
      for (const route of ['/api/celulares', '/api/monitores']) {
        server.middlewares.use(route, (req, res, next) => {
          requireUser(req, req.method === 'GET' ? 'viewer' : 'editor')
            .then(() => next())
            .catch(err => sendError(res, err));
        });
      }
    }
  };
}

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), '');
  return {
    plugins: [
      authApiPlugin({ bootstrapAdmin: env.ADMIN_EMAIL }),
      catalogoApiPlugin(),
      planilhasGuardPlugin(),
      notebooksApiPlugin(),
      celularesApiPlugin(),
      monitoresApiPlugin(),
    ],
    define: { __LAN_HOST__: JSON.stringify(getLanHost()) },
  };
});
