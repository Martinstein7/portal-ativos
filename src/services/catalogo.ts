// Catálogo dos contratos (propostas, preços e séries) — vem do servidor só após o login.
import { apiFetch } from './api';
import { loadCatalogo, type CatalogoContratos } from '../contratos';

export async function fetchCatalogo(): Promise<void> {
  loadCatalogo(await apiFetch<CatalogoContratos>('/api/contratos/catalogo', undefined, 'Não foi possível carregar o catálogo de contratos.'));
}
