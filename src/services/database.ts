// Notebooks ficam em "Notebooks.xlsx", lida/gravada pelo servidor do Vite
// (ver server/notebooks.ts).
import { apiFetch } from './api';
import type { Notebook } from '../excel';

export const db = {
  async getInventory(): Promise<Notebook[]> {
    return apiFetch<Notebook[]>('/api/notebooks', undefined, 'Não foi possível ler a planilha de notebooks.');
  },

  async upsertItem(item: Notebook): Promise<void> {
    await apiFetch('/api/notebooks/upsert', [item], 'Não foi possível salvar na planilha de notebooks.');
  },

  async upsertItems(items: Notebook[]): Promise<void> {
    await apiFetch('/api/notebooks/upsert', items, 'Não foi possível salvar na planilha de notebooks.');
  },

  async deleteItems(ids: string[]): Promise<void> {
    await apiFetch('/api/notebooks/delete', ids, 'Não foi possível excluir da planilha de notebooks.');
  },

  async resetAll(): Promise<void> {
    await apiFetch('/api/notebooks/reset', {}, 'Não foi possível limpar a planilha de notebooks.');
  }
};
