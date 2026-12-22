// ─── Acesso pela conta Google ────────────────────────────────────────────────────
// O web app é publicado para "qualquer pessoa do domínio" e roda como o dono do
// script; o Apps Script informa o e-mail de quem abriu. O nível de cada pessoa
// continua na tabela "usuarios_portal" (as colunas de senha ficam sem uso).
import { HttpError, filtroIgual, inserir, selecionar, atualizar } from './supabase';

export type Papel = 'viewer' | 'editor' | 'admin';
export interface Usuario { email: string; role: Papel }

const NIVEL: Record<Papel, number> = { viewer: 0, editor: 1, admin: 2 };

function normalizarEmail(email: unknown): string {
  return String(email ?? '').trim().toLowerCase();
}

function lerPapel(papel: unknown): Papel {
  if (papel === 'viewer' || papel === 'editor' || papel === 'admin') return papel;
  throw new HttpError(400, 'Permissão inválida.');
}

function buscar(email: string): Usuario | null {
  const [linha] = selecionar<{ email: string; papel: Papel }>('usuarios_portal', filtroIgual('email', email), 'email,papel');
  return linha ? { email: linha.email, role: linha.papel } : null;
}

/** Quem abriu o portal, com o nível mínimo exigido pela ação. */
export function exigirUsuario(minimo: Papel = 'viewer'): Usuario {
  const email = normalizarEmail(Session.getActiveUser().getEmail());
  if (!email) throw new HttpError(401, 'Não foi possível identificar sua conta Google. Abra o portal com a conta da empresa.');
  const usuario = buscar(email);
  if (!usuario) throw new HttpError(403, `O e-mail ${email} ainda não tem acesso ao portal. Peça a um admin para liberar.`);
  if (NIVEL[usuario.role] < NIVEL[minimo]) throw new HttpError(403, 'Você não tem permissão para esta ação.');
  return usuario;
}

export const rotasDeAcesso: Record<string, (corpo: any) => unknown> = {
  'GET /api/auth/me': () => exigirUsuario(),

  // "Dar acesso": só e-mail e nível; a pessoa entra com a própria conta Google
  'POST /api/auth/users': corpo => {
    const admin = exigirUsuario('admin');
    const email = normalizarEmail(corpo.email);
    if (!email.includes('@')) throw new HttpError(400, 'E-mail inválido.');
    if (buscar(email)) throw new HttpError(409, 'Este e-mail já possui acesso. Use "Gerenciar Permissões" para mudar o nível.');
    inserir('usuarios_portal', { email, papel: lerPapel(corpo.role) }, admin.email, 'Dar acesso');
    return { ok: true };
  },

  'POST /api/auth/role': corpo => {
    const admin = exigirUsuario('admin');
    const email = normalizarEmail(corpo.email);
    if (email === admin.email) throw new HttpError(400, 'Peça a outro admin para mudar o seu próprio nível.');
    const alterados = atualizar('usuarios_portal', filtroIgual('email', email), { papel: lerPapel(corpo.role) }, admin.email, 'Salvar permissão', 'email');
    if (!alterados.length) throw new HttpError(404, 'Usuário não encontrado.');
    return { ok: true };
  },
};
