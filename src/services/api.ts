// Cliente das APIs locais (servidor do Vite). Envia o token de sessão em toda chamada.
import { EMPRESA } from '../marca';

const TOKEN_KEY = `${EMPRESA.toLowerCase()}-session`;

export const session = {
  get(): string | null {
    try { return localStorage.getItem(TOKEN_KEY); } catch { return null; }
  },
  set(token: string) {
    try { localStorage.setItem(TOKEN_KEY, token); } catch { /* sem storage: sessão só nesta aba */ }
  },
  clear() {
    try { localStorage.removeItem(TOKEN_KEY); } catch { /* ignore */ }
  }
};

export async function apiFetch<T = any>(url: string, body?: unknown, fallbackError = 'Erro ao falar com o servidor.'): Promise<T> {
  const token = session.get();
  const res = await fetch(url, {
    method: body === undefined ? 'GET' : 'POST',
    headers: {
      ...(body === undefined ? {} : { 'Content-Type': 'application/json' }),
      ...(token ? { Authorization: `Bearer ${token}` } : {})
    },
    body: body === undefined ? undefined : JSON.stringify(body)
  });
  let data: any = null;
  try { data = await res.json(); } catch { /* resposta sem corpo */ }
  if (!res.ok) throw new Error(data?.error || fallbackError);
  return data as T;
}
