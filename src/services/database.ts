// Os notebooks ficam na tabela "notebooks" do Supabase, lida e gravada pelo
// servidor do portal (ver server/notebooks.ts).
import { apiFetch } from './api';
import type { Notebook } from '../excel';

export const db = {
  async getInventory(): Promise<Notebook[]> {
    return apiFetch<Notebook[]>('/api/notebooks', undefined, 'Não foi possível carregar os notebooks.');
  },

  async upsertItem(item: Notebook): Promise<void> {
    await apiFetch('/api/notebooks/upsert', [item], 'Não foi possível salvar os notebooks.');
  },

  async upsertItems(items: Notebook[]): Promise<void> {
    await apiFetch('/api/notebooks/upsert', items, 'Não foi possível salvar os notebooks.');
  },

  async deleteItems(ids: string[]): Promise<void> {
    await apiFetch('/api/notebooks/delete', ids, 'Não foi possível excluir os notebooks.');
  },

  async resetAll(): Promise<void> {
    await apiFetch('/api/notebooks/reset', {}, 'Não foi possível limpar os notebooks.');
  }
};
