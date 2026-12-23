// ─── Arrastar equipamento para mudar a situação ─────────────────────────────────
// Na tabela de notebooks, celulares ou monitores: no celular, tocar e segurar a linha
// e arrastar; no computador, clicar e arrastar. Os cards de situação (Estoque, Defeito,
// Perdido...) e a aba Devolvidos viram alvos. Soltar num alvo chama a mesma ação do
// menu "⋮" da linha, com a mesma confirmação; soltar fora não muda nada.

export interface AlvoDeArraste {
  el: HTMLElement;
  /** Ação ao soltar; a mesma do menu da linha. */
  acao: (id: string) => void;
  /** false quando o equipamento já está nessa situação (o alvo fica apagado). */
  aceita?: (id: string) => boolean;
}

export interface TabelaArrastavel {
  corpo: HTMLElement;                    // <tbody>; as linhas têm data-id
  rotulo: (id: string) => { titulo: string, detalhe: string } | null; // null = linha não arrasta
  alvos: () => AlvoDeArraste[];
  podeEditar: () => boolean;
}

const SEGURAR_MS = 380;       // toque e segure
const TOLERANCIA_TOQUE = 10;  // px que o dedo pode tremer antes de virar rolagem
const DISTANCIA_MOUSE = 6;    // px de movimento com o botão apertado para começar
const BORDA_ROLAGEM = 90;     // px perto da borda da tela que rolam a página
const IGNORAR = 'button, a, input, select, textarea, label, .actions-wrapper, .row-select';

export function tornarArrastavel(t: TabelaArrastavel) {
  let pendente: { id: string, linha: HTMLElement, x: number, y: number, toque: boolean, timer?: number } | null = null;
  let arraste: {
    id: string, linha: HTMLElement, fantasma: HTMLElement, aviso: HTMLElement,
    alvos: AlvoDeArraste[], sobre: AlvoDeArraste | null, x: number, y: number, rolagem: number, toque: boolean,
  } | null = null;
  let engolirClique = false;

  function linhaDoEvento(e: Event): { id: string, linha: HTMLElement } | null {
    const alvo = e.target as HTMLElement;
    if (alvo.closest(IGNORAR)) return null;
    const linha = alvo.closest<HTMLElement>('tr[data-id]');
    if (!linha || !t.corpo.contains(linha) || !t.podeEditar()) return null;
    const id = linha.dataset.id!;
    return t.rotulo(id) ? { id, linha } : null;
  }

  function comecar(id: string, linha: HTMLElement, x: number, y: number, toque: boolean) {
    pendente = null;
    const r = t.rotulo(id)!;
    const alvos = t.alvos().filter(a => a.el.offsetParent !== null);

    const fantasma = document.createElement('div');
    fantasma.className = 'arraste-fantasma';
    const titulo = document.createElement('strong');
    titulo.textContent = r.titulo;
    const detalhe = document.createElement('span');
    detalhe.textContent = r.detalhe;
    fantasma.append(titulo, detalhe);

    const aviso = document.createElement('div');
    aviso.className = 'arraste-aviso';
    aviso.textContent = 'Solte num card para mudar a situação';
    document.body.append(fantasma, aviso);

    for (const a of alvos) a.el.classList.add(a.aceita?.(id) === false ? 'arraste-alvo-mesmo' : 'arraste-alvo');
    linha.classList.add('arraste-origem');
    document.body.classList.add('arrastando');
    if (toque) navigator.vibrate?.(15);

    arraste = { id, linha, fantasma, aviso, alvos, sobre: null, x, y, rolagem: 0, toque };
    mover(x, y);
    rolarSePerto();
  }

  function mover(x: number, y: number) {
    if (!arraste) return;
    arraste.x = x;
    arraste.y = y;
    // No toque o cartão fica acima do dedo, para não ser coberto; sempre dentro da tela
    const { offsetWidth: w, offsetHeight: h } = arraste.fantasma;
    const fx = arraste.toque ? x - w / 2 : x + 14;
    const fy = arraste.toque ? y - h - 28 : y + 14;
    arraste.fantasma.style.transform = `translate(${Math.max(8, Math.min(fx, innerWidth - w - 8))}px, ${Math.max(8, Math.min(fy, innerHeight - h - 8))}px)`;
    const sob = document.elementFromPoint(x, y) as HTMLElement | null;
    const alvo = sob ? arraste.alvos.find(a => a.el.contains(sob) && a.aceita?.(arraste!.id) !== false) ?? null : null;
    if (alvo !== arraste.sobre) {
      arraste.sobre?.el.classList.remove('arraste-sobre');
      alvo?.el.classList.add('arraste-sobre');
      arraste.sobre = alvo;
      arraste.fantasma.classList.toggle('sobre-alvo', !!alvo);
    }
  }

  // Os cards ficam acima da tabela: perto da borda, a página rola sozinha
  function rolarSePerto() {
    if (!arraste) return;
    const { y } = arraste;
    const passo = y < BORDA_ROLAGEM ? -Math.ceil((BORDA_ROLAGEM - y) / 6)
      : y > innerHeight - BORDA_ROLAGEM ? Math.ceil((y - innerHeight + BORDA_ROLAGEM) / 6) : 0;
    if (passo) { scrollBy(0, passo); mover(arraste.x, arraste.y); }
    arraste.rolagem = requestAnimationFrame(rolarSePerto);
  }

  function terminar(soltou: boolean) {
    if (pendente?.timer) clearTimeout(pendente.timer);
    pendente = null;
    if (!arraste) return;
    const { id, linha, fantasma, aviso, alvos, sobre, rolagem } = arraste;
    arraste = null;
    cancelAnimationFrame(rolagem);
    fantasma.remove();
    aviso.remove();
    linha.classList.remove('arraste-origem');
    document.body.classList.remove('arrastando');
    for (const a of alvos) a.el.classList.remove('arraste-alvo', 'arraste-alvo-mesmo', 'arraste-sobre');
    engolirClique = true; // o clique que vem depois de soltar não abre a edição da linha
    setTimeout(() => { engolirClique = false; }, 0);
    if (soltou && sobre) sobre.acao(id);
  }

  // ─── Mouse ────────────────────────────────────────────────────────────────────
  t.corpo.addEventListener('mousedown', e => {
    if (e.button !== 0) return;
    const l = linhaDoEvento(e);
    if (l) pendente = { ...l, x: e.clientX, y: e.clientY, toque: false };
  });
  document.addEventListener('mousemove', e => {
    if (arraste) { e.preventDefault(); mover(e.clientX, e.clientY); return; }
    if (pendente && !pendente.toque && Math.hypot(e.clientX - pendente.x, e.clientY - pendente.y) > DISTANCIA_MOUSE) {
      getSelection()?.removeAllRanges();
      comecar(pendente.id, pendente.linha, e.clientX, e.clientY, false);
    }
  });
  document.addEventListener('mouseup', () => terminar(true));

  // ─── Toque: segurar para pegar; mexer antes disso é rolagem normal ──────────────
  t.corpo.addEventListener('touchstart', e => {
    if (e.touches.length !== 1) return;
    const l = linhaDoEvento(e);
    if (!l) return;
    const { clientX: x, clientY: y } = e.touches[0];
    pendente = { ...l, x, y, toque: true };
    pendente.timer = window.setTimeout(() => { if (pendente) comecar(l.id, l.linha, pendente.x, pendente.y, true); }, SEGURAR_MS);
  }, { passive: true });
  document.addEventListener('touchmove', e => {
    const p = e.touches[0];
    if (arraste) { e.preventDefault(); mover(p.clientX, p.clientY); return; }
    if (pendente?.toque && Math.hypot(p.clientX - pendente.x, p.clientY - pendente.y) > TOLERANCIA_TOQUE) terminar(false);
  }, { passive: false });
  document.addEventListener('touchend', e => { if (arraste) e.preventDefault(); terminar(true); });
  document.addEventListener('touchcancel', () => terminar(false));

  // Segurar o dedo abre o menu do navegador; durante o arraste ele fica de fora
  t.corpo.addEventListener('contextmenu', e => { if (arraste || pendente?.toque) e.preventDefault(); });
  t.corpo.addEventListener('click', e => { if (engolirClique) { e.stopPropagation(); e.preventDefault(); } }, true);
  document.addEventListener('keydown', e => { if (e.key === 'Escape' && arraste) terminar(false); });
}
