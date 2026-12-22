// Notas fiscais, contratos e faturamentos (ver server/documentos.ts e src/documentos-regras.ts).
import { apiFetch } from './api';
import type { Documento, SecaoDocumento } from '../documentos-regras';

export const documentosApi = {
  listar: () => apiFetch<Documento[]>('/api/documentos', undefined, 'Não foi possível carregar os documentos.'),
  enviar: (doc: { secao: SecaoDocumento, nome: string, observacoes: string, conteudo: string }) =>
    apiFetch<Documento>('/api/documentos/enviar', doc, 'Não foi possível enviar o arquivo.'),
  abrir: (id: string) => apiFetch<{ url: string }>('/api/documentos/abrir', { id }, 'Não foi possível abrir o arquivo.'),
  conteudo: (id: string) => apiFetch<{ conteudo: string }>('/api/documentos/conteudo', { id }, 'Não foi possível carregar a planilha.'),
  excluir: (id: string) => apiFetch('/api/documentos/excluir', { id }, 'Não foi possível excluir o documento.'),
};
