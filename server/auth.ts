// ─── Login local (substitui o Supabase Auth) ────────────────────────────────────
// Usuários ficam na tabela "usuarios_portal" do Supabase, com senha em hash (scrypt).
// A sessão é um token assinado (HMAC) guardado no navegador, com a chave guardada em
// configuracoes → 'segredo_sessao': sobrevive a reinícios sem tabela de sessões.
import crypto from 'node:crypto';
import type { IncomingMessage, ServerResponse } from 'node:http';
import type { Plugin } from 'vite';
import { db, run } from './supabase';

export type UserRole = 'viewer' | 'editor' | 'admin';

interface UserRecord {
  email: string;
  role: UserRole;
  salt?: string;
  hash?: string;
  invite?: string;      // token do link de convite enquanto a senha não foi definida
  created_at: string;
}

// Linha do banco: colunas em português
interface UserDb {
  email: string;
  papel: UserRole;
  salt: string | null;
  hash: string | null;
  convite: string | null;
  criado_em: string;
}

// Admin inicial (convite gerado na primeira execução) — vem de ADMIN_EMAIL no .env
let bootstrapAdmin = '';
const SESSION_DAYS = 30;
const ROLE_LEVEL: Record<UserRole, number> = { viewer: 0, editor: 1, admin: 2 };

// ─── Usuários no banco ──────────────────────────────────────────────────────────
function fromDb(u: UserDb): UserRecord {
  return { email: u.email, role: u.papel, salt: u.salt ?? undefined, hash: u.hash ?? undefined, invite: u.convite ?? undefined, created_at: u.criado_em };
}

async function findUser(email: string): Promise<UserRecord | null> {
  const row = await run<UserDb | null>(db().from('usuarios_portal').select('*').eq('email', email).maybeSingle(), 'Ler usuário');
  return row && fromDb(row);
}

async function findUserByInvite(token: string): Promise<UserRecord | null> {
  if (!token) return null;
  const row = await run<UserDb | null>(db().from('usuarios_portal').select('*').eq('convite', token).maybeSingle(), 'Ler convite');
  return row && fromDb(row);
}

async function saveUser(user: UserRecord): Promise<void> {
  const row: UserDb = { email: user.email, papel: user.role, salt: user.salt ?? null, hash: user.hash ?? null, convite: user.invite ?? null, criado_em: user.created_at };
  await run(db().from('usuarios_portal').upsert(row), 'Salvar usuário');
}

// A chave das sessões é criada na primeira execução e não muda depois disso
let secret: Promise<string> | null = null;
function sessionSecret(): Promise<string> {
  secret ??= (async () => {
    const rows = await run(db().from('configuracoes').select('valor').eq('chave', 'segredo_sessao'), 'Ler chave das sessões');
    if (rows.length) return rows[0].valor as string;
    const created = crypto.randomBytes(32).toString('hex');
    await run(db().from('configuracoes').insert({ chave: 'segredo_sessao', valor: created }), 'Criar chave das sessões');
    return created;
  })();
  secret.catch(() => { secret = null; }); // falhou (ex.: sem internet): tenta de novo na próxima requisição
  return secret;
}

/** Primeira execução (nenhum usuário no banco): cria o admin inicial pendente de convite. */
async function ensureBootstrapAdmin(): Promise<UserRecord | null> {
  const { count, error } = await db().from('usuarios_portal').select('email', { count: 'exact', head: true });
  if (error) throw new Error(`Contar usuários: ${error.message}`);
  if (count === 0) {
    if (!bootstrapAdmin) {
      console.warn('  Nenhum usuário no banco: defina ADMIN_EMAIL no .env e reinicie o portal.');
      return null;
    }
    await saveUser({ email: bootstrapAdmin, role: 'admin', invite: newInviteToken(), created_at: new Date().toISOString() });
  }
  const admin = bootstrapAdmin ? await findUser(bootstrapAdmin) : null;
  return admin?.invite ? admin : null;
}

function normalizeEmail(email: unknown): string {
  return String(email ?? '').trim().toLowerCase();
}

function newInviteToken(): string {
  return crypto.randomBytes(24).toString('base64url');
}

function hashPassword(password: string, salt: string): string {
  return crypto.scryptSync(password, salt, 64).toString('hex');
}

function setPassword(user: UserRecord, password: string) {
  if (password.length < 6) throw new HttpError(400, 'A senha deve ter pelo menos 6 caracteres.');
  user.salt = crypto.randomBytes(16).toString('hex');
  user.hash = hashPassword(password, user.salt);
  delete user.invite;
}

function checkPassword(user: UserRecord, password: string): boolean {
  if (!user.salt || !user.hash) return false;
  const expected = Buffer.from(user.hash, 'hex');
  const actual = Buffer.from(hashPassword(password, user.salt), 'hex');
  return expected.length === actual.length && crypto.timingSafeEqual(expected, actual);
}

// ─── Sessão ─────────────────────────────────────────────────────────────────────
function signSession(secret: string, email: string): string {
  const payload = Buffer.from(JSON.stringify({ e: email, exp: Date.now() + SESSION_DAYS * 86400_000 })).toString('base64url');
  const sig = crypto.createHmac('sha256', secret).update(payload).digest('base64url');
  return `${payload}.${sig}`;
}

function verifySession(secret: string, token: string): string | null {
  const [payload, sig] = token.split('.');
  if (!payload || !sig) return null;
  const expected = crypto.createHmac('sha256', secret).update(payload).digest('base64url');
  if (sig.length !== expected.length || !crypto.timingSafeEqual(Buffer.from(sig), Buffer.from(expected))) return null;
  try {
    const { e, exp } = JSON.parse(Buffer.from(payload, 'base64url').toString());
    return exp > Date.now() ? e : null;
  } catch {
    return null;
  }
}

export class HttpError extends Error {
  constructor(public status: number, message: string) { super(message); }
}

/** Valida o token do cabeçalho Authorization e o nível mínimo de permissão. */
export async function requireUser(req: IncomingMessage, minRole: UserRole = 'viewer'): Promise<UserRecord> {
  const token = (req.headers.authorization || '').replace(/^Bearer\s+/i, '');
  const email = token ? verifySession(await sessionSecret(), token) : null;
  const user = email ? await findUser(email) : null;
  if (!user?.hash) throw new HttpError(401, 'Sessão expirada. Faça login novamente.');
  if (ROLE_LEVEL[user.role] < ROLE_LEVEL[minRole]) throw new HttpError(403, 'Você não tem permissão para esta ação.');
  return user;
}

// ─── Helpers HTTP (usados também pelas outras APIs) ─────────────────────────────
export function readJson(req: IncomingMessage): Promise<any> {
  return new Promise((resolve, reject) => {
    let body = '';
    req.on('data', chunk => { body += chunk; });
    req.on('end', () => {
      try { resolve(JSON.parse(body || '{}')); } catch { reject(new HttpError(400, 'JSON inválido.')); }
    });
    req.on('error', reject);
  });
}

export function sendJson(res: ServerResponse, status: number, data: unknown) {
  res.statusCode = status;
  res.setHeader('Content-Type', 'application/json');
  res.end(JSON.stringify(data));
}

export function sendError(res: ServerResponse, err: any) {
  sendJson(res, err instanceof HttpError ? err.status : 500, { error: err.message });
}

// ─── Rotas ──────────────────────────────────────────────────────────────────────
async function handle(req: IncomingMessage, res: ServerResponse) {
  const url = new URL(req.url || '/', 'http://localhost');
  const route = `${req.method} ${url.pathname}`;

  switch (route) {
    case 'POST /login': {
      const body = await readJson(req);
      const user = await findUser(normalizeEmail(body.email));
      if (!user || !checkPassword(user, String(body.password ?? ''))) throw new HttpError(401, 'Credenciais inválidas.');
      return sendJson(res, 200, { token: signSession(await sessionSecret(), user.email), email: user.email, role: user.role });
    }

    case 'GET /me': {
      const user = await requireUser(req);
      return sendJson(res, 200, { email: user.email, role: user.role });
    }

    case 'POST /password': {
      const user = await requireUser(req);
      const body = await readJson(req);
      setPassword(user, String(body.password ?? ''));
      await saveUser(user);
      return sendJson(res, 200, { ok: true });
    }

    case 'POST /users': {
      await requireUser(req, 'admin');
      const body = await readJson(req);
      const email = normalizeEmail(body.email);
      if (!email.includes('@')) throw new HttpError(400, 'E-mail inválido.');
      const existing = await findUser(email);
      if (existing?.hash) throw new HttpError(409, 'Este e-mail já possui acesso.');
      const user = existing || { email, role: 'viewer' as UserRole, created_at: new Date().toISOString() };
      user.role = parseRole(body.role);
      setPassword(user, String(body.password ?? ''));
      await saveUser(user);
      return sendJson(res, 200, { ok: true });
    }

    case 'POST /invite': {
      await requireUser(req, 'admin');
      const body = await readJson(req);
      const email = normalizeEmail(body.email);
      if (!email.includes('@')) throw new HttpError(400, 'E-mail inválido.');
      const existing = await findUser(email);
      if (existing?.hash) throw new HttpError(409, 'Este e-mail já possui acesso. Use "Gerenciar Permissões" para mudar o nível.');
      const user = existing || { email, role: 'viewer' as UserRole, created_at: new Date().toISOString() };
      user.role = parseRole(body.role);
      user.invite = newInviteToken();
      await saveUser(user);
      return sendJson(res, 200, { token: user.invite });
    }

    case 'GET /invite': {
      const user = await findUserByInvite(url.searchParams.get('token') || '');
      if (!user) throw new HttpError(404, 'Convite inválido ou já utilizado.');
      return sendJson(res, 200, { email: user.email });
    }

    case 'POST /invite/accept': {
      const body = await readJson(req);
      const user = await findUserByInvite(String(body.token ?? ''));
      if (!user) throw new HttpError(404, 'Convite inválido ou já utilizado.');
      setPassword(user, String(body.password ?? ''));
      await saveUser(user);
      return sendJson(res, 200, { token: signSession(await sessionSecret(), user.email), email: user.email, role: user.role });
    }

    case 'POST /reset': {
      const admin = await requireUser(req, 'admin');
      const body = await readJson(req);
      const user = await findUser(normalizeEmail(body.email));
      if (!user) throw new HttpError(404, 'Usuário não encontrado.');
      if (user.email === admin.email) throw new HttpError(400, 'Para trocar a sua própria senha, use "Alterar Senha" no menu.');
      // A senha antiga para de funcionar na hora; a pessoa define outra pelo link (mesmo fluxo do convite)
      delete user.salt;
      delete user.hash;
      user.invite = newInviteToken();
      await saveUser(user);
      return sendJson(res, 200, { token: user.invite });
    }

    case 'POST /role': {
      await requireUser(req, 'admin');
      const body = await readJson(req);
      const user = await findUser(normalizeEmail(body.email));
      if (!user) throw new HttpError(404, 'Usuário não encontrado.');
      user.role = parseRole(body.role);
      await saveUser(user);
      return sendJson(res, 200, { ok: true });
    }
  }
  throw new HttpError(404, 'Rota não encontrada.');
}

function parseRole(role: unknown): UserRole {
  if (role === 'viewer' || role === 'editor' || role === 'admin') return role;
  throw new HttpError(400, 'Permissão inválida.');
}

export function authApiPlugin(options: { bootstrapAdmin?: string } = {}): Plugin {
  bootstrapAdmin = normalizeEmail(options.bootstrapAdmin);
  return {
    name: 'auth-api',
    configureServer(server) {
      // Mostra no terminal o link do admin inicial enquanto ele não definir a senha
      server.httpServer?.once('listening', () => {
        ensureBootstrapAdmin()
          .then(pending => {
            if (!pending) return;
            const port = server.config.server.port || 5173;
            console.log(`\n  Convite do admin inicial (${bootstrapAdmin}):\n  http://localhost:${port}/?convite=${pending.invite}\n`);
          })
          .catch(err => console.error('  Falha ao preparar o admin inicial:', err.message));
      });
      server.middlewares.use('/api/auth', (req, res) => {
        handle(req, res).catch(err => sendError(res, err));
      });
    }
  };
}
