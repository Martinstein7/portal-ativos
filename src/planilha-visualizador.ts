// ─── Visualizador de planilhas (aba Documentos → Faturamentos) ──────────────────
// Mostra uma planilha .xlsx dentro do portal, sem baixar: uma aba por folha da
// planilha, busca que filtra as linhas e cabeçalhos fixos (letras das colunas e
// números das linhas, como no Excel). A leitura é feita no navegador, com o exceljs.
import ExcelJS from 'exceljs';

const LINHAS_MOSTRADAS = 2000; // acima disso a tabela fica lenta; a busca alcança o resto

interface Folha {
  nome: string;
  linhas: { numero: number, celulas: Celula[] }[];
  colunas: number;
}

interface Celula {
  texto: string;
  numero: boolean;  // alinhado à direita, como no Excel
  colunas?: number; // mesclagem na horizontal: quantas colunas a célula ocupa
  coberta?: boolean; // faz parte da mesclagem de uma célula à esquerda
}

const semAcento = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();

function letraDaColuna(n: number): string {
  let s = '';
  for (; n > 0; n = Math.floor((n - 1) / 26)) s = String.fromCharCode(65 + (n - 1) % 26) + s;
  return s;
}

const doisDigitos = (n: number) => String(n).padStart(2, '0');

// O exceljs devolve as datas em UTC, então a leitura também é em UTC
function formatarData(d: Date, comHora: boolean): string {
  const data = `${doisDigitos(d.getUTCDate())}/${doisDigitos(d.getUTCMonth() + 1)}/${d.getUTCFullYear()}`;
  return comHora ? `${data} ${doisDigitos(d.getUTCHours())}:${doisDigitos(d.getUTCMinutes())}` : data;
}

/** Número com o formato da célula: moeda, porcentagem, casas decimais e separador de milhar. */
function formatarNumero(v: number, formato: string): string {
  const secao = formato.split(';')[0];
  const casas = secao.match(/\.([0#]+)/)?.[1].length;
  if (secao.includes('%')) {
    return `${(v * 100).toLocaleString('pt-BR', { minimumFractionDigits: casas ?? 0, maximumFractionDigits: casas ?? 2 })}%`;
  }
  if (/R\$/.test(secao)) {
    return v.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL', minimumFractionDigits: casas ?? 2, maximumFractionDigits: casas ?? 2 });
  }
  if (casas !== undefined || secao.includes(',')) {
    return v.toLocaleString('pt-BR', { minimumFractionDigits: casas ?? 0, maximumFractionDigits: casas ?? 0, useGrouping: secao.includes(',') });
  }
  // Formato "Geral": inteiros sem separador (códigos, séries e telefones ficam como digitados)
  return Number.isInteger(v) ? String(v) : v.toLocaleString('pt-BR', { maximumFractionDigits: 6, useGrouping: false });
}

function lerCelula(celula: ExcelJS.Cell): Celula {
  // Só a primeira célula de uma mesclagem mostra o valor
  if (celula.isMerged && celula.master !== celula) {
    return { texto: '', numero: false, coberta: celula.master.row === celula.row };
  }
  let v: any = celula.value;
  if (v && typeof v === 'object' && !(v instanceof Date)) {
    if ('result' in v || 'formula' in v || 'sharedFormula' in v) v = v.result;  // fórmula: mostra o resultado
    if (v && typeof v === 'object' && 'error' in v) v = v.error;
    if (v && typeof v === 'object' && 'hyperlink' in v) v = v.text;
    if (v && typeof v === 'object' && 'richText' in v) v = v.richText.map((t: { text: string }) => t.text).join('');
  }
  const formato = celula.numFmt || '';
  if (v == null) return { texto: '', numero: false };
  if (v instanceof Date) return { texto: formatarData(v, /h/i.test(formato)), numero: true };
  if (typeof v === 'number') return { texto: formatarNumero(v, formato), numero: true };
  if (typeof v === 'boolean') return { texto: v ? 'VERDADEIRO' : 'FALSO', numero: false };
  return { texto: String(v), numero: false };
}

function lerFolha(ws: ExcelJS.Worksheet): Folha {
  const linhas: Folha['linhas'] = [];
  let colunas = 0;
  ws.eachRow({ includeEmpty: false }, (row, numero) => {
    const celulas: Celula[] = [];
    row.eachCell({ includeEmpty: true }, (celula, col) => { celulas[col - 1] = lerCelula(celula); });
    for (let i = 0; i < celulas.length; i++) celulas[i] ??= { texto: '', numero: false };
    // A célula mesclada ocupa as colunas cobertas à direita dela
    for (let i = celulas.length - 1, cobertas = 0; i >= 0; i--) {
      if (celulas[i].coberta) cobertas++;
      else { if (cobertas) celulas[i].colunas = cobertas + 1; cobertas = 0; }
    }
    while (celulas.length && !celulas[celulas.length - 1].texto && !celulas[celulas.length - 1].coberta) celulas.pop();
    while (celulas.length && celulas.every(c => !c.texto)) celulas.pop();
    if (!celulas.length) return;
    colunas = Math.max(colunas, celulas.length);
    linhas.push({ numero, celulas });
  });
  return { nome: ws.name, linhas, colunas };
}

export async function lerPlanilha(base64: string): Promise<Folha[]> {
  const binario = atob(base64);
  const bytes = new Uint8Array(binario.length);
  for (let i = 0; i < binario.length; i++) bytes[i] = binario.charCodeAt(i);
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(bytes.buffer);
  return wb.worksheets.filter(ws => ws.state === 'visible').map(lerFolha);
}

function criar<K extends keyof HTMLElementTagNameMap>(tag: K, className = '', texto = ''): HTMLElementTagNameMap[K] {
  const e = document.createElement(tag);
  if (className) e.className = className;
  if (texto) e.textContent = texto;
  return e;
}

export function initVisualizadorDePlanilha() {
  const el = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
  const modal = el('planilha-modal');
  const titulo = el('planilha-titulo');
  const abas = el('planilha-abas');
  const busca = el<HTMLInputElement>('planilha-busca');
  const resumo = el('planilha-resumo');
  const corpo = el('planilha-corpo');
  const baixarBtn = el<HTMLButtonElement>('planilha-baixar');

  let folhas: Folha[] = [];
  let atual = 0;
  let aoBaixar: (() => void) | null = null;
  let pedido = 0; // descarta a resposta de uma planilha que já foi fechada

  function mensagem(texto: string) {
    corpo.replaceChildren(criar('p', 'planilha-mensagem', texto));
  }

  function renderTabela() {
    const folha = folhas[atual];
    if (!folha) return;
    abas.querySelectorAll('button').forEach((b, i) => b.classList.toggle('active', i === atual));
    const q = semAcento(busca.value.trim());
    const linhas = q ? folha.linhas.filter(l => l.celulas.some(c => semAcento(c.texto).includes(q))) : folha.linhas;
    const mostradas = linhas.slice(0, LINHAS_MOSTRADAS);

    resumo.textContent = !folha.linhas.length ? ''
      : q ? `${linhas.length.toLocaleString('pt-BR')} de ${folha.linhas.length.toLocaleString('pt-BR')} linhas`
      : `${folha.linhas.length.toLocaleString('pt-BR')} linhas`;
    if (linhas.length > LINHAS_MOSTRADAS) resumo.textContent += ` · mostrando as primeiras ${LINHAS_MOSTRADAS.toLocaleString('pt-BR')}, use a busca para achar o resto`;

    if (!folha.linhas.length) return mensagem('Esta aba da planilha está vazia.');
    if (!linhas.length) return mensagem('Nenhuma linha com esse texto.');

    const tabela = criar('table', 'planilha-tabela');
    const cabeca = criar('tr');
    cabeca.append(criar('th', 'planilha-num'));
    for (let c = 1; c <= folha.colunas; c++) cabeca.append(criar('th', '', letraDaColuna(c)));
    tabela.append(criar('thead'));
    tabela.tHead!.append(cabeca);

    const tbody = criar('tbody');
    const frag = document.createDocumentFragment();
    for (const linha of mostradas) {
      const tr = criar('tr');
      tr.append(criar('td', 'planilha-num', String(linha.numero)));
      for (let c = 0; c < folha.colunas; c++) {
        const celula = linha.celulas[c];
        if (celula?.coberta) continue;
        const td = criar('td', celula?.numero ? 'is-numero' : '', celula?.texto ?? '');
        if (celula?.colunas) { td.colSpan = Math.min(celula.colunas, folha.colunas - c); td.classList.add('is-mesclada'); }
        if (celula && celula.texto.length > 40) td.title = celula.texto;
        tr.append(td);
      }
      frag.append(tr);
    }
    tbody.append(frag);
    tabela.append(tbody);
    corpo.replaceChildren(tabela);
    corpo.scrollTo(0, 0);
  }

  function renderAbas() {
    abas.replaceChildren(...folhas.map((f, i) => {
      const b = criar('button', 'planilha-aba', f.nome);
      b.type = 'button';
      b.onclick = () => { atual = i; renderTabela(); };
      return b;
    }));
    abas.hidden = folhas.length < 2;
  }

  function fechar() {
    pedido++;
    modal.style.display = 'none';
    folhas = [];
    corpo.replaceChildren();
    document.removeEventListener('keydown', aoTeclar);
  }
  function aoTeclar(e: KeyboardEvent) { if (e.key === 'Escape') fechar(); }

  el('planilha-fechar').addEventListener('click', fechar);
  modal.addEventListener('click', e => { if (e.target === modal) fechar(); });
  busca.addEventListener('input', renderTabela);
  baixarBtn.addEventListener('click', () => aoBaixar?.());

  return {
    /** Abre a janela e mostra a planilha; carregar() busca o conteúdo em base64. */
    async abrir(nome: string, carregar: () => Promise<string>, baixar: () => void) {
      const meu = ++pedido;
      titulo.textContent = nome;
      busca.value = '';
      resumo.textContent = '';
      abas.replaceChildren();
      abas.hidden = true;
      aoBaixar = baixar;
      mensagem('Carregando a planilha...');
      modal.style.display = 'flex';
      document.addEventListener('keydown', aoTeclar);
      try {
        const lidas = await lerPlanilha(await carregar());
        if (meu !== pedido) return;
        folhas = lidas;
        atual = 0;
        if (!folhas.length) return mensagem('A planilha não tem nenhuma aba visível.');
        renderAbas();
        renderTabela();
        busca.focus();
      } catch (err: any) {
        if (meu !== pedido) return;
        mensagem(`Não foi possível mostrar a planilha: ${err.message}. Use "Baixar" para abrir no Excel.`);
      }
    },
  };
}
