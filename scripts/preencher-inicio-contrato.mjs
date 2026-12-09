// ─── Preenchimento único: início do contrato de cada equipamento ────────────────
// Regra: o início é o que vier depois entre a assinatura do contrato e a instalação
// da máquina (a data que o relatório da Locadora deixou no histórico, "instalado em").
//   - 00001 e 00002: assinados em 02/01/2023 ("Contrato Locadora 1.pdf")
//   - 00003: assinado em 01/02/2024 ("Contrato Locadora 2.pdf")
//   - LOCADORA-ESTIMADO (proposta não localizada): a instalação, que é a base do fim estimado
//   - fora do contrato: sem início
// Também grava a data de assinatura de cada contrato no catálogo (configuracoes).
//
//   node scripts/preencher-inicio-contrato.mjs           teste: mostra o que seria gravado
//   node scripts/preencher-inicio-contrato.mjs --gravar  grava (só onde o início está vazio)
//
// Precisa da coluna inicio_contrato (supabase/schema.sql) para gravar.
import path from 'node:path';

const ROOT = path.resolve(import.meta.dirname, '..');
const GRAVAR = process.argv.includes('--gravar');
process.loadEnvFile(path.join(ROOT, '.env'));
const { SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY } = process.env;
const AUTOR = 'sistema (preenchimento do inicio do contrato)'; // cabeçalho HTTP: sem acento

// Números e datas de exemplo: os reais ficam no catálogo de contratos, fora do git.
const ASSINATURA = {
  'LC20230101M-00001': '2023-01-02',
  'LC20230101M-00002': '2023-01-02',
  'LC20240101M-00003': '2024-02-01',
};

async function api(method, query, body) {
  const res = await fetch(`${SUPABASE_URL}/rest/v1/${query}`, {
    method,
    headers: { apikey: SUPABASE_SERVICE_ROLE_KEY, 'Content-Type': 'application/json', 'x-portal-autor': AUTOR, Prefer: 'return=minimal' },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  if (!res.ok) throw new Error(`${method} ${query}: HTTP ${res.status} ${await res.text()}`);
  return res;
}

function instalacao(historico) {
  const nota = (historico || []).map(h => h.notes || '').find(n => /instalado em \d{2}\/\d{2}\/\d{4}/.test(n));
  const m = nota && /instalado em (\d{2})\/(\d{2})\/(\d{4})/.exec(nota);
  return m ? `${m[3]}-${m[2]}-${m[1]}` : null;
}

function inicioDoContrato(item) {
  const inst = instalacao(item.historico);
  if (!item.contrato) return { inicio: null, regra: 'fora do contrato' };
  const assinatura = ASSINATURA[item.contrato];
  if (!assinatura) return { inicio: inst, regra: inst ? 'estimado: instalação' : 'estimado sem data de instalação' };
  if (inst && inst > assinatura) return { inicio: inst, regra: `${item.contrato.slice(-5)}: instalação, depois da assinatura` };
  return { inicio: assinatura, regra: `${item.contrato.slice(-5)}: assinatura${inst ? ', já estava instalado' : ', sem data de instalação'}` };
}

const br = iso => iso.split('-').reverse().join('/');
const TABELAS = [['notebooks', 'serie'], ['celulares', 'imei'], ['monitores', 'serie']];
const mudancas = [];
const resumo = new Map();
let jaPreenchidos = 0;
let temColuna = true;
for (const [tabela, campoSerie] of TABELAS) {
  let res = await fetch(`${SUPABASE_URL}/rest/v1/${tabela}?select=id,${campoSerie},contrato,historico,inicio_contrato`, { headers: { apikey: SUPABASE_SERVICE_ROLE_KEY } });
  if (!res.ok) { // coluna ainda não criada: dá para mostrar a prévia, não para gravar
    temColuna = false;
    res = await fetch(`${SUPABASE_URL}/rest/v1/${tabela}?select=id,${campoSerie},contrato,historico`, { headers: { apikey: SUPABASE_SERVICE_ROLE_KEY } });
  }
  for (const item of await res.json()) {
    const { inicio, regra } = inicioDoContrato(item);
    const chave = `${tabela} · ${regra}`;
    const r = resumo.get(chave) || { n: 0, datas: [] };
    r.n++;
    if (inicio) r.datas.push(inicio);
    resumo.set(chave, r);
    if (item.inicio_contrato) { jaPreenchidos++; continue; }
    if (inicio) mudancas.push({ tabela, id: item.id, serie: item[campoSerie], inicio });
  }
}

for (const [chave, { n, datas }] of [...resumo].sort()) {
  datas.sort();
  console.log(`${String(n).padStart(4)} | ${chave}${datas.length ? ` · ${br(datas[0])}${datas.at(-1) !== datas[0] ? ` a ${br(datas.at(-1))}` : ''}` : ''}`);
}
console.log(`\nA preencher: ${mudancas.length} · já preenchidos (não mexe): ${jaPreenchidos}`);

if (!GRAVAR) {
  console.log(temColuna ? '\nTeste: nada foi gravado. Para gravar: node scripts/preencher-inicio-contrato.mjs --gravar'
    : '\nTeste: a coluna inicio_contrato ainda não existe no banco. Rode supabase/schema.sql no SQL Editor antes de gravar.');
  process.exit(0);
}
if (!temColuna) { console.log('A coluna inicio_contrato não existe. Rode supabase/schema.sql antes.'); process.exit(1); }

// Catálogo: data de assinatura de cada contrato, usada como padrão nos formulários
const cat = await (await fetch(`${SUPABASE_URL}/rest/v1/configuracoes?select=valor&chave=eq.catalogo_contratos`, { headers: { apikey: SUPABASE_SERVICE_ROLE_KEY } })).json();
const catalogo = cat[0].valor;
catalogo.contratos = catalogo.contratos.map(c => ASSINATURA[c.id] ? { ...c, inicio: ASSINATURA[c.id] } : c);
await api('PATCH', 'configuracoes?chave=eq.catalogo_contratos', { valor: catalogo });
console.log('Catálogo: data de assinatura gravada em', catalogo.contratos.filter(c => c.inicio).length, 'contratos');

// Uma requisição por equipamento, dez por vez
for (let i = 0; i < mudancas.length; i += 10) {
  await Promise.all(mudancas.slice(i, i + 10).map(m => api('PATCH', `${m.tabela}?id=eq.${m.id}&inicio_contrato=is.null`, { inicio_contrato: m.inicio })));
}
console.log(`Gravados: ${mudancas.length}`);
