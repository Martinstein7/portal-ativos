// ─── Migração única: planilhas e arquivos locais → Supabase ─────────────────────
// Lê Notebooks.xlsx, Celulares.xlsx, Monitores.xlsx, usuarios.json e
// data/contratos.json do mesmo jeito que o portal lê hoje e grava nas tabelas criadas
// por supabase/schema.sql. Os arquivos de origem não são alterados.
//
//   node scripts/migrar-para-supabase.mjs           teste: mostra o que seria gravado
//   node scripts/migrar-para-supabase.mjs --gravar  grava e confere campo a campo
//
// Só grava com as tabelas vazias, para não duplicar nada se rodar duas vezes.
// Precisa do Node 23.6 ou mais recente (lê src/contratos.ts direto).
import { readFileSync } from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import ExcelJS from 'exceljs';
import { loadCatalogo, parseFim, withContractDefaults } from '../src/contratos.ts';

const ROOT = path.resolve(import.meta.dirname, '..');
const GRAVAR = process.argv.includes('--gravar');

process.loadEnvFile(path.join(ROOT, '.env'));
const { SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY } = process.env;
if (!SUPABASE_URL || !SUPABASE_SERVICE_ROLE_KEY) {
  console.error('Preencha SUPABASE_URL e SUPABASE_SERVICE_ROLE_KEY no .env.');
  process.exit(1);
}

const readJson = file => JSON.parse(readFileSync(path.join(ROOT, file), 'utf-8'));
const catalogo = readJson('data/contratos.json');
loadCatalogo(catalogo);

const erros = [];
const avisos = [];

// ─── Leitura das planilhas (mesmas regras de server/planilha.ts) ────────────────
function cellText(value) {
  if (value == null) return '';
  if (value instanceof Date) return value.toLocaleDateString('pt-BR');
  if (typeof value === 'object') {
    if ('richText' in value) return value.richText.map(t => t.text).join('').trim();
    if ('result' in value) return cellText(value.result);
    if ('text' in value) return String(value.text).trim();
  }
  return String(value).trim();
}

const normalizeHeader = text => text.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').trim();

async function readSheet(file) {
  const workbook = new ExcelJS.Workbook();
  await workbook.xlsx.readFile(path.join(ROOT, file));
  const sheet = workbook.worksheets[0];
  const index = new Map();
  sheet.getRow(1).eachCell((cell, col) => index.set(normalizeHeader(cellText(cell.value)), col));
  const rows = [];
  sheet.eachRow((row, linha) => {
    if (linha === 1) return; // cabeçalho
    const raw = header => {
      const col = index.get(normalizeHeader(header));
      return col ? row.getCell(col).value : undefined;
    };
    rows.push({ linha, raw, text: header => cellText(raw(header)) });
  });
  return rows;
}

function contractCells(r, serial) {
  const valor = r.raw('Valor mensal (R$)');
  const num = typeof valor === 'number' ? valor : parseFloat(cellText(valor).replace(/[^\d,.-]/g, '').replace(/\.(?=\d{3})/g, '').replace(',', '.'));
  const c = withContractDefaults({
    contrato: r.text('Contrato'),
    valor_mensal: Number.isFinite(num) ? num : null,
    fim_contrato: parseFim(r.text('Fim do contrato')),
  }, serial);
  if (c.valor_mensal != null && Math.abs(c.valor_mensal * 100 - Math.round(c.valor_mensal * 100)) > 1e-6) {
    avisos.push(`${serial}: valor ${c.valor_mensal} tem mais de 2 casas e será arredondado`);
  }
  return { contrato: c.contrato, valor_mensal: c.valor_mensal, fim_contrato: c.fim_contrato };
}

function historico(r, onde) {
  try {
    return JSON.parse(r.text('Histórico (uso interno)') || '[]');
  } catch {
    avisos.push(`${onde}: histórico ilegível, gravado vazio (o portal também o mostra vazio)`);
    return [];
  }
}

// '-' ou vazio = sem data. A planilha tem AAAA-MM-DD e DD/MM/AAAA; o banco guarda AAAA-MM-DD.
const conversoes = [];
function isoDate(text, onde) {
  if (!text || text === '-') return null;
  const br = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(text);
  const iso = br ? `${br[3]}-${br[2].padStart(2, '0')}-${br[1].padStart(2, '0')}` : text;
  const date = new Date(`${iso}T00:00:00Z`);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(iso) || isNaN(date.getTime()) || date.toISOString().slice(0, 10) !== iso) {
    erros.push(`${onde}: data inválida "${text}"`);
    return null;
  }
  if (br) conversoes.push(`${onde}: ${text} → ${iso}`);
  return iso;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

async function lerNotebooks() {
  const rows = (await readSheet('Notebooks.xlsx')).filter(r => r.text('Nº de Série'));
  return rows.map(r => {
    const serie = r.text('Nº de Série');
    const onde = `Notebooks linha ${r.linha} (${serie})`;
    const id = r.text('ID (uso interno)') || crypto.randomUUID();
    if (!UUID.test(id)) erros.push(`${onde}: ID "${id}" não é um UUID`);
    return {
      id,
      serie,
      modelo:         r.text('Modelo') || '-',
      usuario:        r.text('Usuário / Status') || 'ESTOQUE',
      data_entrega:   isoDate(r.text('Data de Entrega'), onde),
      data_devolucao: isoDate(r.text('Data de Devolução'), onde),
      observacoes:    r.text('Observações'),
      ...contractCells(r, serie),
      historico:      historico(r, onde),
      criado_em:      r.text('Criado em (uso interno)') || new Date().toISOString(),
    };
  });
}

async function lerCelulares() {
  const rows = (await readSheet('Celulares.xlsx')).filter(r => r.text('IMEI / Nº de Série'));
  return rows.map(r => {
    const imei = r.text('IMEI / Nº de Série');
    const situacao = r.text('Situação').toLowerCase();
    return {
      id: crypto.randomUUID(), // na planilha o ID era o número da linha
      imei,
      modelo:   r.text('Modelo'),
      usuario:  r.text('Usuário'),
      situacao: situacao.includes('devolv') ? 'devolvido'
        : situacao.includes('defeito') ? 'defeito'
        : situacao.includes('perdid') ? 'perdido'
        : 'ativo',
      observacoes: r.text('Observações'),
      ...contractCells(r, imei),
      historico: historico(r, `Celulares linha ${r.linha} (${imei})`),
    };
  });
}

async function lerMonitores() {
  const rows = (await readSheet('Monitores.xlsx')).filter(r => r.text('Nº de Série'));
  return rows.map(r => {
    const serie = r.text('Nº de Série');
    const situacao = r.text('Situação').toLowerCase();
    return {
      id: crypto.randomUUID(),
      serie,
      modelo:   r.text('Modelo'),
      situacao: situacao.includes('estoque') ? 'estoque'
        : situacao.includes('defeito') ? 'defeito'
        : situacao.includes('perdid') ? 'perdido'
        : 'ativo',
      observacoes: r.text('Observações'),
      ...contractCells(r, serie),
      historico: historico(r, `Monitores linha ${r.linha} (${serie})`),
    };
  });
}

function lerAcessos() {
  const usuarios = readJson('usuarios.json');
  return {
    acessos: usuarios.users.map(u => ({
      email: u.email,
      papel: u.role,
      salt: u.salt ?? null,
      hash: u.hash ?? null,
      convite: u.invite ?? null,
      criado_em: u.created_at,
    })),
    configuracoes: [
      { chave: 'segredo_sessao', valor: usuarios.secret },
      { chave: 'catalogo_contratos', valor: catalogo },
    ],
  };
}

// ─── API do Supabase (PostgREST) ────────────────────────────────────────────────
async function api(method, query, { body, prefer } = {}) {
  const res = await fetch(`${SUPABASE_URL}/rest/v1/${query}`, {
    method,
    headers: { apikey: SUPABASE_SERVICE_ROLE_KEY, 'Content-Type': 'application/json', ...(prefer ? { Prefer: prefer } : {}) },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  if (!res.ok) throw new Error(`${method} ${query}: HTTP ${res.status} ${await res.text()}`);
  return res;
}

async function contar(tabela) {
  const res = await api('GET', `${tabela}?select=*&limit=0`, { prefer: 'count=exact' });
  return Number(res.headers.get('content-range')?.split('/')[1]);
}

// Compara ignorando a ordem das chaves (o jsonb reordena) e o formato de número
function igual(a, b) {
  if (a === b) return true;
  if (a == null || b == null) return false;
  if (typeof a === 'number' || typeof b === 'number') return Number(a) === Number(b);
  if (typeof a === 'object' && typeof b === 'object') {
    const ka = Object.keys(a), kb = Object.keys(b);
    return ka.length === kb.length && ka.every(k => igual(a[k], b[k]));
  }
  return false;
}

const OCULTOS = new Set(['salt', 'hash', 'convite', 'valor']); // não mostrar senhas e segredos na tela

async function conferir({ nome, chave, linhas }) {
  const gravadas = await (await api('GET', `${nome}?select=*`)).json();
  const porChave = new Map(gravadas.map(g => [g[chave], g]));
  const diferencas = [];
  if (gravadas.length !== linhas.length) diferencas.push(`${gravadas.length} linhas no banco, ${linhas.length} esperadas`);
  for (const e of linhas) {
    const g = porChave.get(e[chave]);
    if (!g) { diferencas.push(`${e[chave]}: não encontrado no banco`); continue; }
    for (const k of Object.keys(e)) {
      const ok = k === 'criado_em' ? Date.parse(g[k]) === Date.parse(e[k]) : igual(e[k], g[k]);
      if (!ok) {
        const mostrar = v => OCULTOS.has(k) ? '(oculto)' : JSON.stringify(v);
        diferencas.push(`${e[chave]}.${k}: esperado ${mostrar(e[k])}, no banco ${mostrar(g[k])}`);
      }
    }
  }
  return diferencas;
}

// ─── Execução ───────────────────────────────────────────────────────────────────
const contagem = (linhas, campo) => Object.entries(linhas.reduce((acc, l) => ({ ...acc, [l[campo]]: (acc[l[campo]] || 0) + 1 }), {}))
  .map(([k, n]) => `${k} ${n}`).join(', ');

const { acessos, configuracoes } = lerAcessos();
const notebooks = await lerNotebooks();
const celulares = await lerCelulares();
const monitores = await lerMonitores();

const TABELAS = [
  { nome: 'configuracoes',   chave: 'chave', linhas: configuracoes },
  { nome: 'usuarios_portal', chave: 'email', linhas: acessos },
  { nome: 'notebooks',       chave: 'id',    linhas: notebooks },
  { nome: 'celulares',       chave: 'id',    linhas: celulares },
  { nome: 'monitores',       chave: 'id',    linhas: monitores },
];

const preenchidas = campo => notebooks.filter(n => n[campo]).length;
console.log(`Notebooks:  ${notebooks.length} · entrega preenchida em ${preenchidas('data_entrega')} · devolução em ${preenchidas('data_devolucao')}`);
console.log(`Celulares:  ${celulares.length} · ${contagem(celulares, 'situacao')}`);
console.log(`Monitores:  ${monitores.length} · ${contagem(monitores, 'situacao')}`);
console.log(`Acessos:    ${acessos.length} · ${contagem(acessos, 'papel')} · ${acessos.filter(a => !a.hash).length} convite(s) pendente(s)`);
console.log(`Config.:    segredo das sessões e catálogo (${catalogo.contratos.length} contratos, ${Object.values(catalogo.anexo?.seriais || {}).flat().length} séries no anexo)`);
if (conversoes.length) {
  console.log(`\nDatas convertidas de DD/MM/AAAA: ${conversoes.length}`);
  conversoes.slice(0, 3).forEach(c => console.log(`  ${c}`));
  if (conversoes.length > 3) console.log(`  ... e mais ${conversoes.length - 3}`);
}
if (avisos.length) { console.log('\nAvisos:'); avisos.forEach(a => console.log(`  ${a}`)); }
if (erros.length) {
  console.log('\nErros (nada foi gravado):');
  erros.forEach(e => console.log(`  ${e}`));
  process.exit(1);
}

const ocupadas = [];
for (const t of TABELAS) {
  const n = await contar(t.nome);
  if (n > 0) ocupadas.push(`${t.nome} (${n})`);
}
if (ocupadas.length) {
  console.log(`\nO banco já tem dados em: ${ocupadas.join(', ')}. Nada foi gravado.`);
  console.log('Para refazer do zero, rode no SQL Editor: truncate notebooks, celulares, monitores, usuarios_portal, configuracoes;');
  process.exit(1);
}

if (!GRAVAR) {
  console.log('\nTeste: nada foi gravado. Banco conectado e tabelas vazias.');
  console.log('Para gravar: node scripts/migrar-para-supabase.mjs --gravar');
  process.exit(0);
}

for (const t of TABELAS) {
  for (let i = 0; i < t.linhas.length; i += 100) {
    await api('POST', t.nome, { body: t.linhas.slice(i, i + 100), prefer: 'return=minimal' });
  }
  console.log(`\nGravado: ${t.nome} (${t.linhas.length})`);
}

let total = 0;
for (const t of TABELAS) {
  const diferencas = await conferir(t);
  total += diferencas.length;
  console.log(`Conferência ${t.nome}: ${diferencas.length ? `${diferencas.length} diferença(s)` : 'tudo igual'}`);
  diferencas.slice(0, 10).forEach(d => console.log(`  ${d}`));
}
process.exit(total ? 1 : 0);
