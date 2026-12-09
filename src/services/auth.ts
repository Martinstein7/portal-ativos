import { apiFetch, session, MODO_GOOGLE } from './api';

export type UserRole = 'viewer' | 'editor' | 'admin';

export interface SessionUser {
  email: string;
  role: UserRole;
}

interface LoginResponse extends SessionUser {
  token: string;
}

export const auth = {
  async getSession(): Promise<SessionUser | null> {
    // Conta Google: não há token; se o e-mail não tiver acesso, o erro explica o motivo
    if (MODO_GOOGLE) return apiFetch<SessionUser>('/api/auth/me');
    if (!session.get()) return null;
    try {
      return await apiFetch<SessionUser>('/api/auth/me');
    } catch {
      session.clear();
      return null;
    }
  },

  async signIn(email: string, pass: string) {
    try {
      const data = await apiFetch<LoginResponse>('/api/auth/login', { email, password: pass });
      session.set(data.token);
      return { data, error: null };
    } catch (error: any) {
      return { data: null, error: error as Error };
    }
  },

  async signOut() {
    session.clear();
  },

  async createUser(email: string, pass: string, role: UserRole) {
    await apiFetch('/api/auth/users', { email, password: pass, role });
  },

  /** Grava a permissão e devolve o token do link de convite. */
  async inviteUser(email: string, role: UserRole): Promise<string> {
    const { token } = await apiFetch<{ token: string }>('/api/auth/invite', { email, role });
    return token;
  },

  async getInviteEmail(token: string): Promise<string> {
    const { email } = await apiFetch<{ email: string }>(`/api/auth/invite?token=${encodeURIComponent(token)}`);
    return email;
  },

  async acceptInvite(token: string, pass: string) {
    const data = await apiFetch<LoginResponse>('/api/auth/invite/accept', { token, password: pass });
    session.set(data.token);
  },

  /** Invalida a senha atual e devolve o token do link para a pessoa definir outra. */
  async resetPassword(email: string): Promise<string> {
    const { token } = await apiFetch<{ token: string }>('/api/auth/reset', { email });
    return token;
  },

  async updateUserRole(email: string, role: UserRole) {
    await apiFetch('/api/auth/role', { email, role });
  },

  async updatePassword(newPassword: string) {
    try {
      await apiFetch('/api/auth/password', { password: newPassword });
      return { error: null };
    } catch (error: any) {
      return { error: error as Error };
    }
  }
};
