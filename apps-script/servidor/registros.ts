// ─── Relatório (protocolo) e lembretes ───────────────────────────────────────────
// Mesmas regras de server/protocolo.ts e server/lembretes.ts. Os registros
// automáticos continuam vindo dos gatilhos do banco; de propósito, não há rota para
// editar nem apagar registros do protocolo.
import { exigirUsuario } from './acesso';
import { HttpError, atualizar, excluir, filtroIgual, inserir, selectAll } from './supabase';

const EQUIPAMENTOS = ['notebook', 'celular', 'monitor'];

interface RegistroDb { id: number; criado_em: string }
interface LembreteDb { id: string; data: string; criado_em: string }

/** Campos editáveis de um lembrete, validados. */
function camposDoLembrete(corpo: any) {
  const titulo = String(corpo.titulo ?? '').trim();
  if (!titulo) throw new HttpError(400, 'Dê um título ao lembrete.');
  if (titulo.length > 200) throw new HttpError(400, 'Título muito longo (máximo de 200 caracteres).');
  const data = String(corpo.data ?? '').trim();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(data)) throw new HttpError(400, 'Informe a data do lembrete.');
  const observacoes = String(corpo.observacoes ?? '').trim();
  if (observacoes.length > 2000) throw new HttpError(400, 'Observações muito longas (máximo de 2000 caracteres).');
  return {
    titulo,
    data,
    equipamento: EQUIPAMENTOS.includes(corpo.equipamento) ? corpo.equipamento : null,
    serie: String(corpo.serie ?? '').trim() || null,
    observacoes,
  };
}

function idDoCorpo(corpo: any): string {
  const id = String(corpo?.id ?? '');
  if (!id) throw new HttpError(400, 'Lembrete não informado.');
  return id;
}

/** Atualiza um lembrete e confirma que ele existia. */
function atualizarLembrete(id: string, campos: object, autor: string, oQue: string) {
  if (!atualizar('lembretes', filtroIgual('id', id), campos, autor, oQue).length) {
    throw new HttpError(404, 'Lembrete não encontrado.');
  }
}

export const rotasDeRegistros: Record<string, (corpo: any) => unknown> = {
  'GET /api/protocolo': () => {
    exigirUsuario();
    // Mais recentes primeiro (o histórico importado tem datas antigas e IDs novos)
    return selectAll<RegistroDb>('protocolo').sort((a, b) => b.criado_em.localeCompare(a.criado_em) || b.id - a.id);
  },
  'POST /api/protocolo': corpo => {
    const usuario = exigirUsuario('editor');
    const descricao = String(corpo?.descricao ?? '').trim();
    if (!descricao) throw new HttpError(400, 'Descreva o que aconteceu.');
    if (descricao.length > 2000) throw new HttpError(400, 'Descrição muito longa (máximo de 2000 caracteres).');
    inserir('protocolo', {
      autor: usuario.email,
      origem: 'manual',
      acao: 'registro',
      equipamento: EQUIPAMENTOS.includes(corpo.equipamento) ? corpo.equipamento : null,
      serie: String(corpo.serie ?? '').trim() || null,
      descricao,
    }, usuario.email, 'Salvar registro');
    return { ok: true };
  },

  'GET /api/lembretes': () => {
    exigirUsuario();
    return selectAll<LembreteDb>('lembretes').sort((a, b) => a.data.localeCompare(b.data) || a.criado_em.localeCompare(b.criado_em));
  },
  'POST /api/lembretes/salvar': corpo => {
    const usuario = exigirUsuario('editor');
    const campos = camposDoLembrete(corpo);
    if (corpo.id) atualizarLembrete(String(corpo.id), campos, usuario.email, 'Salvar lembrete');
    else inserir('lembretes', { ...campos, criado_por: usuario.email }, usuario.email, 'Salvar lembrete');
    return { ok: true };
  },
  'POST /api/lembretes/concluir': corpo => {
    const usuario = exigirUsuario('editor');
    atualizarLembrete(idDoCorpo(corpo), { concluido_em: new Date().toISOString(), concluido_por: usuario.email }, usuario.email, 'Concluir lembrete');
    return { ok: true };
  },
  'POST /api/lembretes/reabrir': corpo => {
    const usuario = exigirUsuario('editor');
    atualizarLembrete(idDoCorpo(corpo), { concluido_em: null, concluido_por: null }, usuario.email, 'Reabrir lembrete');
    return { ok: true };
  },
  'POST /api/lembretes/excluir': corpo => {
    const usuario = exigirUsuario('editor');
    excluir('lembretes', filtroIgual('id', idDoCorpo(corpo)), usuario.email, 'Excluir lembrete');
    return { ok: true };
  },
};
