// Protocolo e lembretes ficam nas tabelas "protocolo" e "lembretes" do Supabase
// (ver server/protocolo.ts e server/lembretes.ts). Os registros automáticos são
// criados pelo próprio banco; daqui só saem os registros manuais e os lembretes.
import { apiFetch } from './api';

export type Equipamento = 'notebook' | 'celular' | 'monitor';

export interface RegistroProtocolo {
  id: number;
  criado_em: string;
  autor: string;
  origem: 'automatico' | 'manual' | 'historico';
  acao: 'cadastro' | 'alteracao' | 'exclusao' | 'registro' | 'lembrete';
  equipamento: Equipamento | null;
  serie: string | null;
  descricao: string;
  alteracoes: { campo: string, antes: string | null, depois: string | null }[];
}

export interface Lembrete {
  id: string;
  titulo: string;
  data: string; // AAAA-MM-DD
  equipamento: Equipamento | null;
  serie: string | null;
  observacoes: string;
  criado_por: string;
  criado_em: string;
  concluido_em: string | null;
  concluido_por: string | null;
}

export type LembreteForm = Pick<Lembrete, 'titulo' | 'data' | 'equipamento' | 'serie' | 'observacoes'> & { id?: string };

export const protocoloApi = {
  listar: () => apiFetch<RegistroProtocolo[]>('/api/protocolo', undefined, 'Não foi possível carregar o protocolo.'),
  registrar: (registro: { equipamento: Equipamento | null, serie: string, descricao: string }) =>
    apiFetch('/api/protocolo', registro, 'Não foi possível salvar o registro.'),
};

export const lembretesApi = {
  listar: () => apiFetch<Lembrete[]>('/api/lembretes', undefined, 'Não foi possível carregar os lembretes.'),
  salvar: (lembrete: LembreteForm) => apiFetch('/api/lembretes/salvar', lembrete, 'Não foi possível salvar o lembrete.'),
  concluir: (id: string) => apiFetch('/api/lembretes/concluir', { id }, 'Não foi possível concluir o lembrete.'),
  reabrir: (id: string) => apiFetch('/api/lembretes/reabrir', { id }, 'Não foi possível reabrir o lembrete.'),
  excluir: (id: string) => apiFetch('/api/lembretes/excluir', { id }, 'Não foi possível excluir o lembrete.'),
};
