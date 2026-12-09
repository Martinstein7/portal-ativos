// ─── Relatório e lembretes (abas Relatório e Lembretes) ─────────────────────────
// O relatório mostra a tabela "protocolo", montada pelo banco (gatilhos em
// supabase/schema.sql): aqui ela só é resumida, filtrada e exportada, e os registros
// manuais são criados. Os lembretes juntam o que foi agendado com os contratos que
// vencem em breve.
import { protocoloApi, lembretesApi, type RegistroProtocolo, type Lembrete, type Equipamento } from './services/protocolo';
import { fimStatus, formatFim, formatValor, findContract, CONTRATO_ESTIMADO } from './contratos';
import { LOCADORA } from './marca';
import { exportProtocolo } from './excel';

/** Resumo de um equipamento, para sugerir séries e calcular os fins de contrato. */
export interface EquipamentoResumo {
  tipo: Equipamento;
  serie: string;
  descricao: string;   // modelo e quem está com ele, mostrado na lista de sugestões
  contrato: string;
  fim_contrato: string;
  valor_mensal: number | null;
  devolvido: boolean;
}

interface Contexto {
  podeEditar: () => boolean;
  equipamentos: () => EquipamentoResumo[];
}

const TIPO_ROTULO: Record<Equipamento, string> = { notebook: 'Notebook', celular: 'Celular', monitor: 'Monitor' };
const TIPO_PLURAL: Record<Equipamento, [string, string]> = { notebook: ['notebook', 'notebooks'], celular: ['celular', 'celulares'], monitor: ['monitor', 'monitores'] };
const LIMITE_LINHAS = 500; // a tabela mostra só os mais recentes; o Excel leva todos os filtrados

// ─── Datas (lembretes usam AAAA-MM-DD no fuso local) ────────────────────────────
const pad = (n: number) => String(n).padStart(2, '0');
const isoLocal = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const isoParaBr = (iso: string) => iso.split('-').reverse().join('/');
const diasAte = (iso: string, hoje: string) => Math.round((Date.parse(iso) - Date.parse(hoje)) / 86400_000);

function quandoRelativo(dias: number): string {
  if (dias === 0) return 'hoje';
  if (dias === 1) return 'amanhã';
  if (dias === -1) return 'ontem';
  return dias > 0 ? `em ${dias} dias` : `há ${-dias} dias`;
}

function quandoRegistro(r: RegistroProtocolo): string {
  const d = new Date(r.criado_em);
  // O histórico importado só tem o dia: a hora seria inventada
  return r.origem === 'historico' ? d.toLocaleDateString('pt-BR') : d.toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' });
}

function tipoDoRegistro(r: RegistroProtocolo): [string, string] {
  if (r.origem === 'manual') return ['Manual', 'status-in-use'];
  if (r.origem === 'historico') return ['Histórico', 'status-broken'];
  switch (r.acao) {
    case 'cadastro': return ['Cadastro', 'status-in-stock'];
    case 'exclusao': return ['Exclusão', 'status-lost'];
    case 'lembrete': return ['Lembrete', 'status-reversa'];
    default:         return ['Alteração', 'status-training'];
  }
}

const quem = (autor: string | null) => (autor || '-').startsWith('planilha ') ? 'planilha antiga' : (autor || '-').split('@')[0];

// ─── Resumo de cada registro ────────────────────────────────────────────────────
// A descrição guardada no banco é completa; a tela mostra uma frase curta e deixa o
// resto em "detalhes". As regras abaixo cobrem os textos longos que já existem.
const RESUMO_MAXIMO = 120;

// Textos do histórico importado que viram uma frase fixa
const RESUMOS_DO_HISTORICO: [RegExp, string][] = [
  [/^Contrato atualizado pelo relatório (\S+):[\s\S]*/, 'Contrato atualizado pelo relatório $1'],
  [/^Importado do sistema de locação — Pedido (\d+)[\s\S]*/, 'Importado do sistema de locação (pedido $1)'],
  [/^Restaurado do relatório exportado[\s\S]*/, 'Restaurado do relatório exportado'],
  [/^Constava no controle antigo \(Controle_2026\.xlsx\) como (.+?)(?: \(Último usuário: .+\))? e não está no inventário atual do portal$/, 'Fora do portal: constava como $1 no controle antigo'],
  [/^Planilha TROCAS \(data do arquivo\): /, 'Planilha TROCAS: '],
  [/^Resumo da planilha TROCAS:[\s\S]*/, 'Resumo da planilha TROCAS'],
  [/^Alterações: /, ''],
];

/** Frase curta para a tela e, separado, o que ela deixou de fora. */
export function resumirRegistro(r: RegistroProtocolo): { resumo: string, detalhes: string[] } {
  // Setas e datas no mesmo formato em todos os registros
  let texto = r.descricao.replace(/➔/g, '→').replace(/\b(\d{4})-(\d{2})-(\d{2})\b/g, '$3/$2/$1');
  const detalhes: string[] = [];
  const situacao = /\s*\(situação na época: (.*)\)$/.exec(texto);
  if (situacao) texto = texto.slice(0, situacao.index);
  let resumo = texto;

  if (r.origem === 'automatico') {
    // A série já aparece na coluna Equipamento
    resumo = texto
      .replace(/^Atualizou o (notebook|celular|monitor) \S+: /, '')
      .replace(/^Cadastrou o (notebook|celular|monitor) \S+ \((.*)\)$/, 'Cadastrado · $2')
      .replace(/^Excluiu o (notebook|celular|monitor) \S+ \((.*)\)$/, 'Excluído · $2')
      .replace(/; /g, ' · ');
    for (const a of r.alteracoes || []) {
      if (a.campo === 'Observações') detalhes.push(`Observações antes: ${a.antes || '-'}`, `Observações depois: ${a.depois || '-'}`);
    }
  } else if (r.origem === 'historico') {
    for (const [regra, troca] of RESUMOS_DO_HISTORICO) resumo = resumo.replace(regra, troca);
    resumo = resumo
      .replace(/ · anotação: /, ' · ')
      .replace(/ \| /g, ' · ')
      // Justificativas entre parênteses no fim de cada parte, como "(data de integração)".
      // Nomes de área, como "(Tech)", começam com maiúscula e ficam.
      .split(' · ').map(parte => parte.replace(/\s*\((?!antes)[a-zà-ú][^()]*\)$/, '')).join(' · ');
    // Só vale mostrar o texto completo se o resumo cortou alguma informação
    if (resumo !== texto.replace(/^Alterações: /, '').replace(/ \| /g, ' · ')) detalhes.push(texto);
  }

  if (resumo.length > RESUMO_MAXIMO) {
    if (!detalhes.includes(texto)) detalhes.unshift(texto);
    resumo = `${resumo.slice(0, RESUMO_MAXIMO - 1).trimEnd()}…`;
  }
  if (situacao && situacao[1] !== '-') detalhes.push(`Situação na época: ${situacao[1]}`);
  return { resumo, detalhes };
}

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

export function initProtocolo(ctx: Contexto) {
  let registros: RegistroProtocolo[] = [];
  let lembretes: Lembrete[] = [];
  let editandoLembrete: string | null = null;

  const el = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
  const corpo = el<HTMLTableSectionElement>('protocolo-body');
  const vazio = el('protocolo-empty');
  const resumo = el('protocolo-resumo');
  const busca = el<HTMLInputElement>('protocolo-busca');
  const filtroTipo = el<HTMLSelectElement>('protocolo-tipo');
  const filtroDe = el<HTMLInputElement>('protocolo-de');
  const filtroAte = el<HTMLInputElement>('protocolo-ate');
  const listaLembretes = el('lembretes-lista');
  const mostrarConcluidos = el<HTMLInputElement>('lembretes-concluidos');
  const badge = el('lembretes-badge');
  const series = el<HTMLDataListElement>('protocolo-series');
  const registroModal = el('registro-modal');
  const registroForm = el<HTMLFormElement>('registro-form');
  const lembreteModal = el('lembrete-modal');
  const lembreteForm = el<HTMLFormElement>('lembrete-form');

  // ─── Protocolo ────────────────────────────────────────────────────────────────
  function filtrados(): RegistroProtocolo[] {
    const q = busca.value.trim().toLowerCase();
    const tipo = filtroTipo.value;
    return registros.filter(r => {
      if (tipo === 'equipamentos' && !(r.origem === 'automatico' && r.acao !== 'lembrete')) return false;
      if (tipo === 'manual' && r.origem !== 'manual') return false;
      if (tipo === 'lembrete' && r.acao !== 'lembrete') return false;
      if (tipo === 'historico' && r.origem !== 'historico') return false;
      const dia = isoLocal(new Date(r.criado_em));
      if (filtroDe.value && dia < filtroDe.value) return false;
      if (filtroAte.value && dia > filtroAte.value) return false;
      return !q || [r.serie || '', r.autor, r.descricao].some(t => t.toLowerCase().includes(q));
    });
  }

  /** Linha do registro e, se houver detalhes, a linha escondida logo abaixo. */
  function linhasDoRegistro(r: RegistroProtocolo): HTMLTableRowElement[] {
    const tr = criar('tr');
    const tdQuando = criar('td', 'col-date', quandoRegistro(r));
    const tdQuem = criar('td', 'protocolo-autor', quem(r.autor));
    tdQuem.title = r.autor;
    const tdEquip = criar('td', 'protocolo-equip');
    if (r.equipamento) tdEquip.append(criar('span', 'protocolo-equip-tipo', TIPO_ROTULO[r.equipamento]));
    if (r.serie) {
      const serie = r.serie;
      const link = criar('button', 'protocolo-serie', serie);
      link.type = 'button';
      link.title = 'Ver só os registros deste equipamento';
      link.onclick = () => { busca.value = serie; renderProtocolo(); };
      tdEquip.append(link);
    }
    if (!r.equipamento && !r.serie) tdEquip.textContent = '-';
    const { resumo, detalhes } = resumirRegistro(r);
    const tdDescricao = criar('td', 'protocolo-descricao', resumo);
    const [rotulo, classe] = tipoDoRegistro(r);
    const tdTipo = criar('td', 'col-center');
    tdTipo.append(criar('span', `status-badge ${classe}`, rotulo));
    tr.append(tdQuando, tdEquip, tdDescricao, tdQuem, tdTipo);
    if (!detalhes.length) return [tr];

    const trDetalhe = criar('tr', 'protocolo-detalhe');
    trDetalhe.hidden = true;
    const tdDetalhe = criar('td');
    tdDetalhe.colSpan = 5;
    tdDetalhe.append(...detalhes.map(d => criar('p', '', d)));
    trDetalhe.append(tdDetalhe);
    const abrir = criar('button', 'protocolo-detalhes-btn', 'detalhes');
    abrir.type = 'button';
    abrir.onclick = () => {
      trDetalhe.hidden = !trDetalhe.hidden;
      abrir.textContent = trDetalhe.hidden ? 'detalhes' : 'ocultar';
      tr.classList.toggle('aberto', !trDetalhe.hidden);
    };
    tdDescricao.append(abrir);
    return [tr, trDetalhe];
  }

  function renderProtocolo() {
    const lista = filtrados();
    const visiveis = lista.slice(0, LIMITE_LINHAS);
    corpo.replaceChildren(...visiveis.flatMap(linhasDoRegistro));
    vazio.style.display = lista.length ? 'none' : 'block';
    vazio.textContent = registros.length ? 'Nenhum registro encontrado com esses filtros.' : 'Nenhum registro ainda.';
    resumo.textContent = lista.length > visiveis.length
      ? `${lista.length} registros · mostrando os ${LIMITE_LINHAS} mais recentes (use os filtros, ou exporte para ver todos)`
      : `${lista.length} registro${lista.length === 1 ? '' : 's'}`;
  }

  async function carregarProtocolo() {
    try {
      registros = await protocoloApi.listar();
      renderProtocolo();
    } catch (err: any) {
      console.error('Erro ao carregar protocolo:', err);
      vazio.style.display = 'block';
      vazio.textContent = err.message;
    }
  }

  [busca, filtroDe, filtroAte].forEach(i => i.addEventListener('input', renderProtocolo));
  filtroTipo.addEventListener('change', renderProtocolo);

  // ─── Lembretes ────────────────────────────────────────────────────────────────
  function cartaoLembrete(l: Lembrete, hoje: string): HTMLElement {
    const dias = diasAte(l.data, hoje);
    const estado = l.concluido_em ? ' concluido' : dias < 0 ? ' atrasado' : dias === 0 ? ' hoje' : '';
    const card = criar('div', `lembrete-item${estado}`);
    const data = criar('div', 'lembrete-data');
    data.title = new Date(`${l.data}T12:00:00`).toLocaleDateString('pt-BR', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
    data.append(criar('strong', '', isoParaBr(l.data).slice(0, 5)), criar('span', '', l.concluido_em || l.data.slice(0, 4) !== hoje.slice(0, 4) ? l.data.slice(0, 4) : quandoRelativo(dias)));

    const corpoCard = criar('div', 'lembrete-corpo');
    corpoCard.append(criar('div', 'lembrete-titulo', l.titulo));
    const meta = [
      l.serie ? `${l.equipamento ? `${TIPO_ROTULO[l.equipamento]} ` : ''}${l.serie}` : '',
      `agendado por ${quem(l.criado_por)}`,
      l.concluido_em ? `concluído por ${quem(l.concluido_por)} em ${new Date(l.concluido_em).toLocaleDateString('pt-BR')}` : '',
    ];
    corpoCard.append(criar('div', 'lembrete-meta', meta.filter(Boolean).join(' · ')));
    if (l.observacoes) corpoCard.append(criar('div', 'lembrete-obs', l.observacoes));
    card.append(data, corpoCard);

    if (ctx.podeEditar()) {
      const acoes = criar('div', 'lembrete-acoes');
      if (l.concluido_em) {
        acoes.append(botao('Reabrir', () => acaoLembrete(() => lembretesApi.reabrir(l.id))));
      } else {
        acoes.append(
          botao('Concluir', () => acaoLembrete(() => lembretesApi.concluir(l.id)), 'btn-primary'),
          botao('Editar', () => abrirLembrete(l)),
        );
      }
      acoes.append(botao('Excluir', () => {
        if (confirm(`Excluir o lembrete "${l.titulo}"?`)) acaoLembrete(() => lembretesApi.excluir(l.id));
      }, 'btn-danger-text'));
      card.append(acoes);
    }
    return card;
  }

  /** Contratos que vencem em até 3 meses ou já venceram (prazo indeterminado), agrupados. */
  function cartoesDeContrato(): HTMLElement[] {
    type Grupo = { fim: string, contrato: string, vencido: boolean, qtd: Record<Equipamento, number>, valor: number };
    const grupos = new Map<string, Grupo>();
    for (const e of ctx.equipamentos()) {
      if (e.devolvido) continue;
      const status = fimStatus(e.fim_contrato);
      if (status !== 'em-breve' && status !== 'indeterminado') continue;
      const chave = `${e.fim_contrato}|${e.contrato}`;
      const g = grupos.get(chave) || { fim: e.fim_contrato, contrato: e.contrato, vencido: status === 'indeterminado', qtd: { notebook: 0, celular: 0, monitor: 0 }, valor: 0 };
      g.qtd[e.tipo]++;
      g.valor += e.valor_mensal || 0;
      grupos.set(chave, g);
    }
    return [...grupos.values()].sort((a, b) => a.fim.localeCompare(b.fim)).map(g => {
      const card = criar('div', `lembrete-item contrato${g.vencido ? ' vencido' : ''}`);
      const data = criar('div', 'lembrete-data');
      data.append(criar('strong', '', formatFim(g.fim)), criar('span', '', g.vencido ? 'vencido' : 'vence em breve'));
      const nome = g.contrato === CONTRATO_ESTIMADO ? `${LOCADORA} (proposta não localizada)` : findContract(g.contrato)?.label || g.contrato || 'sem número';
      const corpoCard = criar('div', 'lembrete-corpo');
      corpoCard.append(criar('div', 'lembrete-titulo', `Fim do contrato: ${nome}`));
      const qtd = (Object.keys(g.qtd) as Equipamento[]).filter(t => g.qtd[t]).map(t => `${g.qtd[t]} ${TIPO_PLURAL[t][g.qtd[t] === 1 ? 0 : 1]}`);
      corpoCard.append(criar('div', 'lembrete-meta', [...qtd, `${formatValor(g.valor)}/mês`].join(' · ')));
      corpoCard.append(criar('div', 'lembrete-obs', g.vencido
        ? 'O contrato venceu e segue por prazo indeterminado. Vale decidir entre renovar ou devolver.'
        : 'Vence em até 3 meses. Vale decidir entre renovar ou devolver antes do vencimento.'));
      card.append(data, corpoCard);
      return card;
    });
  }

  function secao(titulo: string, itens: HTMLElement[], classe = ''): HTMLElement {
    const s = criar('section', `lembretes-secao ${classe}`.trim());
    s.append(criar('h3', '', `${titulo} (${itens.length})`), ...itens);
    return s;
  }

  function renderLembretes() {
    const hoje = isoLocal(new Date());
    const abertos = lembretes.filter(l => !l.concluido_em);
    const cartoes = (ls: Lembrete[]) => ls.map(l => cartaoLembrete(l, hoje));
    const secoes: HTMLElement[] = [];
    const atrasados = abertos.filter(l => l.data < hoje);
    const deHoje = abertos.filter(l => l.data === hoje);
    const proximos = abertos.filter(l => l.data > hoje);
    if (atrasados.length) secoes.push(secao('Atrasados', cartoes(atrasados), 'atrasados'));
    if (deHoje.length) secoes.push(secao('Hoje', cartoes(deHoje), 'hoje'));
    if (proximos.length) secoes.push(secao('Próximos', cartoes(proximos)));
    const contratos = cartoesDeContrato();
    if (contratos.length) secoes.push(secao('Fins de contrato', contratos));
    if (mostrarConcluidos.checked) {
      const concluidos = lembretes.filter(l => l.concluido_em).sort((a, b) => (b.concluido_em || '').localeCompare(a.concluido_em || ''));
      secoes.push(secao('Concluídos', cartoes(concluidos)));
    }
    if (!abertos.length) {
      secoes.unshift(criar('div', 'empty-state lembretes-vazio', ctx.podeEditar()
        ? 'Nenhum lembrete em aberto. Use "Novo lembrete" para agendar uma retirada, entrega ou outra tarefa.'
        : 'Nenhum lembrete em aberto.'));
    }
    listaLembretes.replaceChildren(...secoes);
    atualizarBadge();
  }

  function atualizarBadge() {
    const hoje = isoLocal(new Date());
    const n = lembretes.filter(l => !l.concluido_em && l.data <= hoje).length;
    badge.hidden = n === 0;
    badge.textContent = String(n);
    badge.title = `${n} lembrete${n === 1 ? '' : 's'} para hoje ou atrasado${n === 1 ? '' : 's'}`;
  }

  async function carregarLembretes() {
    try {
      lembretes = await lembretesApi.listar();
      renderLembretes();
    } catch (err: any) {
      console.error('Erro ao carregar lembretes:', err);
      listaLembretes.replaceChildren(criar('div', 'empty-state', err.message));
    }
  }

  async function acaoLembrete(fn: () => Promise<unknown>) {
    try {
      await fn();
      await carregarLembretes();
    } catch (err: any) {
      alert(err.message);
    }
  }

  mostrarConcluidos.addEventListener('change', renderLembretes);

  // ─── Formulários ──────────────────────────────────────────────────────────────
  /** Sugestões de série do tipo escolhido (ou de todos, se nenhum tipo foi escolhido). */
  function preencherSeries(tipo: string) {
    series.replaceChildren(...ctx.equipamentos()
      .filter(e => !tipo || e.tipo === tipo)
      .map(e => { const o = criar('option'); o.value = e.serie; o.label = `${TIPO_ROTULO[e.tipo]} · ${e.descricao}`; return o; }));
  }

  /** Ao digitar uma série conhecida sem escolher o tipo, o tipo é preenchido sozinho. */
  function ligarEquipamento(select: HTMLSelectElement, serie: HTMLInputElement) {
    select.addEventListener('change', () => preencherSeries(select.value));
    serie.addEventListener('change', () => {
      const achado = ctx.equipamentos().find(e => e.serie.toLowerCase() === serie.value.trim().toLowerCase());
      if (achado && !select.value) select.value = achado.tipo;
    });
  }

  const registroEquip = el<HTMLSelectElement>('registro-equipamento');
  const registroSerie = el<HTMLInputElement>('registro-serie');
  ligarEquipamento(registroEquip, registroSerie);
  const fecharRegistro = () => { registroModal.style.display = 'none'; registroForm.reset(); };
  el('novo-registro-btn').addEventListener('click', () => {
    registroForm.reset();
    preencherSeries('');
    registroModal.style.display = 'flex';
  });
  el('registro-cancelar').addEventListener('click', fecharRegistro);
  registroModal.addEventListener('click', e => { if (e.target === registroModal) fecharRegistro(); });
  registroForm.addEventListener('submit', async e => {
    e.preventDefault();
    const salvar = registroForm.querySelector('button[type=submit]') as HTMLButtonElement;
    salvar.disabled = true;
    try {
      await protocoloApi.registrar({
        equipamento: (registroEquip.value || null) as Equipamento | null,
        serie: registroSerie.value,
        descricao: el<HTMLTextAreaElement>('registro-descricao').value,
      });
      fecharRegistro();
      await carregarProtocolo();
    } catch (err: any) {
      alert('Erro ao salvar: ' + err.message);
    } finally {
      salvar.disabled = false;
    }
  });

  const lembreteEquip = el<HTMLSelectElement>('lembrete-equipamento');
  const lembreteSerie = el<HTMLInputElement>('lembrete-serie');
  ligarEquipamento(lembreteEquip, lembreteSerie);
  const fecharLembrete = () => { lembreteModal.style.display = 'none'; lembreteForm.reset(); editandoLembrete = null; };
  function abrirLembrete(l?: Lembrete) {
    lembreteForm.reset();
    editandoLembrete = l?.id || null;
    el('lembrete-modal-title').textContent = l ? 'Editar lembrete' : 'Novo lembrete';
    el<HTMLInputElement>('lembrete-titulo').value = l?.titulo || '';
    el<HTMLInputElement>('lembrete-data').value = l?.data || '';
    lembreteEquip.value = l?.equipamento || '';
    lembreteSerie.value = l?.serie || '';
    el<HTMLTextAreaElement>('lembrete-observacoes').value = l?.observacoes || '';
    preencherSeries(lembreteEquip.value);
    lembreteModal.style.display = 'flex';
  }
  el('novo-lembrete-btn').addEventListener('click', () => abrirLembrete());
  el('lembrete-cancelar').addEventListener('click', fecharLembrete);
  lembreteModal.addEventListener('click', e => { if (e.target === lembreteModal) fecharLembrete(); });
  lembreteForm.addEventListener('submit', async e => {
    e.preventDefault();
    const salvar = lembreteForm.querySelector('button[type=submit]') as HTMLButtonElement;
    salvar.disabled = true;
    try {
      await lembretesApi.salvar({
        ...(editandoLembrete ? { id: editandoLembrete } : {}),
        titulo: el<HTMLInputElement>('lembrete-titulo').value,
        data: el<HTMLInputElement>('lembrete-data').value,
        equipamento: (lembreteEquip.value || null) as Equipamento | null,
        serie: lembreteSerie.value,
        observacoes: el<HTMLTextAreaElement>('lembrete-observacoes').value,
      });
      fecharLembrete();
      await carregarLembretes();
    } catch (err: any) {
      alert('Erro ao salvar: ' + err.message);
    } finally {
      salvar.disabled = false;
    }
  });

  return {
    /** Depois do login: esconde o que o nível não permite e carrega lembretes e protocolo. */
    carregar() {
      const display = ctx.podeEditar() ? '' : 'none';
      el('novo-registro-btn').style.display = display;
      el('novo-lembrete-btn').style.display = display;
      carregarLembretes();
      carregarProtocolo();
    },
    abrirProtocolo: carregarProtocolo,
    abrirLembretes: carregarLembretes,
    /** Exporta para o Excel os registros que passam pelos filtros da tela. */
    exportar() {
      exportProtocolo(filtrados().map(r => {
        const { resumo, detalhes } = resumirRegistro(r);
        return {
          quando: quandoRegistro(r),
          autor: r.autor,
          tipo: tipoDoRegistro(r)[0],
          equipamento: r.equipamento ? TIPO_ROTULO[r.equipamento] : '',
          serie: r.serie || '',
          resumo,
          detalhes: detalhes.join('\n'),
        };
      }));
    },
  };
}
