// ─── Ajudantes comuns às planilhas (notebooks, celulares, monitores) ────────────
import { promises as fs } from 'node:fs';
import ExcelJS from 'exceljs';
import { formatFim, parseFim, type ContractFields } from '../src/contratos';

export function cellText(value: ExcelJS.CellValue | undefined): string {
  if (value == null) return '';
  if (value instanceof Date) return value.toLocaleDateString('pt-BR');
  if (typeof value === 'object') {
    if ('richText' in value) return value.richText.map(t => t.text).join('').trim();
    if ('result' in value) return cellText(value.result as ExcelJS.CellValue);
    if ('text' in value) return String(value.text).trim();
  }
  return String(value).trim();
}

function normalizeHeader(text: string): string {
  return text.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').trim();
}

/**
 * Lê as células pelo nome do cabeçalho, não pela posição — assim colunas novas
 * (como as de contrato) não desalinham planilhas gravadas antes delas existirem.
 */
export function columnReader(sheet: ExcelJS.Worksheet) {
  const index = new Map<string, number>();
  sheet.getRow(1).eachCell((cell, col) => index.set(normalizeHeader(cellText(cell.value)), col));
  return {
    has: (header: string) => index.has(normalizeHeader(header)),
    text: (row: ExcelJS.Row, header: string) => {
      const col = index.get(normalizeHeader(header));
      return col ? cellText(row.getCell(col).value) : '';
    },
    raw: (row: ExcelJS.Row, header: string) => {
      const col = index.get(normalizeHeader(header));
      return col ? row.getCell(col).value : undefined;
    },
  };
}

// ─── Colunas de contrato ────────────────────────────────────────────────────────
export const CONTRACT_COLUMNS = [
  { header: 'Contrato',          key: 'contrato',     width: 22 },
  { header: 'Valor mensal (R$)', key: 'valor_mensal', width: 16 },
  { header: 'Fim do contrato',   key: 'fim_contrato', width: 18 },
];

export function contractCellValues(item: Partial<ContractFields>) {
  return {
    contrato:     item.contrato || '',
    valor_mensal: item.valor_mensal ?? null,
    fim_contrato: item.fim_contrato ? formatFim(item.fim_contrato) : '',
  };
}

export function styleContractCells(row: ExcelJS.Row) {
  row.getCell('valor_mensal').numFmt = '"R$" #,##0.00';
}

export function readContractCells(row: ExcelJS.Row, cols: ReturnType<typeof columnReader>): Partial<ContractFields> {
  const valor = cols.raw(row, 'Valor mensal (R$)');
  const num = typeof valor === 'number' ? valor : parseFloat(cellText(valor).replace(/[^\d,.-]/g, '').replace(/\.(?=\d{3})/g, '').replace(',', '.'));
  return {
    contrato:     cols.text(row, 'Contrato'),
    valor_mensal: Number.isFinite(num) ? num : null,
    fim_contrato: parseFim(cols.text(row, 'Fim do contrato')),
  };
}

/**
 * Na primeira subida depois desta mudança, grava a planilha uma vez para que ela
 * ganhe as colunas de contrato já preenchidas (pelo catálogo ou "Fora do contrato").
 */
export async function migrateContractColumns<T>(file: string, read: () => Promise<T[]>, write: (list: T[]) => Promise<void>) {
  try {
    await fs.access(file);
  } catch {
    return; // planilha ainda não existe — será criada já no formato novo
  }
  const workbook = new ExcelJS.Workbook();
  await workbook.xlsx.readFile(file);
  const sheet = workbook.worksheets[0];
  if (!sheet || columnReader(sheet).has('Fim do contrato')) return;
  await write(await read());
  console.log(`  Planilha atualizada com colunas de contrato: ${file}`);
}
