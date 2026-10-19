import { apiFetch } from './api';
import type { ContractFields } from '../contratos';

// A planilha "Celulares.xlsx" mora na raiz do projeto e é lida/gravada
// pelo próprio servidor de desenvolvimento do Vite (ver vite.config.ts).
// O front-end só conversa com ela por essa API — sem seletor de arquivo.
export interface Celular extends Partial<ContractFields> {
  id: string;
  imei: string;
  model: string;
  user: string;
  status: 'ativo' | 'devolvido' | 'defeito' | 'perdido';
  notes: string;
  history: { date: string, user: string, notes: string, actor: string }[];
}

export async function fetchCelulares(): Promise<Celular[]> {
  return apiFetch<Celular[]>('/api/celulares', undefined, 'Não foi possível ler a planilha de celulares.');
}

export async function saveCelulares(list: Celular[]): Promise<void> {
  await apiFetch('/api/celulares', list, 'Não foi possível salvar na planilha de celulares.');
}
