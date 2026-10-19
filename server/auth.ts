// ─── Login local (substitui o Supabase Auth) ────────────────────────────────────
// Usuários ficam em "usuarios.json" na raiz do projeto, com senha em hash (scrypt).
// A sessão é um token assinado (HMAC) guardado no navegador — sobrevive a reinícios
// do servidor sem precisar de tabela de sessões.
import { promises as fs } from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import type { IncomingMessage, ServerResponse } from 'node:http';
import type { Plugin } from 'vite';

export type UserRole = 'viewer' | 'editor' | 'admin';

interface UserRecord {
  email: string;
  role: UserRole;
  salt?: string;
  hash?: string;
  invite?: string;      // token do link de convite enquanto a senha não foi definida
  created_at: string;
}

interface UsersFile {
  secret: string;
  users: UserRecord[];
}

const USERS_FILE = path.resolve(__dirname, '..', 'usuarios.json');
// Admin inicial (convite gerado na primeira execução) — vem de ADMIN_EMAIL no .env
let bootstrapAdmin = '';
const SESSION_DAYS = 30;
const ROLE_LEVEL: Record<UserRole, number> = { viewer: 0, editor: 1, admin: 2 };

// ─── Arquivo de usuários ────────────────────────────────────────────────────────
let cache: UsersFile | null = null;
let writeQueue: Promise<void> = Promise.resolve();

async function loadUsers(): Promise<UsersFile> {
  if (cache) return cache;
  try {
    cache = JSON.parse(await fs.readFile(USERS_FILE, 'utf-8')) as UsersFile;
  } catch (err: any) {
    if (err.code !== 'ENOENT') throw err;
    // Primeira execução: cria o arquivo com o admin inicial pendente de convite
    cache = {
      secret: crypto.randomBytes(32).toString('hex'),
      users: bootstrapAdmin
        ? [{ email: bootstrapAdmin, role: 'admin', invite: newInviteToken(), created_at: new Date().toISOString() }]
        : []
    };
    if (!bootstrapAdmin) console.warn('  Nenhum admin inicial: defina ADMIN_EMAIL no .env e apague usuarios.json.');
    await saveUsers();
  }
  return cache;
}

function saveUsers(): Promise<void> {
  const data = JSON.stringify(cache, null, 2);
  writeQueue = writeQueue.then(() => fs.writeFile(USERS_FILE, data, 'utf-8'));
  return writeQueue;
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
  const data = await loadUsers();
  const token = (req.headers.authorization || '').replace(/^Bearer\s+/i, '');
  const email = token ? verifySession(data.secret, token) : null;
  const user = email ? data.users.find(u => u.email === email && u.hash) : undefined;
  if (!user) throw new HttpError(401, 'Sessão expirada. Faça login novamente.');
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
  const data = await loadUsers();
  const findUser = (email: string) => data.users.find(u => u.email === email);

  switch (route) {
    case 'POST /login': {
      const body = await readJson(req);
      const user = findUser(normalizeEmail(body.email));
      if (!user || !checkPassword(user, String(body.password ?? ''))) throw new HttpError(401, 'Credenciais inválidas.');
      return sendJson(res, 200, { token: signSession(data.secret, user.email), email: user.email, role: user.role });
    }

    case 'GET /me': {
      const user = await requireUser(req);
      return sendJson(res, 200, { email: user.email, role: user.role });
    }

    case 'POST /password': {
      const user = await requireUser(req);
      const body = await readJson(req);
      setPassword(user, String(body.password ?? ''));
      await saveUsers();
      return sendJson(res, 200, { ok: true });
    }

    case 'POST /users': {
      await requireUser(req, 'admin');
      const body = await readJson(req);
      const email = normalizeEmail(body.email);
      if (!email.includes('@')) throw new HttpError(400, 'E-mail inválido.');
      if (findUser(email)?.hash) throw new HttpError(409, 'Este e-mail já possui acesso.');
      const user = findUser(email) || { email, role: 'viewer' as UserRole, created_at: new Date().toISOString() };
      user.role = parseRole(body.role);
      setPassword(user, String(body.password ?? ''));
      if (!data.users.includes(user)) data.users.push(user);
      await saveUsers();
      return sendJson(res, 200, { ok: true });
    }

    case 'POST /invite': {
      await requireUser(req, 'admin');
      const body = await readJson(req);
      const email = normalizeEmail(body.email);
      if (!email.includes('@')) throw new HttpError(400, 'E-mail inválido.');
      if (findUser(email)?.hash) throw new HttpError(409, 'Este e-mail já possui acesso. Use "Gerenciar Permissões" para mudar o nível.');
      const user = findUser(email) || { email, role: 'viewer' as UserRole, created_at: new Date().toISOString() };
      user.role = parseRole(body.role);
      user.invite = newInviteToken();
      if (!data.users.includes(user)) data.users.push(user);
      await saveUsers();
      return sendJson(res, 200, { token: user.invite });
    }

    case 'GET /invite': {
      const token = url.searchParams.get('token') || '';
      const user = token ? data.users.find(u => u.invite === token) : undefined;
      if (!user) throw new HttpError(404, 'Convite inválido ou já utilizado.');
      return sendJson(res, 200, { email: user.email });
    }

    case 'POST /invite/accept': {
      const body = await readJson(req);
      const token = String(body.token ?? '');
      const user = token ? data.users.find(u => u.invite === token) : undefined;
      if (!user) throw new HttpError(404, 'Convite inválido ou já utilizado.');
      setPassword(user, String(body.password ?? ''));
      await saveUsers();
      return sendJson(res, 200, { token: signSession(data.secret, user.email), email: user.email, role: user.role });
    }

    case 'POST /role': {
      await requireUser(req, 'admin');
      const body = await readJson(req);
      const user = findUser(normalizeEmail(body.email));
      if (!user) throw new HttpError(404, 'Usuário não encontrado.');
      user.role = parseRole(body.role);
      await saveUsers();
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
      server.httpServer?.once('listening', async () => {
        const data = await loadUsers();
        const pending = bootstrapAdmin && data.users.find(u => u.email === bootstrapAdmin && u.invite);
        if (pending) {
          const port = server.config.server.port || 5173;
          console.log(`\n  Convite do admin inicial (${bootstrapAdmin}):\n  http://localhost:${port}/?convite=${pending.invite}\n`);
        }
      });
      server.middlewares.use('/api/auth', (req, res) => {
        handle(req, res).catch(err => sendError(res, err));
      });
    }
  };
}
