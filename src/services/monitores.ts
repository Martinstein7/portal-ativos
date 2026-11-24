import { apiFetch } from './api';
import type { ContractFields } from '../contratos';

// Os monitores ficam na tabela "monitores" do Supabase, lida e gravada pelo servidor
// do portal (ver server/monitores.ts). O front-end só conversa com essa API.
export interface Monitor extends Partial<ContractFields> {
  id: string;
  serial: string;
  model: string;
  user: string;  // vazio = ninguém (no banco, '-')
  status: 'ativo' | 'estoque' | 'defeito' | 'perdido';
  notes: string;
  history: { date: string, user: string, notes: string, actor: string }[];
}

export async function fetchMonitores(): Promise<Monitor[]> {
  return apiFetch<Monitor[]>('/api/monitores', undefined, 'Não foi possível carregar os monitores.');
}

export async function saveMonitores(list: Monitor[]): Promise<void> {
  await apiFetch('/api/monitores', list, 'Não foi possível salvar os monitores.');
}
