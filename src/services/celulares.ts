import { apiFetch } from './api';
import type { ContractFields } from '../contratos';

// Os celulares ficam na tabela "celulares" do Supabase, lida e gravada pelo servidor
// do portal (ver server/celulares.ts). O front-end só conversa com essa API.
export interface Celular extends Partial<ContractFields> {
  id: string;
  imei: string;
  model: string;
  user: string;
  status: 'ativo' | 'estoque' | 'devolvido' | 'defeito' | 'perdido';
  notes: string;
  history: { date: string, user: string, notes: string, actor: string }[];
}

export async function fetchCelulares(): Promise<Celular[]> {
  return apiFetch<Celular[]>('/api/celulares', undefined, 'Não foi possível carregar os celulares.');
}

export async function saveCelulares(list: Celular[]): Promise<void> {
  await apiFetch('/api/celulares', list, 'Não foi possível salvar os celulares.');
}
