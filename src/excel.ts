import ExcelJS from 'exceljs';
import { formatFim, type ContractFields } from './contratos';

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

export async function exportToExcel(data: Notebook[]) {
  const workbook = new ExcelJS.Workbook();
  workbook.creator = 'Gestão de Ativos';
  workbook.created = new Date();

  const sheet = workbook.addWorksheet('Inventário', {
    views: [{ state: 'frozen', ySplit: 1 }]
  });

  // Define columns with widths
  sheet.columns = [
    { header: 'Nº de Série',       key: 'serial',        width: 20 },
    { header: 'Modelo',             key: 'model',         width: 25 },
    { header: 'Usuário / Status',   key: 'user',          width: 25 },
    { header: 'Data de Entrega',    key: 'delivery_date', width: 18 },
    { header: 'Data de Devolução',  key: 'return_date',   width: 18 },
    { header: 'Situação',           key: 'status',        width: 14 },
    { header: 'Observações',        key: 'notes',         width: 40 },
    { header: 'Contrato',           key: 'contrato',      width: 22 },
    { header: 'Valor mensal (R$)',  key: 'valor_mensal',  width: 16 },
    { header: 'Fim do contrato',    key: 'fim_contrato',  width: 18 },
  ];

  // Style the header row
  const headerRow = sheet.getRow(1);
  headerRow.eachCell(cell => {
    cell.fill   = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF132E88' } };
    cell.font   = { color: { argb: 'FFFFFFFF' }, bold: true, name: 'Inter', size: 11 };
    cell.alignment = { vertical: 'middle', horizontal: 'center' };
  });
  headerRow.height = 28;

  // Populate rows
  data.forEach(n => {
    const isBroken   = n.user.toLowerCase().includes('quebrad');
    const isDevolvida= n.user.toLowerCase().includes('devolvid');
    const isReverse  = n.user.toLowerCase().includes('reversa:');
    const isLost     = n.user.toLowerCase().includes('perdid');
    const isTraining = n.user.toLowerCase().includes('treinamento');
    const inStock    = n.user.toLowerCase().includes('estoque');
    const status     = isBroken ? 'Defeito' : isDevolvida ? 'Devolvida' : isLost ? 'Perdido' : isReverse ? 'Reversa' : isTraining ? 'Treinamento' : inStock ? 'Estoque' : 'Em Uso';

    const row = sheet.addRow({
      serial:        n.serial,
      model:         n.model || '-',
      user:          n.user,
      delivery_date: n.delivery_date,
      return_date:   n.return_date,
      status,
      notes:         n.notes || '',
      contrato:      n.contrato || '',
      valor_mensal:  n.valor_mensal ?? null,
      fim_contrato:  n.fim_contrato ? formatFim(n.fim_contrato) : ''
    });
    row.getCell('valor_mensal').numFmt = '"R$" #,##0.00';

    // Color-code the status cell
    const statusCell = row.getCell('status');
    const colors: Record<string, string> = {
      'Defeito': 'FF6366F1', 'Perdido': 'FFF87171', 'Reversa': 'FFA855F7', 'Treinamento': 'FF3B82F6',
      'Devolvida': 'FF0D9488', 'Estoque': 'FF10B981', 'Em Uso': 'FFFFB73F'
    };
    statusCell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: colors[status] || 'FFFFFFFF' } };
    statusCell.font = { color: { argb: 'FFFFFFFF' }, bold: true };
    statusCell.alignment = { horizontal: 'center' };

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
  a.download = `EMPRESA_Ativos_${new Date().toLocaleDateString('pt-BR').replace(/\//g, '-')}.xlsx`;
  a.click();
  URL.revokeObjectURL(url);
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
