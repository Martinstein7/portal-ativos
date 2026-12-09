// ─── Contratos de locação com a locadora ──────────────────────────────────────────
import { LOCADORA, sigla } from './marca';

// Só a lógica fica no código. Números das propostas, preços e números de série são
// confidenciais: ficam em "data/contratos.json" (fora do git) e são carregados pelo
// servidor na subida e pelo navegador depois do login (GET /api/contratos/catalogo).
// Valores são os da assinatura, antes dos reajustes anuais pelo IPCA.

export interface ContractFields {
  contrato: string;            // número da proposta; '' = fora do contrato
  valor_mensal: number | null; // R$/mês na assinatura
  inicio_contrato?: string;    // 'AAAA-MM-DD': assinatura ou instalação, o que vier depois; '' = não informado
  fim_contrato: string;        // 'AAAA-MM', 'fora' ou '' (não informado)
}

export const FORA_DO_CONTRATO = 'fora';
export const CONTRATO_ESTIMADO = `${sigla(LOCADORA)}-ESTIMADO`;

export interface ContractInfo {
  id: string;
  label: string;
  inicio?: string;        // 'AAAA-MM-DD', data de assinatura
  fim: string;            // 'AAAA-MM'
  valor?: number;         // preço único (quando o contrato tem um só modelo)
}

/** Formato de data/contratos.json */
export interface CatalogoContratos {
  contratos: ContractInfo[];
  // Proposta com lista de séries (anexo): preço por código de modelo e séries por código
  anexo?: { contrato: string; fim: string; precos: Record<string, number>; seriais: Record<string, string[]> };
}

// Locados pela locadora, mas sem proposta localizada: valor pelo modelo equivalente
// nos contratos do catálogo e fim = instalação + 36 meses
const ESTIMADO: ContractInfo = { id: CONTRATO_ESTIMADO, label: `${LOCADORA} · proposta não localizada (valor e fim estimados)`, fim: '' };

/** Lista viva: é preenchida por loadCatalogo() (mantém a mesma referência). */
export const CONTRATOS: ContractInfo[] = [ESTIMADO];

let anexo: CatalogoContratos['anexo'];
const INDEX_ANEXO = new Map<string, string>();

// O leitor de código de barras às vezes acrescenta um "S" no início (ex.: SPE0XXXXX = PE0XXXXX)
function normalizeSerial(serial: string): string {
  return serial.trim().toUpperCase().replace(/^S(?=[A-Z0-9]{8,}$)/, '');
}

export function loadCatalogo(catalogo: CatalogoContratos) {
  CONTRATOS.splice(0, CONTRATOS.length, ...catalogo.contratos.filter(c => c.id !== CONTRATO_ESTIMADO), ESTIMADO);
  anexo = catalogo.anexo;
  INDEX_ANEXO.clear();
  Object.entries(anexo?.seriais || {}).forEach(([code, serials]) =>
    serials.forEach(s => INDEX_ANEXO.set(normalizeSerial(s), code)));
}

export function findContract(id: string): ContractInfo | undefined {
  return CONTRATOS.find(c => c.id === id);
}

/** Dados de contrato de um equipamento pela série, ou null se ele não está no anexo. */
export function lookupBySerial(serial: string): ContractFields | null {
  const code = INDEX_ANEXO.get(normalizeSerial(serial || ''));
  if (!code || !anexo) return null;
  return { contrato: anexo.contrato, valor_mensal: anexo.precos[code] ?? null, inicio_contrato: findContract(anexo.contrato)?.inicio || '', fim_contrato: anexo.fim };
}

/** Preenche itens ainda sem informação: pelo catálogo, ou como "fora do contrato". */
export function withContractDefaults<T extends Partial<ContractFields>>(item: T, serial: string): T & ContractFields {
  if (item.fim_contrato) {
    return { ...item, contrato: item.contrato || '', valor_mensal: item.valor_mensal ?? null, inicio_contrato: item.inicio_contrato || '', fim_contrato: item.fim_contrato };
  }
  return { ...item, ...(lookupBySerial(serial) || { contrato: '', valor_mensal: null, fim_contrato: FORA_DO_CONTRATO }) };
}

// ─── Formatação ─────────────────────────────────────────────────────────────────
const MESES = ['jan', 'fev', 'mar', 'abr', 'mai', 'jun', 'jul', 'ago', 'set', 'out', 'nov', 'dez'];

/** 'AAAA-MM' → 'dez/2026'; 'fora' → 'Fora do contrato'. */
export function formatFim(fim: string): string {
  if (fim === FORA_DO_CONTRATO) return 'Fora do contrato';
  const m = /^(\d{4})-(\d{2})$/.exec(fim || '');
  return m ? `${MESES[Number(m[2]) - 1]}/${m[1]}` : '-';
}

/** Inverso de formatFim — aceita 'dez/2026', '12/2026', '2026-12' e 'Fora do contrato'. */
export function parseFim(text: string): string {
  const t = (text || '').trim().toLowerCase();
  if (!t || t === '-') return '';
  if (t.startsWith('fora')) return FORA_DO_CONTRATO;
  let m = /^(\d{4})-(\d{1,2})$/.exec(t);
  if (m) return `${m[1]}-${m[2].padStart(2, '0')}`;
  m = /^(\d{1,2})\/(\d{4})$/.exec(t);
  if (m) return `${m[2]}-${m[1].padStart(2, '0')}`;
  m = /^([a-zç]{3})[a-zç]*\/(\d{4})$/.exec(t);
  if (m && MESES.includes(m[1])) return `${m[2]}-${String(MESES.indexOf(m[1]) + 1).padStart(2, '0')}`;
  return '';
}

/** 'AAAA-MM-DD' → 'DD/MM/AAAA'; vazio → '-'. */
export function formatInicio(inicio: string | undefined): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(inicio || '');
  return m ? `${m[3]}/${m[2]}/${m[1]}` : '-';
}

export function formatValor(valor: number | null | undefined): string {
  return valor == null ? '-' : valor.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
}

/** Situação do vencimento em relação a hoje. */
export function fimStatus(fim: string, today = new Date()): 'fora' | 'indeterminado' | 'em-breve' | 'vigente' | 'nao-informado' {
  if (fim === FORA_DO_CONTRATO) return 'fora';
  const m = /^(\d{4})-(\d{2})$/.exec(fim || '');
  if (!m) return 'nao-informado';
  const monthsLeft = (Number(m[1]) - today.getFullYear()) * 12 + (Number(m[2]) - 1 - today.getMonth());
  if (monthsLeft < 0) return 'indeterminado'; // venceu sem manifestação: segue por prazo indeterminado
  if (monthsLeft <= 3) return 'em-breve';
  return 'vigente';
}
