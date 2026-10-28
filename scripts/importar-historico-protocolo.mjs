// ─── Importação única: histórico antigo → protocolo ─────────────────────────────
// Leva para a tabela "protocolo" (origem "historico") tudo o que já estava registrado
// antes de o protocolo existir:
//   1. o histórico guardado dentro de cada notebook, celular e monitor do banco;
//   2. os notebooks do controle antigo que não estão mais no portal
//      (backups/Notebooks_backup_antes_restauracao.xlsx e Controle_2026.xlsx);
//   3. a aba TROCAS de backups/Controle_2026.xlsx, linha a linha, e o quadro de resumo dela.
//
//   node scripts/importar-historico-protocolo.mjs           teste: mostra o que seria gravado
//   node scripts/importar-historico-protocolo.mjs --gravar  grava
//
// Só grava se o protocolo ainda não tiver nenhum registro de origem "historico".
import { statSync } from 'node:fs';
import path from 'node:path';
import ExcelJS from 'exceljs';

const ROOT = path.resolve(import.meta.dirname, '..');
const GRAVAR = process.argv.includes('--gravar');
process.loadEnvFile(path.join(ROOT, '.env'));
const { SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY } = process.env;

async function api(method, query, body, prefer) {
  const res = await fetch(`${SUPABASE_URL}/rest/v1/${query}`, {
    method,
    headers: { apikey: SUPABASE_SERVICE_ROLE_KEY, 'Content-Type': 'application/json', ...(prefer ? { Prefer: prefer } : {}) },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  if (!res.ok) throw new Error(`${method} ${query}: HTTP ${res.status} ${await res.text()}`);
  return res;
}

const cellText = v => v == null ? '' : v instanceof Date ? v.toLocaleDateString('pt-BR')
  : typeof v === 'object' ? String(v.richText ? v.richText.map(t => t.text).join('') : v.result ?? v.text ?? '').trim()
  : String(v).trim();

// O histórico antigo só tem o dia: fica ao meio-dia de Brasília para não mudar de data em nenhum fuso
function meioDia(dataBr, onde) {
  const m = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(dataBr || '');
  if (!m) throw new Error(`${onde}: data inválida "${dataBr}"`);
  return `${m[3]}-${m[2].padStart(2, '0')}-${m[1].padStart(2, '0')}T12:00:00-03:00`;
}
const dataDoArquivo = file => statSync(file).mtime.toLocaleDateString('pt-BR');

const registros = [];
const registrar = r => registros.push({ origem: 'historico', alteracoes: [], equipamento_id: null, ...r });

// ─── 1. Histórico dentro dos equipamentos ───────────────────────────────────────
const TABELAS = [['notebooks', 'notebook', 'serie'], ['celulares', 'celular', 'imei'], ['monitores', 'monitor', 'serie']];
const seriesNoPortal = new Set();
for (const [tabela, equipamento, campoSerie] of TABELAS) {
  const linhas = await (await api('GET', `${tabela}?select=id,${campoSerie},historico`)).json();
  for (const item of linhas) {
    const serie = item[campoSerie];
    seriesNoPortal.add(serie.toUpperCase());
    for (const h of item.historico || []) {
      const notas = (h.notes || '').trim() || 'Movimentação sem descrição';
      const situacao = (h.user || '').trim();
      registrar({
        criado_em: meioDia(h.date, `${tabela} ${serie}`),
        autor: h.actor || 'sistema',
        acao: /^(Cadastro|Importado)/i.test(notas) ? 'cadastro' : /^Alterações/i.test(notas) ? 'alteracao' : 'registro',
        equipamento,
        equipamento_id: item.id,
        serie,
        descricao: situacao && !notas.includes(situacao) ? `${notas} (situação na época: ${situacao})` : notas,
      });
    }
  }
}
const doBanco = registros.length;

// ─── 2. Notebooks do controle antigo que não estão mais no portal ───────────────
const BACKUP = path.join(ROOT, 'backups', 'Notebooks_backup_antes_restauracao.xlsx');
const CONTROLE = path.join(ROOT, 'backups', 'Controle_2026.xlsx');
const backup = new ExcelJS.Workbook();
await backup.xlsx.readFile(BACKUP);
const sheet = backup.worksheets[0];
const cab = sheet.getRow(1).values.slice(1).map(cellText);
const col = nome => cab.indexOf(nome) + 1;
sheet.eachRow((row, n) => {
  if (n === 1) return;
  const serie = cellText(row.getCell(col('Nº de Série')).value);
  if (!serie || seriesNoPortal.has(serie.toUpperCase())) return;
  const situacao = cellText(row.getCell(col('Usuário / Status')).value) || 'ESTOQUE';
  const obs = cellText(row.getCell(col('Observações')).value);
  const historico = JSON.parse(cellText(row.getCell(col('Histórico (uso interno)')).value) || '[]');
  registrar({
    criado_em: meioDia(historico[0]?.date || dataDoArquivo(BACKUP), `backup ${serie}`),
    autor: historico[0]?.actor || 'sistema',
    acao: 'registro',
    equipamento: 'notebook',
    serie,
    descricao: `Constava no controle antigo (Controle_2026.xlsx) como ${situacao}${obs ? ` (${obs})` : ''} e não está no inventário atual do portal`,
  });
});
const foraDoPortal = registros.length - doBanco;

// ─── 3. Aba TROCAS do Controle_2026.xlsx ────────────────────────────────────────
const controle = new ExcelJS.Workbook();
await controle.xlsx.readFile(CONTROLE);
const trocas = controle.getWorksheet('TROCAS');
const dataTrocas = meioDia(dataDoArquivo(CONTROLE), 'Controle_2026.xlsx');
const resumo = [];
trocas.eachRow((row, n) => {
  if (n === 1) return;
  const [serie, situacao, nota] = [1, 2, 3].map(c => cellText(row.getCell(c).value));
  if (serie) {
    registrar({
      criado_em: dataTrocas,
      autor: 'planilha Controle_2026.xlsx',
      acao: 'registro',
      equipamento: 'notebook',
      serie,
      descricao: `Planilha TROCAS (data do arquivo): ${situacao || 'sem situação'}${nota && nota !== '-' ? ` · anotação: ${nota}` : ''}`,
    });
  }
  // Quadro de resumo ao lado da lista: colunas F e H:I
  const total = cellText(row.getCell(6).value);
  const [rotulo, valor] = [8, 9].map(c => cellText(row.getCell(c).value));
  if (total) resumo.push(total);
  if (rotulo) resumo.push(`${rotulo}: ${valor}`);
});
if (resumo.length) {
  registrar({ criado_em: dataTrocas, autor: 'planilha Controle_2026.xlsx', acao: 'registro', equipamento: 'notebook', serie: null, descricao: `Resumo da planilha TROCAS: ${resumo.join('; ')}` });
}
const daTrocas = registros.length - doBanco - foraDoPortal;

// ─── Conferência e gravação ─────────────────────────────────────────────────────
const porTipo = registros.reduce((acc, r) => ({ ...acc, [r.equipamento || 'geral']: (acc[r.equipamento || 'geral'] || 0) + 1 }), {});
console.log(`Histórico dentro dos equipamentos: ${doBanco}`);
console.log(`Notebooks do controle antigo fora do portal: ${foraDoPortal}`);
console.log(`Aba TROCAS (linhas e resumo): ${daTrocas}`);
console.log(`Total: ${registros.length} · ${JSON.stringify(porTipo)}`);
const datas = registros.map(r => r.criado_em.slice(0, 10)).sort();
console.log(`Período: ${datas[0]} a ${datas.at(-1)}`);
console.log('\nExemplos:');
[registros[0], registros[doBanco - 1], registros[doBanco], registros.at(-2), registros.at(-1)].forEach(r =>
  console.log(`  ${r.criado_em.slice(0, 10)} · ${r.autor} · ${r.equipamento || '-'} ${r.serie || ''} · ${r.descricao.slice(0, 140)}`));

const ja = await api('GET', 'protocolo?select=id&origem=eq.historico&limit=1');
if ((await ja.json()).length) {
  console.log('\nO protocolo já tem histórico importado. Nada foi gravado.');
  process.exit(1);
}
if (!GRAVAR) {
  console.log('\nTeste: nada foi gravado. Para gravar: node scripts/importar-historico-protocolo.mjs --gravar');
  process.exit(0);
}
for (let i = 0; i < registros.length; i += 500) {
  await api('POST', 'protocolo', registros.slice(i, i + 500), 'return=minimal');
}
const res = await api('GET', 'protocolo?select=id&origem=eq.historico&limit=0', undefined, 'count=exact');
const gravados = Number(res.headers.get('content-range')?.split('/')[1]);
console.log(`\nGravados: ${gravados} de ${registros.length}`);
process.exit(gravados === registros.length ? 0 : 1);
