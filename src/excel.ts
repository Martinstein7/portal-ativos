import ExcelJS from 'exceljs';
import { EMPRESA } from './marca';
import { formatFim, formatInicio, type ContractFields } from './contratos';
import type { Celular } from './services/celulares';
import type { Monitor } from './services/monitores';

export interface Notebook extends Partial<ContractFields> {
  id: string;
  serial: string;
  model: string;
  user: string;
  delivery_date: string;
  return_date: string;
  notes: string;
  is_deleted?: boolean;
  history: { date: string, user: string, notes: string, actor: string }[];
}

// ─── IMPORT ────────────────────────────────────────────────────────────────────

export async function parseExcel(data: ArrayBuffer): Promise<Notebook[]> {
  const workbook = new ExcelJS.Workbook();
  await workbook.xlsx.load(data);

  const worksheet = workbook.worksheets[0];
  if (!worksheet) return [];

  // Read header row to map column names
  const headers: string[] = [];
  worksheet.getRow(1).eachCell((cell, colNumber) => {
    headers[colNumber] = String(cell.value || '').trim().toLowerCase()
      .normalize('NFD').replace(/[\u0300-\u036f]/g, ''); // remove accents
  });

  const findColIndex = (possibleKeys: string[]) => {
    return headers.findIndex(h => possibleKeys.includes(h));
  };

  const serialCol   = findColIndex(['numero de serie', 'serial', 'serie', 'id']);
  const modelCol    = findColIndex(['modelo', 'tipo', 'model', 'configuracao', 'description']);
  const userCol     = findColIndex(['usuario', 'user', 'nome']);
  const deliveryCol = findColIndex(['data de entrega', 'entrega', 'delivery']);
  const returnCol   = findColIndex(['data de devolucao', 'devolucao', 'return']);
  const notesCol    = findColIndex(['anotacoes', 'notas', 'notes', 'observacoes']);

  const notebooks: Notebook[] = [];

  worksheet.eachRow((row, rowNumber) => {
    if (rowNumber === 1) return; // skip header

    const getCell = (idx: number) => idx > 0 ? row.getCell(idx).value : undefined;

    const serial = String(getCell(serialCol) ?? '').trim();
    if (!serial) return; // skip empty rows

    notebooks.push({
      id: crypto.randomUUID(),
      serial,
      model:         String(getCell(modelCol)    ?? '-').trim() || '-',
      user:          String(getCell(userCol)      ?? 'ESTOQUE').trim() || 'ESTOQUE',
      delivery_date: formatDate(getCell(deliveryCol)),
      return_date:   formatDate(getCell(returnCol)),
      notes:         String(getCell(notesCol)     ?? '').trim(),
      is_deleted:    false,
      history:       []
    });
  });

  return notebooks;
}

// ─── EXPORT ────────────────────────────────────────────────────────────────────

type ExportColumn = { header: string, key: string, width: number, wrap?: boolean };

// Colunas de contrato, iguais nas três exportações
const CONTRACT_COLUMNS: ExportColumn[] = [
  { header: 'Contrato',           key: 'contrato',        width: 22 },
  { header: 'Valor mensal (R$)',  key: 'valor_mensal',    width: 16 },
  { header: 'Início do contrato', key: 'inicio_contrato', width: 18 },
  { header: 'Fim do contrato',    key: 'fim_contrato',    width: 18 },
];

function contractValues(item: Partial<ContractFields>) {
  return {
    contrato:        item.contrato || '',
    valor_mensal:    item.valor_mensal ?? null,
    inicio_contrato: item.inicio_contrato ? formatInicio(item.inicio_contrato) : '',
    fim_contrato:    item.fim_contrato ? formatFim(item.fim_contrato) : ''
  };
}

// Cor da célula "Situação", pelo texto que aparece nela
const STATUS_COLORS: Record<string, string> = {
  'Defeito': 'FF6366F1', 'Defeito / Manutenção': 'FF6366F1', 'Perdido': 'FFF87171', 'Sinistro': 'FF7E22CE',
  'Reversa': 'FFA855F7', 'Treinamento': 'FF3B82F6',
  'Devolvida': 'FF0D9488', 'Devolvido': 'FF0D9488', 'Estoque': 'FF10B981', 'Em Uso': 'FFFFB73F', 'Ativo': 'FFFFB73F'
};

/** Monta a planilha (cabeçalho, situação colorida, linhas alternadas) e baixa o arquivo. */
async function downloadSheet(sheetName: string, filePrefix: string, columns: ExportColumn[], rows: Record<string, unknown>[]) {
  const workbook = new ExcelJS.Workbook();
  workbook.creator = `${EMPRESA} · Gestão de Ativos`;
  workbook.created = new Date();

  const sheet = workbook.addWorksheet(sheetName, {
    views: [{ state: 'frozen', ySplit: 1 }]
  });
  sheet.columns = columns.map(({ wrap: _wrap, ...column }) => column);
  const hasColumn = (key: string) => columns.some(c => c.key === key);
  const wrapped = columns.filter(c => c.wrap).map(c => c.key);

  // Style the header row
  const headerRow = sheet.getRow(1);
  headerRow.eachCell(cell => {
    cell.fill   = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF132E88' } };
    cell.font   = { color: { argb: 'FFFFFFFF' }, bold: true, name: 'Inter', size: 11 };
    cell.alignment = { vertical: 'middle', horizontal: 'center' };
  });
  headerRow.height = 28;

  rows.forEach(data => {
    const row = sheet.addRow(data);
    if (hasColumn('valor_mensal')) row.getCell('valor_mensal').numFmt = '"R$" #,##0.00';
    wrapped.forEach(key => { row.getCell(key).alignment = { vertical: 'top', wrapText: true }; });

    // Color-code the status cell
    if (hasColumn('status')) {
      const statusCell = row.getCell('status');
      statusCell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: STATUS_COLORS[String(data.status)] || 'FFFFFFFF' } };
      statusCell.font = { color: { argb: 'FFFFFFFF' }, bold: true };
      statusCell.alignment = { horizontal: 'center' };
    }

    // Alternate row background for readability
    if (row.number % 2 === 0) {
      row.eachCell({ includeEmpty: true }, cell => {
        if (!cell.fill || (cell.fill as ExcelJS.FillPattern).fgColor?.argb === 'FFFFFFFF') {
          cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFF8F9FA' } };
        }
      });
    }
  });

  // Trigger browser download
  const buffer = await workbook.xlsx.writeBuffer();
  const blob = new Blob([buffer], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `${filePrefix}_${new Date().toLocaleDateString('pt-BR').replace(/\//g, '-')}.xlsx`;
  a.click();
  URL.revokeObjectURL(url);
}

const bySerial = (a: string, b: string) => a.localeCompare(b, 'pt-BR', { numeric: true });

export async function exportToExcel(data: Notebook[]) {
  await downloadSheet('Inventário', `${EMPRESA}_Ativos`, [
    { header: 'Nº de Série',       key: 'serial',        width: 20 },
    { header: 'Modelo',             key: 'model',         width: 25 },
    { header: 'Usuário / Status',   key: 'user',          width: 25 },
    { header: 'Data de Entrega',    key: 'delivery_date', width: 18 },
    { header: 'Data de Devolução',  key: 'return_date',   width: 18 },
    { header: 'Situação',           key: 'status',        width: 14 },
    { header: 'Observações',        key: 'notes',         width: 40 },
    ...CONTRACT_COLUMNS,
  ], data.map(n => {
    const isBroken   = n.user.toLowerCase().includes('quebrad');
    const isDevolvida= n.user.toLowerCase().includes('devolvid');
    const isReverse  = n.user.toLowerCase().includes('reversa:');
    const isLost     = n.user.toLowerCase().includes('perdid');
    const isSinistro = isLost && n.user.toLowerCase().includes('sinistro');
    const isTraining = n.user.toLowerCase().includes('treinamento');
    const inStock    = n.user.toLowerCase().includes('estoque');
    const status     = isBroken ? 'Defeito' : isDevolvida ? 'Devolvida' : isSinistro ? 'Sinistro' : isLost ? 'Perdido' : isReverse ? 'Reversa' : isTraining ? 'Treinamento' : inStock ? 'Estoque' : 'Em Uso';
    return {
      serial:        n.serial,
      model:         n.model || '-',
      user:          n.user,
      delivery_date: n.delivery_date,
      return_date:   n.return_date,
      status,
      notes:         n.notes || '',
      ...contractValues(n)
    };
  }));
}

const CELULAR_STATUS_TEXT: Record<Celular['status'], string> = {
  ativo: 'Ativo', estoque: 'Estoque', devolvido: 'Devolvido', defeito: 'Defeito', perdido: 'Perdido'
};

export async function exportCelulares(data: Celular[]) {
  await downloadSheet('Celulares', `${EMPRESA}_Celulares`, [
    { header: 'IMEI / Nº de Série', key: 'imei',          width: 24 },
    { header: 'Modelo',             key: 'model',         width: 40 },
    { header: 'Usuário',            key: 'user',          width: 32 },
    { header: 'Situação',           key: 'status',        width: 14 },
    { header: 'Observações',        key: 'notes',         width: 40 },
    ...CONTRACT_COLUMNS,
  ], [...data].sort((a, b) => bySerial(a.imei, b.imei)).map(c => ({
    imei:   c.imei,
    model:  c.model || '-',
    user:   c.user || '-',
    status: CELULAR_STATUS_TEXT[c.status] || 'Ativo',
    notes:  c.notes || '',
    ...contractValues(c)
  })));
}

const MONITOR_STATUS_TEXT: Record<Monitor['status'], string> = {
  ativo: 'Ativo', estoque: 'Estoque', defeito: 'Defeito / Manutenção', perdido: 'Perdido'
};

export async function exportMonitores(data: Monitor[]) {
  await downloadSheet('Monitores', `${EMPRESA}_Monitores`, [
    { header: 'Nº de Série',        key: 'serial',        width: 24 },
    { header: 'Modelo',             key: 'model',         width: 50 },
    { header: 'Usuário',            key: 'user',          width: 32 },
    { header: 'Situação',           key: 'status',        width: 22 },
    { header: 'Observações',        key: 'notes',         width: 40 },
    ...CONTRACT_COLUMNS,
  ], [...data].sort((a, b) => bySerial(a.serial, b.serial)).map(m => ({
    serial: m.serial,
    model:  m.model || '-',
    user:   m.user || '-',
    status: MONITOR_STATUS_TEXT[m.status] || 'Ativo',
    notes:  m.notes || '',
    ...contractValues(m)
  })));
}

/** Relatório (tabela "protocolo"): uma linha por registro, na ordem e com os filtros da tela. */
export async function exportProtocolo(data: { quando: string, autor: string, tipo: string, equipamento: string, serie: string, resumo: string, detalhes: string }[]) {
  await downloadSheet('Relatório', `${EMPRESA}_Relatorio`, [
    { header: 'Quando',             key: 'quando',        width: 18 },
    { header: 'Equipamento',        key: 'equipamento',   width: 13 },
    { header: 'Nº de Série',        key: 'serie',         width: 20 },
    { header: 'O que aconteceu',    key: 'resumo',        width: 70, wrap: true },
    { header: 'Quem',               key: 'autor',         width: 30 },
    { header: 'Tipo',               key: 'tipo',          width: 12 },
    { header: 'Detalhes',           key: 'detalhes',      width: 70, wrap: true },
  ], data);
}

// ─── HELPERS ───────────────────────────────────────────────────────────────────

function formatDate(value: ExcelJS.CellValue | undefined): string {
  if (!value) return '-';
  if (value instanceof Date) return value.toLocaleDateString('pt-BR');
  if (typeof value === 'number') {
    // Excel serial date: days since 1900-01-01
    const date = new Date((value - 25569) * 86400 * 1000);
    return date.toLocaleDateString('pt-BR');
  }
  return String(value).trim() || '-';
}
