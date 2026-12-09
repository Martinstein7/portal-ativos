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

// ─── Apps Script ─────────────────────────────────────────────────────────────────
// Publicado como web app do Google Apps Script, o portal não tem servidor HTTP: as
// chamadas viram google.script.run.api(caminho, corpo), que responde às mesmas rotas
// (ver apps-script/servidor). O login é a conta Google de quem abre o portal.
interface ScriptRun {
  withSuccessHandler(fn: (resposta: string) => void): ScriptRun;
  withFailureHandler(fn: (erro: Error) => void): ScriptRun;
  api(caminho: string, corpo: string | null): void;
}
const scriptRun = (globalThis as { google?: { script?: { run?: ScriptRun } } }).google?.script?.run;

/** true quando o portal roda dentro do Apps Script, com login pela conta Google. */
export const MODO_GOOGLE = Boolean(scriptRun);

function chamarAppsScript<T>(run: ScriptRun, url: string, body: unknown, fallbackError: string): Promise<T> {
  return new Promise((resolve, reject) => {
    run
      .withSuccessHandler(texto => {
        const resposta = JSON.parse(texto) as { ok: boolean; data?: T; error?: string };
        if (resposta.ok) resolve(resposta.data as T);
        else reject(new Error(resposta.error || fallbackError));
      })
      .withFailureHandler(erro => reject(new Error(erro?.message || fallbackError)))
      .api(url, body === undefined ? null : JSON.stringify(body));
  });
}

export async function apiFetch<T = any>(url: string, body?: unknown, fallbackError = 'Erro ao falar com o servidor.'): Promise<T> {
  if (scriptRun) return chamarAppsScript<T>(scriptRun, url, body, fallbackError);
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
