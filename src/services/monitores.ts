import { apiFetch } from './api';
import type { ContractFields } from '../contratos';

// A planilha "Monitores.xlsx" mora na raiz do projeto e é lida/gravada
// pelo próprio servidor de desenvolvimento do Vite (ver vite.config.ts).
// O front-end só conversa com ela por essa API — sem seletor de arquivo.
export interface Monitor extends Partial<ContractFields> {
  id: string;
  serial: string;
  model: string;
  status: 'ativo' | 'estoque' | 'defeito' | 'perdido';
  notes: string;
  history: { date: string, user: string, notes: string, actor: string }[];
}

export async function fetchMonitores(): Promise<Monitor[]> {
  return apiFetch<Monitor[]>('/api/monitores', undefined, 'Não foi possível ler a planilha de monitores.');
}

export async function saveMonitores(list: Monitor[]): Promise<void> {
  await apiFetch('/api/monitores', list, 'Não foi possível salvar na planilha de monitores.');
}
