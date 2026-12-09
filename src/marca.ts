// ─── Nomes da empresa e da locadora ──────────────────────────────────────────────
// Vêm do .env (VITE_EMPRESA e VITE_LOCADORA), para o código não carregar nenhuma marca.
// Os dois também formam identificadores já gravados: a chave da sessão no navegador e
// o ID do contrato estimado no banco. Mudar os valores depois desloga todo mundo e
// desliga os contratos estimados existentes.
//
// No navegador os valores vêm de import.meta.env. O servidor (pasta server/) também
// importa src/contratos.ts, mas ali import.meta.env não existe: ele lê process.env e,
// sem os valores, usa os padrões. No servidor esses nomes não aparecem para ninguém.
type Env = Record<string, string | undefined>;
const env: Env =
  (import.meta as { env?: Env }).env ?? (globalThis as { process?: { env: Env } }).process?.env ?? {};

export const EMPRESA: string = env.VITE_EMPRESA || 'Empresa';
export const LOCADORA: string = env.VITE_LOCADORA || 'Locadora';

/** Versão do nome para identificadores: maiúsculas, sem espaços (ex.: "Minha Locadora" → "MINHALOCADORA"). */
export const sigla = (nome: string) => nome.toUpperCase().replace(/\s+/g, '');
