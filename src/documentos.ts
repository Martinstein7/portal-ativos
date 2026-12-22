// ─── Documentos (aba Documentos, em Acompanhamento) ─────────────────────────────
// Notas fiscais e contratos em PDF, faturamentos em planilha do Excel. O botão "Documentos" da barra lateral abre a aba
// e mostra um submenu com as seções, para ir direto a uma delas.
import { documentosApi } from './services/documentos';
import {
  FORMATOS, FORMATOS_DA_SECAO, SECOES_DOCUMENTO, TAMANHO_MAXIMO_DOCUMENTO, formatoDe, podeVisualizar,
  type Documento, type SecaoDocumento,
} from './documentos-regras';
import { initVisualizadorDePlanilha } from './planilha-visualizador';

interface Contexto {
  podeEditar: () => boolean;
}

const SECOES = Object.keys(SECOES_DOCUMENTO) as SecaoDocumento[];

function criar<K extends keyof HTMLElementTagNameMap>(tag: K, className = '', texto = ''): HTMLElementTagNameMap[K] {
  const e = document.createElement(tag);
  if (className) e.className = className;
  if (texto) e.textContent = texto;
  return e;
}

function botao(texto: string, onClick: () => void, extra = ''): HTMLButtonElement {
  const b = criar('button', `btn lembrete-btn ${extra}`.trim(), texto);
  b.type = 'button';
  b.onclick = onClick;
  return b;
}

const quem = (email: string) => email.split('@')[0];

function formatarTamanho(bytes: number): string {
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1).replace('.', ',')} MB`;
}

/** Conteúdo do arquivo em base64, sem o prefixo "data:...;base64,". */
function lerBase64(arquivo: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const leitor = new FileReader();
    leitor.onload = () => resolve(String(leitor.result).replace(/^data:[^,]*,/, ''));
    leitor.onerror = () => reject(new Error('Não foi possível ler o arquivo.'));
    leitor.readAsDataURL(arquivo);
  });
}

const semAcento = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();

export function initDocumentos(ctx: Contexto) {
  let documentos: Documento[] = [];
  let carregado = false;
  let secaoAtual: SecaoDocumento | null = null; // null = todas

  const el = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
  const aba = el<HTMLButtonElement>('tab-documentos');
  const submenu = el('documentos-submenu');
  const lista = el('documentos-lista');
  const busca = el<HTMLInputElement>('documentos-busca');
  const novoBtn = el<HTMLButtonElement>('novo-documento-btn');
  const modal = el('documento-modal');
  const form = el<HTMLFormElement>('documento-form');
  const campoSecao = el<HTMLSelectElement>('documento-secao');
  const campoArquivo = el<HTMLInputElement>('documento-arquivo');
  const campoNome = el<HTMLInputElement>('documento-nome');
  const campoObs = el<HTMLTextAreaElement>('documento-observacoes');
  const rotuloArquivo = el('documento-arquivo-rotulo');
  const subitens = [...submenu.querySelectorAll<HTMLButtonElement>('[data-doc-secao]')];
  const visualizador = initVisualizadorDePlanilha();

  // ─── Submenu da barra lateral ─────────────────────────────────────────────────
  function abrirSubmenu(aberto: boolean) {
    submenu.hidden = !aberto;
    aba.setAttribute('aria-expanded', String(aberto));
  }

  function escolherSecao(secao: SecaoDocumento | null) {
    secaoAtual = secao;
    subitens.forEach(b => b.classList.toggle('active', b.dataset.docSecao === (secao ?? 'todas')));
    render();
  }

  // O clique na aba (mostrar o painel) é tratado em main.ts; aqui só o submenu.
  // Já na aba, clicar de novo fecha ou abre o submenu.
  aba.addEventListener('click', () => {
    const jaAberta = aba.dataset.aberta === 'sim';
    aba.dataset.aberta = 'sim';
    abrirSubmenu(jaAberta ? submenu.hidden === true : true);
    if (!jaAberta) escolherSecao(null);
  });
  document.querySelectorAll<HTMLButtonElement>('.tab-btn').forEach(outra => {
    if (outra !== aba) outra.addEventListener('click', () => { aba.dataset.aberta = ''; abrirSubmenu(false); });
  });
  subitens.forEach(b => b.addEventListener('click', () => {
    if (!aba.classList.contains('active')) aba.click();
    const secao = b.dataset.docSecao as SecaoDocumento | 'todas';
    escolherSecao(secao === 'todas' ? null : secao);
  }));

  // ─── Lista ────────────────────────────────────────────────────────────────────
  // PDF abre numa aba nova; planilha é baixada (a aba aberta para o download fecha sozinha)
  async function abrirArquivo(doc: Documento) {
    // A janela abre já no clique: aberta depois da resposta, o navegador a bloquearia
    const janela = window.open('', '_blank');
    try {
      const { url } = await documentosApi.abrir(doc.id);
      if (janela) janela.location.href = url;
      else window.open(url, '_blank');
    } catch (err: any) {
      janela?.close();
      alert(err.message);
    }
  }

  function visualizar(doc: Documento) {
    visualizador.abrir(doc.nome, async () => (await documentosApi.conteudo(doc.id)).conteudo, () => abrirArquivo(doc));
  }

  async function excluirDoc(doc: Documento) {
    if (!confirm(`Excluir o documento "${doc.nome}"? O arquivo será apagado.`)) return;
    try {
      await documentosApi.excluir(doc.id);
      await carregar();
    } catch (err: any) {
      alert('Erro ao excluir: ' + err.message);
    }
  }

  function cartao(doc: Documento): HTMLElement {
    const card = criar('div', 'lembrete-item documento-item');
    const tipo = criar('div', 'lembrete-data');
    const pdf = formatoDe(doc) === 'pdf';
    const vivel = podeVisualizar(doc);
    tipo.append(criar('strong', '', FORMATOS[formatoDe(doc)].rotulo), criar('span', '', formatarTamanho(doc.tamanho)));

    const corpo = criar('div', 'lembrete-corpo');
    const titulo = criar('button', 'lembrete-titulo documento-nome', doc.nome);
    titulo.type = 'button';
    titulo.title = pdf ? 'Abrir o PDF' : vivel ? 'Ver a planilha' : 'Baixar a planilha';
    titulo.onclick = () => vivel ? visualizar(doc) : abrirArquivo(doc);
    corpo.append(titulo, criar('div', 'lembrete-meta',
      `enviado por ${quem(doc.enviado_por)} em ${new Date(doc.enviado_em).toLocaleDateString('pt-BR')}`));
    if (doc.observacoes) corpo.append(criar('div', 'lembrete-obs', doc.observacoes));

    const acoes = criar('div', 'lembrete-acoes');
    if (vivel) acoes.append(botao('Visualizar', () => visualizar(doc), 'btn-primary'), botao('Baixar', () => abrirArquivo(doc)));
    else acoes.append(botao(pdf ? 'Abrir' : 'Baixar', () => abrirArquivo(doc), 'btn-primary'));
    if (ctx.podeEditar()) acoes.append(botao('Excluir', () => excluirDoc(doc), 'btn-danger-text'));
    card.append(tipo, corpo, acoes);
    return card;
  }

  function render() {
    if (!carregado) return;
    const q = semAcento(busca.value.trim());
    const secoes = (secaoAtual ? [secaoAtual] : SECOES).map(secao => {
      const docs = documentos
        .filter(d => d.secao === secao && (!q || semAcento(`${d.nome} ${d.observacoes}`).includes(q)))
        .sort((a, b) => b.enviado_em.localeCompare(a.enviado_em));
      const s = criar('section', 'lembretes-secao');
      s.id = `documentos-${secao}`;
      s.append(criar('h3', '', `${SECOES_DOCUMENTO[secao]} (${docs.length})`));
      if (docs.length) s.append(...docs.map(cartao));
      else s.append(criar('p', 'documentos-vazio', q
        ? 'Nenhum documento com esse nome.'
        : ctx.podeEditar() ? 'Nenhum documento ainda. Use "Adicionar documento" para enviar o primeiro.' : 'Nenhum documento ainda.'));
      return s;
    });
    lista.replaceChildren(...secoes);
  }

  async function carregar() {
    try {
      documentos = await documentosApi.listar();
      carregado = true;
      render();
    } catch (err: any) {
      console.error('Erro ao carregar documentos:', err);
      lista.replaceChildren(criar('div', 'empty-state lembretes-vazio', err.message));
    }
  }

  busca.addEventListener('input', render);

  // ─── Envio ────────────────────────────────────────────────────────────────────
  const fechar = () => { modal.style.display = 'none'; form.reset(); };
  // O campo de arquivo só oferece o formato da seção escolhida
  function ajustarCampoArquivo() {
    const formatos = FORMATOS_DA_SECAO[campoSecao.value as SecaoDocumento];
    const planilha = !formatos.includes('pdf');
    campoArquivo.accept = formatos.map(f => `.${f},${FORMATOS[f].tipo}`).join(',');
    rotuloArquivo.textContent = planilha ? 'Arquivo (planilha do Excel, até 10 MB)' : 'Arquivo (PDF, até 10 MB)';
    campoNome.placeholder = planilha ? 'Ex: Faturamento dezembro/2026' : 'Ex: NF 254244 - devolução de notebooks';
    const arquivo = campoArquivo.files?.[0];
    if (arquivo && !formatos.some(f => arquivo.name.toLowerCase().endsWith(`.${f}`))) campoArquivo.value = '';
  }
  campoSecao.addEventListener('change', ajustarCampoArquivo);
  novoBtn.addEventListener('click', () => {
    form.reset();
    campoSecao.value = secaoAtual ?? 'notas';
    ajustarCampoArquivo();
    modal.style.display = 'flex';
  });
  el('documento-cancelar').addEventListener('click', fechar);
  modal.addEventListener('click', e => { if (e.target === modal) fechar(); });
  // O nome do arquivo vira a sugestão de nome do documento
  campoArquivo.addEventListener('change', () => {
    const arquivo = campoArquivo.files?.[0];
    if (arquivo && !campoNome.value.trim()) campoNome.value = arquivo.name.replace(/\.(pdf|xlsx|xls)$/i, '');
  });
  form.addEventListener('submit', async e => {
    e.preventDefault();
    const arquivo = campoArquivo.files?.[0];
    if (!arquivo) return;
    if (arquivo.size > TAMANHO_MAXIMO_DOCUMENTO) { alert('O arquivo passa de 10 MB. Reduza o arquivo e tente de novo.'); return; }
    const salvar = form.querySelector('button[type=submit]') as HTMLButtonElement;
    salvar.disabled = true;
    salvar.textContent = 'Enviando...';
    try {
      const doc = await documentosApi.enviar({
        secao: campoSecao.value as SecaoDocumento,
        nome: campoNome.value,
        observacoes: campoObs.value,
        conteudo: await lerBase64(arquivo),
      });
      fechar();
      await carregar();
      if (secaoAtual && secaoAtual !== doc.secao) escolherSecao(doc.secao);
    } catch (err: any) {
      alert('Erro ao enviar: ' + err.message);
    } finally {
      salvar.disabled = false;
      salvar.textContent = 'Enviar';
    }
  });

  return {
    /** Depois do login: esconde o envio de quem só visualiza. */
    aplicarPermissoes() {
      novoBtn.style.display = ctx.podeEditar() ? '' : 'none';
    },
    abrir: carregar,
  };
}
