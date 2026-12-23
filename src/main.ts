import { parseExcel, exportToExcel, exportCelulares, exportMonitores } from './excel';
import type { Notebook } from './excel';
import { db } from './services/database';
import { auth } from './services/auth';
import type { UserRole } from './services/auth';
import { MODO_GOOGLE } from './services/api';
import { fetchCelulares, saveCelulares } from './services/celulares';
import type { Celular } from './services/celulares';
import { fetchMonitores, saveMonitores } from './services/monitores';
import type { Monitor } from './services/monitores';
import { shortModel } from './modelo';
import { initProtocolo } from './protocolo';
import { initDocumentos } from './documentos';
import { tornarArrastavel, type AlvoDeArraste } from './arrastar';
import { fetchCatalogo } from './services/catalogo';
import { CONTRATOS, FORA_DO_CONTRATO, CONTRATO_ESTIMADO, findContract, lookupBySerial, formatFim, formatInicio, formatValor, fimStatus, type ContractFields } from './contratos';
import { EMPRESA, LOCADORA } from './marca';

// ─── SECURITY CONFIG ───────────────────────────────────────────────────────────
const ALLOWED_SORT_COLUMNS = ['serial', 'model', 'user', 'area', 'delivery_date', 'return_date', 'valor_mensal', 'contrato', 'fim_contrato', 'situacao'];
const MAX_FILE_SIZE_MB = 5;

// ─── STATE ─────────────────────────────────────────────────────────────────────
let inventory: Notebook[] = [];
let filteredInventory: Notebook[] = [];
let selectedIds: Set<string> = new Set();
let editingId: string | null = null;
let currentUserEmail: string = '';
let currentUserRole: 'viewer' | 'editor' | 'admin' = 'viewer';

// ─── STATE — Celulares ──────────────────────────────────────────────────────────
let celulares: Celular[] = [];
let editingCelularId: string | null = null;

// ─── STATE — Monitores ──────────────────────────────────────────────────────────
let monitores: Monitor[] = [];
let editingMonitorId: string | null = null;

// ─── ROLE HELPERS ──────────────────────────────────────────────────────────────
const canEdit  = () => currentUserRole === 'editor' || currentUserRole === 'admin';
const isAdmin  = () => currentUserRole === 'admin';

// ─── DOM — Auth ────────────────────────────────────────────────────────────────
const loginOverlay = document.getElementById('login-overlay') as HTMLElement;
const loginForm    = document.getElementById('login-form')    as HTMLFormElement;
const loginEmail   = document.getElementById('login-email')   as HTMLInputElement;
const loginPass    = document.getElementById('login-pass')    as HTMLInputElement;
const loginError   = document.getElementById('login-error')   as HTMLElement;
const mainApp      = document.getElementById('main-app')      as HTMLElement;

// ─── DOM — Header ───────────────────────────────────────────────────────────────
const uploadTrigger    = document.getElementById('upload-trigger')    as HTMLButtonElement;
const excelUpload      = document.getElementById('excel-upload')      as HTMLInputElement;
const addBtn           = document.getElementById('add-btn')           as HTMLButtonElement;
const exportBtn        = document.getElementById('export-btn')        as HTMLButtonElement;
const logoutBtn        = document.getElementById('logout-btn')        as HTMLButtonElement;
const headerMenuTrigger= document.getElementById('header-menu-trigger') as HTMLButtonElement;
const headerMenu       = document.getElementById('header-menu')       as HTMLElement;
const searchInput      = document.getElementById('search-input')      as HTMLInputElement;

// ─── DOM — Table ───────────────────────────────────────────────────────────────
const inventoryBody = document.getElementById('inventory-body') as HTMLElement;
const emptyMessage  = document.getElementById('empty-message')  as HTMLElement;
const actionDropdownsRoot = document.getElementById('action-dropdowns-root-notebooks') as HTMLElement;

// ─── DOM — Stats ───────────────────────────────────────────────────────────────
const totalCount   = document.getElementById('total-count')   as HTMLElement;
const stockCount   = document.getElementById('stock-count')   as HTMLElement;
const useCount     = document.getElementById('use-count')     as HTMLElement;
const trainingCount= document.getElementById('training-count') as HTMLElement;
const brokenCount  = document.getElementById('broken-count')  as HTMLElement;
const contractCount= document.getElementById('contract-count') as HTMLElement;
const contractValue= document.getElementById('contract-value') as HTMLElement;
const lostCount    = document.getElementById('lost-count')    as HTMLElement;

// ─── DOM — Bulk ────────────────────────────────────────────────────────────────
const bulkBar          = document.getElementById('bulk-bar')       as HTMLElement;
const selectedCountText= document.getElementById('selected-count') as HTMLElement;
const selectAllCheckbox= document.getElementById('select-all')     as HTMLInputElement;
const bulkCancelBtn    = document.getElementById('bulk-cancel')    as HTMLButtonElement;

// ─── DOM — Modals ──────────────────────────────────────────────────────────────
const modalContainer   = document.getElementById('modal-container')  as HTMLElement;
const modalTitle       = modalContainer.querySelector('h2')           as HTMLHeadingElement;
const addForm          = document.getElementById('add-form')          as HTMLFormElement;
const formStatus       = document.getElementById('form-status')       as HTMLSelectElement;
const formUserGroup    = (document.getElementById('form-user')  as HTMLInputElement).closest('.form-group') as HTMLElement;
const formCargoGroup   = (document.getElementById('form-cargo') as HTMLInputElement).closest('.form-group') as HTMLElement;
const closeModal       = document.getElementById('close-modal')       as HTMLButtonElement;
const historyModal     = document.getElementById('history-modal')     as HTMLElement;
const historyTimeline  = document.getElementById('history-timeline')  as HTMLElement;
const historySerialTitle = document.getElementById('history-serial-title') as HTMLElement;
const closeHistory     = document.getElementById('close-history')     as HTMLButtonElement;
const closeHistoryBtn  = document.getElementById('close-history-btn')  as HTMLButtonElement;
const settingsBtn      = document.getElementById('settings-btn')      as HTMLButtonElement;
const reverseBtn       = document.getElementById('reverse-btn')       as HTMLButtonElement;
const reverseModal     = document.getElementById('reverse-modal')     as HTMLElement;
const reverseForm      = document.getElementById('reverse-form')      as HTMLFormElement;
const closeReverse     = document.getElementById('close-reverse')     as HTMLButtonElement;
const reverseCount     = document.getElementById('reverse-count')     as HTMLElement;
const settingsModal    = document.getElementById('settings-modal')    as HTMLElement;
const changePassModal  = document.getElementById('change-pass-modal')  as HTMLElement;
const changePassForm   = document.getElementById('change-pass-form')   as HTMLFormElement;
const closeChangePass  = document.getElementById('close-change-pass')  as HTMLElement;
const btnChangePass    = document.getElementById('btn-change-pass')    as HTMLElement;
const closeSettings    = document.getElementById('close-settings')    as HTMLButtonElement;
const resetSystemBtn   = document.getElementById('reset-system')      as HTMLButtonElement;
const btnShowAddUser   = document.getElementById('btn-show-add-user') as HTMLButtonElement;
const addUserFormContainer = document.getElementById('add-user-form-container') as HTMLElement;
const addUserForm      = document.getElementById('add-user-form')     as HTMLFormElement;
const btnShowInvite    = document.getElementById('btn-show-invite')   as HTMLButtonElement;
const inviteFormContainer = document.getElementById('invite-form-container') as HTMLElement;
const inviteForm       = document.getElementById('invite-form')       as HTMLFormElement;
const inviteResult     = document.getElementById('invite-result')     as HTMLElement;
const inviteLinkInput  = document.getElementById('invite-link')       as HTMLInputElement;
const btnCopyInvite    = document.getElementById('btn-copy-invite')   as HTMLButtonElement;
const inviteOverlay    = document.getElementById('invite-overlay')    as HTMLElement;
const acceptInviteForm = document.getElementById('accept-invite-form') as HTMLFormElement;
const acceptInviteMsg  = document.getElementById('accept-invite-msg') as HTMLElement;
const passwordModal    = document.getElementById('password-modal')    as HTMLElement;
const passwordConfirmInput = document.getElementById('confirm-password-input') as HTMLInputElement;
const btnConfirmReset  = document.getElementById('btn-confirm-reset') as HTMLButtonElement;
const btnCancelReset   = document.getElementById('btn-cancel-reset')  as HTMLButtonElement;

// ─── DOM — Celulares ────────────────────────────────────────────────────────────
const addCelularBtn      = document.getElementById('add-celular-btn')      as HTMLButtonElement;
const celularModal       = document.getElementById('celular-modal')        as HTMLElement;
const celularFormStatus  = document.getElementById('celular-form-status')  as HTMLSelectElement;
const celularFormUserGroup = (document.getElementById('celular-form-user') as HTMLInputElement).closest('.form-group') as HTMLElement;
const celularModalTitle  = document.getElementById('celular-modal-title')  as HTMLElement;
const celularForm        = document.getElementById('celular-form')         as HTMLFormElement;
const celularCloseModal  = document.getElementById('celular-close-modal')  as HTMLButtonElement;
const celularesBody      = document.getElementById('celulares-body')       as HTMLElement;
const celularActionDropdownsRoot = document.getElementById('action-dropdowns-root-celulares') as HTMLElement;
const celularesEmpty     = document.getElementById('celulares-empty')      as HTMLElement;
const celularTotalCount  = document.getElementById('celular-total-count')  as HTMLElement;
const celularAtivosCount = document.getElementById('celular-ativos-count') as HTMLElement;
const celularContratoCount = document.getElementById('celular-contrato-count') as HTMLElement;
const celularContratoValue = document.getElementById('celular-contrato-value') as HTMLElement;
const devolvidosBody     = document.getElementById('devolvidos-body')       as HTMLElement;
const devolvidosEmpty    = document.getElementById('devolvidos-empty')      as HTMLElement;
const devolvidosSearch   = document.getElementById('devolvidos-search-input') as HTMLInputElement;
const celularEstoqueCount = document.getElementById('celular-estoque-count') as HTMLElement;
const celularDefeitoCount = document.getElementById('celular-defeito-count') as HTMLElement;
const celularPerdidosCount = document.getElementById('celular-perdidos-count') as HTMLElement;

// ─── DOM — Monitores ────────────────────────────────────────────────────────────
const addMonitorBtn      = document.getElementById('add-monitor-btn')      as HTMLButtonElement;
const monitorModal       = document.getElementById('monitor-modal')        as HTMLElement;
const monitorModalTitle  = document.getElementById('monitor-modal-title')  as HTMLElement;
const monitorForm        = document.getElementById('monitor-form')         as HTMLFormElement;
const monitorCloseModal  = document.getElementById('monitor-close-modal')  as HTMLButtonElement;
const monitoresBody      = document.getElementById('monitores-body')       as HTMLElement;
const monitorActionDropdownsRoot = document.getElementById('action-dropdowns-root-monitores') as HTMLElement;
const monitoresEmpty     = document.getElementById('monitores-empty')      as HTMLElement;
const monitorTotalCount  = document.getElementById('monitor-total-count')  as HTMLElement;
const monitorAtivosCount = document.getElementById('monitor-ativos-count') as HTMLElement;
const monitorEstoqueCount = document.getElementById('monitor-estoque-count') as HTMLElement;
const monitorDefeitoCount = document.getElementById('monitor-defeito-count') as HTMLElement;
const monitorPerdidosCount = document.getElementById('monitor-perdidos-count') as HTMLElement;
const monitorSearchInput = document.getElementById('monitor-search-input') as HTMLInputElement;
const notebookFimFilter  = document.getElementById('notebook-fim-filter')  as HTMLSelectElement;
const celularFimFilter   = document.getElementById('celular-fim-filter')   as HTMLSelectElement;
const monitorFimFilter   = document.getElementById('monitor-fim-filter')   as HTMLSelectElement;
const celularSearchInput = document.getElementById('celular-search-input') as HTMLInputElement;

// ─── DOM — Role Management ─────────────────────────────────────────────────────
const roleManagementSection = document.getElementById('role-management-section') as HTMLElement;
const roleForm              = document.getElementById('role-form')                as HTMLFormElement;

// ─── DOM — Redefinir Senha ─────────────────────────────────────────────────────
const resetPassSection  = document.getElementById('reset-pass-section')  as HTMLElement;
const resetPassForm     = document.getElementById('reset-pass-form')     as HTMLFormElement;
const resetPassResult   = document.getElementById('reset-pass-result')   as HTMLElement;
const resetPassLink     = document.getElementById('reset-pass-link')     as HTMLInputElement;
const btnCopyResetPass  = document.getElementById('btn-copy-reset-pass') as HTMLButtonElement;

// ─── HELPERS ───────────────────────────────────────────────────────────────────
function setLoading(btn: HTMLButtonElement, loading: boolean, label: string) {
  btn.disabled = loading;
  btn.textContent = loading ? 'Aguarde...' : label;
}
function today(): string { return new Date().toLocaleDateString('pt-BR'); }

// ─── CONTRATOS (campos e colunas comuns a notebooks, celulares e monitores) ─────
// prefix = prefixo dos ids no formulário: 'form', 'celular-form' ou 'monitor-form'
function contractInputs(prefix: string) {
  return {
    select: document.getElementById(`${prefix}-contrato`) as HTMLSelectElement,
    valor:  document.getElementById(`${prefix}-valor`)    as HTMLInputElement,
    inicio: document.getElementById(`${prefix}-inicio`)   as HTMLInputElement,
    fim:    document.getElementById(`${prefix}-fim`)      as HTMLInputElement,
  };
}

function syncContractInputsEnabled(prefix: string) {
  const { select, valor, inicio, fim } = contractInputs(prefix);
  const fora = select.value === '';
  valor.disabled = fora;
  inicio.disabled = fora;
  fim.disabled = fora;
  if (fora) { valor.value = ''; inicio.value = ''; fim.value = ''; }
}

function fillContractInputs(prefix: string, item: Partial<ContractFields> | null) {
  const { select, valor, inicio, fim } = contractInputs(prefix);
  const id = item?.contrato || '';
  // Contrato gravado que não está no catálogo: mostra mesmo assim
  if (id && !findContract(id)) select.add(new Option(id, id));
  select.value = id;
  valor.value = item?.valor_mensal != null ? String(item.valor_mensal) : '';
  inicio.value = item?.inicio_contrato || '';
  fim.value = item?.fim_contrato && item.fim_contrato !== FORA_DO_CONTRATO ? item.fim_contrato : '';
  syncContractInputsEnabled(prefix);
}

function readContractInputs(prefix: string): ContractFields {
  const { select, valor, inicio, fim } = contractInputs(prefix);
  if (!select.value) return { contrato: '', valor_mensal: null, inicio_contrato: '', fim_contrato: FORA_DO_CONTRATO };
  const num = parseFloat(valor.value);
  return { contrato: select.value, valor_mensal: Number.isFinite(num) ? num : null, inicio_contrato: inicio.value, fim_contrato: fim.value };
}

/** Opções do select: "Fora do contrato" + contratos do catálogo (carregado após o login). */
function populateContractSelect(select: HTMLSelectElement) {
  select.innerHTML = '';
  select.add(new Option('Fora do contrato', ''));
  CONTRATOS.forEach(c => select.add(new Option(c.label, c.id)));
}

async function loadContractCatalog() {
  try {
    await fetchCatalogo();
  } catch (err) {
    console.error('Erro ao carregar catálogo de contratos:', err);
  }
  ['form', 'celular-form', 'monitor-form'].forEach(prefix => populateContractSelect(contractInputs(prefix).select));
}

/** Liga o select de contrato e o preenchimento automático pela série. */
function setupContractInputs(prefix: string, serialInput: HTMLInputElement) {
  const { select, valor, inicio, fim } = contractInputs(prefix);
  populateContractSelect(select);
  select.addEventListener('change', () => {
    syncContractInputsEnabled(prefix);
    const c = findContract(select.value);
    if (!c) return;
    const bySerial = lookupBySerial(serialInput.value);
    const valorPadrao = bySerial?.contrato === c.id ? bySerial.valor_mensal : c.valor;
    if (valorPadrao != null) valor.value = String(valorPadrao);
    // Sugere a assinatura; se a máquina foi instalada depois, ajuste para a data de instalação
    if (c.inicio && !inicio.value) inicio.value = c.inicio;
    if (c.fim) fim.value = c.fim;
  });
  serialInput.addEventListener('change', () => {
    const found = lookupBySerial(serialInput.value);
    if (found) fillContractInputs(prefix, found);
  });
}

function contractChanges(oldItem: Partial<ContractFields>, newItem: ContractFields): string[] {
  const changes: string[] = [];
  if ((oldItem.contrato || '') !== newItem.contrato) changes.push(`Contrato: ${oldItem.contrato || 'fora'} ➔ ${newItem.contrato || 'fora'}`);
  if ((oldItem.valor_mensal ?? null) !== newItem.valor_mensal) changes.push(`Valor mensal: ${formatValor(oldItem.valor_mensal)} ➔ ${formatValor(newItem.valor_mensal)}`);
  if ((oldItem.inicio_contrato || '') !== (newItem.inicio_contrato || '')) changes.push(`Início do contrato: ${formatInicio(oldItem.inicio_contrato)} ➔ ${formatInicio(newItem.inicio_contrato)}`);
  if ((oldItem.fim_contrato || '') !== newItem.fim_contrato) changes.push(`Fim do contrato: ${formatFim(oldItem.fim_contrato || '')} ➔ ${formatFim(newItem.fim_contrato)}`);
  return changes;
}

// ─── ORDENAR / FILTRAR (comum às três tabelas) ──────────────────────────────────
type SortState = { column: string, direction: 'asc' | 'desc' };
type SortKey = string | number | null;

/** Vazios (null) ficam sempre no fim, em qualquer direção. */
function compareSortKeys(a: SortKey, b: SortKey, direction: SortState['direction']): number {
  if (a === b) return 0;
  if (a === null) return 1;
  if (b === null) return -1;
  const r = typeof a === 'number' && typeof b === 'number'
    ? a - b
    : String(a).localeCompare(String(b), 'pt-BR', { numeric: true, sensitivity: 'base' });
  return direction === 'asc' ? r : -r;
}

function sortBy<T>(list: T[], state: SortState, key: (item: T, column: string) => SortKey): T[] {
  return [...list].sort((x, y) => compareSortKeys(key(x, state.column), key(y, state.column), state.direction));
}

/** Mês de fim ('AAAA-MM'); "fora do contrato" e sem data vão para o fim. */
/** Nome curto do contrato para a coluna "Contrato" (o nome completo vai na dica). */
function contractName(item: Partial<ContractFields>): string {
  if (!item.contrato) return '-';
  if (item.contrato === CONTRATO_ESTIMADO) return `${LOCADORA} · estimado`;
  return findContract(item.contrato)?.label || item.contrato;
}

function fimSortKey(item: Partial<ContractFields>): SortKey {
  const fim = item.fim_contrato || '';
  return /^\d{4}-\d{2}$/.test(fim) ? fim : null;
}

function textSortKey(value: string | undefined): SortKey {
  return value && value !== '-' ? value : null;
}

/** Liga os cabeçalhos .sortable e marca a coluna ativa com ↑/↓. */
function bindSortHeaders(thead: HTMLElement, state: SortState, onChange: () => void) {
  thead.querySelectorAll<HTMLElement>('.sortable').forEach(th => {
    const active = th.dataset.sort === state.column;
    th.classList.toggle('sort-asc', active && state.direction === 'asc');
    th.classList.toggle('sort-desc', active && state.direction === 'desc');
    th.onclick = () => {
      if (state.column === th.dataset.sort) state.direction = state.direction === 'asc' ? 'desc' : 'asc';
      else { state.column = th.dataset.sort!; state.direction = 'asc'; }
      onChange();
    };
  });
}

// Filtro "Fim do contrato": pela situação do vencimento ou por um mês ('m:AAAA-MM')
function matchesFimFilter(item: Partial<ContractFields>, filter: string): boolean {
  if (!filter || filter === 'all') return true;
  if (filter === 'estimado') return item.contrato === CONTRATO_ESTIMADO;
  if (filter.startsWith('m:')) return item.fim_contrato === filter.slice(2);
  return fimStatus(item.fim_contrato || '') === filter;
}

/** Monta as opções com os meses que existem nos itens, mantendo a escolha atual. */
function fillFimFilter(select: HTMLSelectElement, items: Partial<ContractFields>[]) {
  const months = [...new Set(items.map(i => i.fim_contrato || '').filter(f => /^\d{4}-\d{2}$/.test(f)))].sort();
  const signature = months.join(',');
  if (select.options.length && select.dataset.months === signature) return;
  const current = select.value || 'all';
  select.dataset.months = signature;
  select.innerHTML = '';
  ([
    ['all', 'Fim do contrato: todos'],
    ['em-breve', 'Vence em até 3 meses'],
    ['indeterminado', 'Prazo vencido (indeterminado)'],
    ['vigente', 'Vigente'],
    ['estimado', 'Valor/fim estimados'],
    ['fora', 'Fora do contrato'],
  ] as const).forEach(([value, label]) => select.add(new Option(label, value)));
  if (months.length) {
    const group = document.createElement('optgroup');
    group.label = 'Por mês';
    months.forEach(m => group.appendChild(new Option(formatFim(m), `m:${m}`)));
    select.appendChild(group);
  }
  select.value = [...select.options].some(o => o.value === current) ? current : 'all';
}

/** Modelo em versão curta ("ThinkBook 14 i5"); o nome completo aparece ao passar o mouse. */
function modelCell(model: string): HTMLTableCellElement {
  const td = document.createElement('td');
  td.textContent = shortModel(model || '-');
  td.style.whiteSpace = 'nowrap';
  if (model && td.textContent !== model) td.title = model;
  return td;
}

/** Células "Valor/mês", "Contrato" e "Fim do contrato" da tabela. */
function contractCells(item: Partial<ContractFields>): [HTMLTableCellElement, HTMLTableCellElement, HTMLTableCellElement] {
  const tdValor = document.createElement('td');
  tdValor.className = 'col-center';
  tdValor.textContent = formatValor(item.valor_mensal);
  tdValor.style.whiteSpace = 'nowrap';

  const tdContrato = document.createElement('td');
  tdContrato.textContent = contractName(item);
  if (item.contrato) tdContrato.title = findContract(item.contrato)?.label || item.contrato;

  const tdFim = document.createElement('td');
  tdFim.className = 'col-center';
  tdFim.style.whiteSpace = 'nowrap';
  const fim = item.fim_contrato || '';
  const status = fimStatus(fim);
  tdFim.textContent = formatFim(fim);
  if (item.contrato) tdFim.title = findContract(item.contrato)?.label || item.contrato;
  if (item.contrato === CONTRATO_ESTIMADO) {
    const est = document.createElement('span');
    est.className = 'contract-tag contract-estimado';
    est.textContent = 'estimado';
    est.title = 'Proposta não localizada: valor pelo modelo equivalente no contrato e fim = instalação + 36 meses.';
    tdValor.append(' ', est);
  }
  if (status === 'fora') tdFim.classList.add('contract-fora');
  else if (status === 'em-breve' || status === 'indeterminado') {
    const tag = document.createElement('span');
    tag.className = `contract-tag contract-${status}`;
    tag.textContent = status === 'em-breve' ? 'vence em breve' : 'indeterminado';
    tag.title = status === 'em-breve'
      ? 'Vence em até 3 meses. Sem manifestação, a locação segue por prazo indeterminado.'
      : 'Prazo original encerrado. Sem renovação formal, segue por prazo indeterminado (rescisão com aviso de 30 dias).';
    tdFim.append(' ', tag);
  }
  if (item.inicio_contrato && status !== 'fora') {
    const desde = document.createElement('span');
    desde.className = 'contract-inicio';
    desde.textContent = `desde ${formatInicio(item.inicio_contrato)}`;
    desde.title = 'Início do contrato: assinatura ou instalação da máquina, o que vier depois';
    tdFim.append(desde);
  }
  return [tdValor, tdContrato, tdFim];
}

/** Linha de resumo acima de cada tabela. Itens devolvidos não entram na soma. */
function renderContractSummary(elementId: string, items: Partial<ContractFields>[]) {
  const el = document.getElementById(elementId);
  if (!el) return;
  const noContrato = items.filter(i => i.contrato);
  const total = noContrato.reduce((sum, i) => sum + (i.valor_mensal || 0), 0);
  const fora = items.filter(i => i.fim_contrato === FORA_DO_CONTRATO).length;
  const emBreve = noContrato.filter(i => fimStatus(i.fim_contrato || '') === 'em-breve').length;
  const estimados = noContrato.filter(i => i.contrato === CONTRATO_ESTIMADO).length;
  const parts = [
    `<strong>${formatValor(total)}/mês</strong> em ${noContrato.length} ${noContrato.length === 1 ? 'item' : 'itens'} no contrato ${LOCADORA}`,
    `${fora} fora do contrato`,
  ];
  if (estimados) parts.push(`${estimados} com valor/fim estimados`);
  if (emBreve) parts.push(`<span class="contract-em-breve">${emBreve} vencem em até 3 meses</span>`);
  el.innerHTML = parts.join(' · ') + ' <span class="contract-summary-note">(valores de assinatura, sem IPCA; devolvidos não somam)</span>';
}

// Menu de ações (⋮) usa position: fixed para não ser cortado pelo scroll interno
// da tabela — aqui calculamos se ele abre para baixo ou para cima, conforme o espaço.
function positionActionsDropdown(trigger: HTMLElement, dropdown: HTMLElement) {
  const rect = trigger.getBoundingClientRect();
  const dropdownHeight = dropdown.offsetHeight;
  const spaceBelow = window.innerHeight - rect.bottom;
  const openUpward = spaceBelow < dropdownHeight + 12;

  dropdown.style.left = 'auto';
  dropdown.style.right = `${window.innerWidth - rect.right}px`;
  if (openUpward) {
    dropdown.style.top = 'auto';
    dropdown.style.bottom = `${window.innerHeight - rect.top + 6}px`;
  } else {
    dropdown.style.bottom = 'auto';
    dropdown.style.top = `${rect.bottom + 6}px`;
  }
}
function closeAllActionDropdowns() {
  document.querySelectorAll('.actions-dropdown.show').forEach(d => d.classList.remove('show'));
}
// Ao rolar a tabela (ou a página) com um menu aberto, fecha em vez de deixá-lo "flutuando" desalinhado
window.addEventListener('scroll', closeAllActionDropdowns, true);

// ─── PERSISTENCE ───────────────────────────────────────────────────────────────
async function loadFromStorage() {
  try {
    inventory = await db.getInventory();
    applyFiltersAndSort();
  } catch (err) {
    console.error('Erro ao carregar dados:', err);
  }
}

async function syncItem(item: Notebook): Promise<boolean> {
  try {
    await db.upsertItem(item);
    return true;
  } catch (err: any) {
    alert('Erro ao salvar: ' + err.message);
    return false;
  }
}

// ─── AUTH ──────────────────────────────────────────────────────────────────────
async function checkLogin() {
  const loadingScreen = document.getElementById('initial-loading');
  const hideLoadingScreen = () => {
    if (!loadingScreen) return;
    loadingScreen.style.opacity = '0';
    setTimeout(() => loadingScreen.remove(), 400); // Remove suavemente
  };

  // Convite (?convite=) e redefinição de senha (?redefinir=) usam a mesma tela e o mesmo token
  const linkParams = new URLSearchParams(window.location.search);
  const inviteToken = linkParams.get('convite') || linkParams.get('redefinir');
  if (inviteToken) {
    if (linkParams.has('redefinir')) {
      (document.getElementById('accept-invite-title') as HTMLElement).textContent = 'Redefinir senha';
      (document.getElementById('accept-invite-text') as HTMLElement).textContent = `Defina uma nova senha para o Portal ${EMPRESA}.`;
      (acceptInviteForm.querySelector('button[type=submit]') as HTMLButtonElement).textContent = 'Salvar Nova Senha';
    }
    inviteOverlay.style.display = 'flex';
    mainApp.style.display = 'none';
    try {
      (document.getElementById('accept-invite-email') as HTMLInputElement).value = await auth.getInviteEmail(inviteToken);
    } catch (err: any) {
      acceptInviteMsg.textContent = err.message;
      acceptInviteMsg.classList.add('form-error');
      acceptInviteMsg.style.display = 'block';
      (acceptInviteForm.querySelector('button[type=submit]') as HTMLButtonElement).disabled = true;
    }
    hideLoadingScreen();
    return;
  }

  try {
    const session = await Promise.race([
      auth.getSession(),
      new Promise<null>((_, reject) => setTimeout(() => reject(new Error('Tempo esgotado ao conectar com o servidor.')), 10000))
    ]);

    if (!session) {
      loginOverlay.style.display = 'flex';
      mainApp.style.display = 'none';
      return;
    }

    currentUserEmail = session.email;
    currentUserRole = session.role;

    loginOverlay.style.display = 'none';
    mainApp.style.display = 'flex'; // barra lateral ao lado do conteúdo

    applyRolePermissions();
    loadContractCatalog();
    loadFromStorage();
    loadCelulares();
    loadMonitores();
    protocoloUi.carregar();
    documentosUi.aplicarPermissoes();
  } catch (err: any) {
    console.error('Erro ao verificar login:', err);
    loginOverlay.style.display = 'flex';
    mainApp.style.display = 'none';
    // Conta Google sem acesso: não há senha a digitar, só o motivo e o que fazer
    if (MODO_GOOGLE) {
      loginForm.style.display = 'none';
      (loginOverlay.querySelector('.login-subtitle') as HTMLElement).textContent = err.message;
    }
  } finally {
    hideLoadingScreen();
  }
}

/** No Apps Script o login é a conta Google: senhas, convites e "Sair" não existem. */
function hideLocalLoginControls() {
  [btnChangePass, logoutBtn, btnShowInvite, inviteFormContainer, resetPassSection].forEach(el => el.remove());
  const passInput = document.getElementById('new-user-pass') as HTMLInputElement;
  passInput.required = false;
  passInput.closest('.form-group')?.remove();
  btnShowAddUser.textContent = 'Dar Acesso a um Colega';
  (btnShowAddUser.previousElementSibling as HTMLElement).textContent =
    'A pessoa entra com a conta Google da empresa, sem senha. Informe o e-mail e o nível de acesso.';
  (addUserForm.querySelector('button[type=submit]') as HTMLButtonElement).textContent = 'Dar Acesso';
}

function applyRolePermissions() {
  if (MODO_GOOGLE) hideLocalLoginControls();

  // Show user email and role indicator in header
  const userDisplay = document.getElementById('user-display') as HTMLElement;
  if (userDisplay) {
    userDisplay.textContent = currentUserEmail;
  }

  const roleLabel = document.getElementById('role-label') as HTMLElement;
  if (roleLabel) {
    const roleMap = { viewer: 'Visualizador', editor: 'Editor', admin: 'Admin' };
    roleLabel.textContent = roleMap[currentUserRole];
    roleLabel.className = `role-${currentUserRole}`;
  }

  // Control visibility of action buttons based on role
  if (!canEdit()) {
    // Viewer: hide write actions from header menu
    addBtn.style.display = 'none';
    uploadTrigger.style.display = 'none';
  }

  if (!isAdmin()) {
    // Non-admins: hide admin-only settings sections
    resetSystemBtn.closest('.settings-section')?.remove();
    btnShowAddUser.closest('.settings-section')?.remove();
    if (roleManagementSection) roleManagementSection.style.display = 'none';
    resetPassSection.style.display = 'none';
  } else {
    // Admin: show role management and password reset
    if (roleManagementSection) roleManagementSection.style.display = 'block';
    resetPassSection.style.display = 'block';
  }
}

loginForm.addEventListener('submit', async (e) => {
  e.preventDefault();
  const submitBtn = loginForm.querySelector('button[type=submit]') as HTMLButtonElement;
  setLoading(submitBtn, true, 'Acessar Inventário');
  const { error } = await auth.signIn(loginEmail.value, loginPass.value);
  setLoading(submitBtn, false, 'Acessar Inventário');
  if (error) { loginError.style.display = 'block'; loginError.textContent = 'Credenciais inválidas.'; }
  else window.location.reload();
});

logoutBtn.addEventListener('click', async () => { await auth.signOut(); window.location.reload(); });

// ─── TEAM MANAGEMENT ───────────────────────────────────────────────────────────
btnShowAddUser.addEventListener('click', () => {
  addUserFormContainer.style.display = addUserFormContainer.style.display === 'none' ? 'block' : 'none';
});
addUserForm.addEventListener('submit', async (e) => {
  e.preventDefault();
  const submitBtn = addUserForm.querySelector('button[type=submit]') as HTMLButtonElement;
  const email    = (document.getElementById('new-user-email') as HTMLInputElement).value.trim();
  const password = (document.getElementById('new-user-pass')  as HTMLInputElement).value;
  const role     = (document.getElementById('new-user-role')  as HTMLSelectElement).value as UserRole;
  const label    = submitBtn.textContent?.trim() || 'Gerar Acesso';
  setLoading(submitBtn, true, label);
  try {
    await auth.createUser(email, password, role);
    setLoading(submitBtn, false, label);
    alert(`Acesso criado com permissão: ${role}`);
    addUserForm.reset();
    addUserFormContainer.style.display = 'none';
  } catch (err: any) {
    alert(err.message);
    setLoading(submitBtn, false, label);
  }
});

// ─── INVITE LINK (admin gera; colega define a própria senha) ───────────────────
// Se o admin abriu o portal via localhost, troca pelo IP da rede para o link
// funcionar em outros computadores.
function inviteBaseUrl(): string {
  const isLocal = ['localhost', '127.0.0.1'].includes(window.location.hostname);
  if (isLocal && __LAN_HOST__) return `${window.location.protocol}//${__LAN_HOST__}:${window.location.port}/`;
  return `${window.location.origin}/`;
}

btnShowInvite.addEventListener('click', () => {
  inviteFormContainer.style.display = inviteFormContainer.style.display === 'none' ? 'block' : 'none';
});
inviteForm.addEventListener('submit', async (e) => {
  e.preventDefault();
  const submitBtn = inviteForm.querySelector('button[type=submit]') as HTMLButtonElement;
  const email = (document.getElementById('invite-email') as HTMLInputElement).value.trim().toLowerCase();
  const role  = (document.getElementById('invite-role')  as HTMLSelectElement).value as UserRole;
  setLoading(submitBtn, true, 'Gerar Link');
  try {
    const token = await auth.inviteUser(email, role);
    inviteLinkInput.value = `${inviteBaseUrl()}?convite=${token}`;
    inviteResult.style.display = 'block';
    inviteLinkInput.select();
  } catch (err: any) {
    alert(err.message);
  } finally {
    setLoading(submitBtn, false, 'Gerar Link');
  }
});
async function copyLink(input: HTMLInputElement, button: HTMLButtonElement) {
  try {
    await navigator.clipboard.writeText(input.value);
  } catch {
    // Clipboard API exige HTTPS/localhost — cai no método antigo em http://IP
    input.select();
    document.execCommand('copy');
  }
  button.textContent = 'Copiado!';
  setTimeout(() => { button.textContent = 'Copiar'; }, 2000);
}
btnCopyInvite.addEventListener('click', () => copyLink(inviteLinkInput, btnCopyInvite));

acceptInviteForm.addEventListener('submit', async (e) => {
  e.preventDefault();
  const submitBtn = acceptInviteForm.querySelector('button[type=submit]') as HTMLButtonElement;
  const params  = new URLSearchParams(window.location.search);
  const token   = params.get('convite') || params.get('redefinir') || '';
  const label   = params.has('redefinir') ? 'Salvar Nova Senha' : 'Criar Acesso';
  const pass    = (document.getElementById('accept-invite-pass') as HTMLInputElement).value;
  const confirm = (document.getElementById('accept-invite-pass-confirm') as HTMLInputElement).value;
  const showError = (text: string) => {
    acceptInviteMsg.textContent = text;
    acceptInviteMsg.classList.add('form-error');
    acceptInviteMsg.style.display = 'block';
  };

  if (pass !== confirm) { showError('As senhas não conferem.'); return; }

  setLoading(submitBtn, true, label);
  try {
    await auth.acceptInvite(token, pass);
    window.location.replace(window.location.pathname); // tira o ?convite da URL e entra
  } catch (err: any) {
    showError(err.message);
    setLoading(submitBtn, false, label);
  }
});

// ─── ROLE MANAGEMENT (admin changes existing user roles) ───────────────────────
if (roleForm) {
  roleForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    const submitBtn = roleForm.querySelector('button[type=submit]') as HTMLButtonElement;
    const email = (document.getElementById('role-email') as HTMLInputElement).value.trim();
    const role  = (document.getElementById('role-select') as HTMLSelectElement).value as UserRole;
    setLoading(submitBtn, true, 'Salvar Permissão');
    try {
      await auth.updateUserRole(email, role);
      setLoading(submitBtn, false, 'Salvar Permissão');
      alert(`Permissão de ${email} alterada para: ${role}`);
      roleForm.reset();
    } catch (err: any) {
      alert('Erro: ' + err.message);
      setLoading(submitBtn, false, 'Salvar Permissão');
    }
  });
}

// ─── PASSWORD RESET (admin gera link; a pessoa define outra senha) ─────────────
resetPassForm.addEventListener('submit', async (e) => {
  e.preventDefault();
  const submitBtn = resetPassForm.querySelector('button[type=submit]') as HTMLButtonElement;
  const email = (document.getElementById('reset-pass-email') as HTMLInputElement).value.trim().toLowerCase();
  if (!confirm(`A senha atual de ${email} vai parar de funcionar agora. Gerar o link de redefinição?`)) return;
  resetPassResult.style.display = 'none'; // não deixa à mostra o link de outra pessoa se este falhar
  setLoading(submitBtn, true, 'Gerar Link de Redefinição');
  try {
    const token = await auth.resetPassword(email);
    resetPassLink.value = `${inviteBaseUrl()}?redefinir=${token}`;
    resetPassResult.style.display = 'block';
    resetPassLink.select();
  } catch (err: any) {
    alert(err.message);
  } finally {
    setLoading(submitBtn, false, 'Gerar Link de Redefinição');
  }
});
btnCopyResetPass.addEventListener('click', () => copyLink(resetPassLink, btnCopyResetPass));

// ─── RESET ─────────────────────────────────────────────────────────────────────
resetSystemBtn.addEventListener('click', () => { passwordModal.style.display = 'flex'; passwordConfirmInput.value = ''; passwordConfirmInput.focus(); });
btnCancelReset.addEventListener('click', () => passwordModal.style.display = 'none');
btnConfirmReset.addEventListener('click', async () => {
  const pass = passwordConfirmInput.value; if (!pass) return;
  setLoading(btnConfirmReset, true, 'Confirmar Reset');
  const { error: authError } = await auth.signIn(currentUserEmail, pass);
  setLoading(btnConfirmReset, false, 'Confirmar Reset');
  if (authError) { alert('Senha INCORRETA! Reset cancelado.'); return; }
  if (confirm('ÚLTIMO AVISO: Isso apagará todos os notebooks do banco. Tem certeza ABSOLUTA?')) {
    try {
      await db.resetAll();
      window.location.reload();
    } catch (err: any) {
      alert('Erro ao resetar: ' + err.message);
    }
  }
});

// ─── UI LISTENERS ──────────────────────────────────────────────────────────────
uploadTrigger.addEventListener('click', () => { excelUpload.click(); headerMenu.classList.remove('show'); });
headerMenuTrigger.addEventListener('click', (e) => { e.stopPropagation(); headerMenu.classList.toggle('show'); });
document.addEventListener('click', () => headerMenu.classList.remove('show'));
settingsBtn.addEventListener('click', () => { settingsModal.style.display = 'flex'; headerMenu.classList.remove('show'); });
closeSettings.addEventListener('click', () => { settingsModal.style.display = 'none'; addUserFormContainer.style.display = 'none'; });
closeModal.addEventListener('click', () => { modalContainer.style.display = 'none'; addForm.reset(); });
closeHistory.addEventListener('click', () => historyModal.style.display = 'none');
closeHistoryBtn.addEventListener('click', () => historyModal.style.display = 'none');
reverseBtn.addEventListener('click', () => { reverseForm.reset(); reverseModal.style.display = 'flex'; });
closeReverse.addEventListener('click', () => reverseModal.style.display = 'none');

reverseForm.addEventListener('submit', async (e) => {
  e.preventDefault();
  if (!canEdit()) return;
  const submitBtn = reverseForm.querySelector('button[type=submit]') as HTMLButtonElement;
  setLoading(submitBtn, true, 'Registrando...');
  
  const formData = new FormData(reverseForm);
  const serial = (formData.get('serial') as string).trim();
  const userName = (formData.get('user') as string).trim();
  const reqDate = (formData.get('request_date') as string);
  const notes = (formData.get('notes') as string || '').trim();

  const notebook: Notebook = {
    id: crypto.randomUUID(),
    serial: serial,
    model: 'SOLICITAÇÃO DE REVERSA',
    user: `REVERSA: ${userName}`,
    delivery_date: '-',
    return_date: reqDate, // Usando return_date para guardar a data da solicitação
    notes: notes,
    history: [{ date: today(), user: `REVERSA: ${userName}`, notes: `Solicitação registrada para ${reqDate}. Motivo: ${notes}`, actor: currentUserEmail }]
  };

  const ok = await syncItem(notebook);
  setLoading(submitBtn, false, 'Registrar Reversa');
  if (ok) { await loadFromStorage(); reverseModal.style.display = 'none'; reverseForm.reset(); }
});
btnChangePass.addEventListener('click', () => { headerMenu.classList.remove('show'); changePassModal.style.display = 'flex'; });
closeChangePass.addEventListener('click', () => changePassModal.style.display = 'none');
changePassForm.addEventListener('submit', async (e) => {
  e.preventDefault();
  const newPass = (document.getElementById('new-password') as HTMLInputElement).value;
  const confirmPass = (document.getElementById('confirm-new-password') as HTMLInputElement).value;
  if (newPass !== confirmPass) { alert('As senhas não coincidem!'); return; }
  const submitBtn = document.getElementById('btn-submit-pass') as HTMLButtonElement;
  setLoading(submitBtn, true, 'Atualizar Senha');
  try {
    const { error } = await auth.updatePassword(newPass);
    if (error) throw error;
    alert('Senha atualizada com sucesso!');
    changePassModal.style.display = 'none';
    changePassForm.reset();
  } catch (err: any) {
    alert('Erro ao atualizar senha: ' + err.message);
  } finally {
    setLoading(submitBtn, false, 'Atualizar Senha');
  }
});

// ─── THEME (modo claro/escuro + cor de destaque) ───────────────────────────────
const themeModeButtons = document.querySelectorAll<HTMLButtonElement>('.theme-mode-btn');
const accentSwatches   = document.querySelectorAll<HTMLButtonElement>('.color-swatch');

function applyThemeMode(mode: 'light' | 'dark') {
  document.documentElement.setAttribute('data-theme', mode);
  localStorage.setItem('themeMode', mode);
  themeModeButtons.forEach(btn => btn.classList.toggle('active', btn.dataset.mode === mode));
}

function applyAccent(accent: string) {
  document.documentElement.setAttribute('data-accent', accent);
  localStorage.setItem('themeAccent', accent);
  accentSwatches.forEach(btn => btn.classList.toggle('active', btn.dataset.accent === accent));
}

function initTheme() {
  // O <script> no <head> já aplicou os atributos antes do primeiro paint (evita flash);
  // aqui só sincronizamos o estado visual dos controles e persistimos o valor efetivo.
  const mode = (document.documentElement.getAttribute('data-theme') as 'light' | 'dark') || 'dark';
  const accent = document.documentElement.getAttribute('data-accent') || 'purple';
  applyThemeMode(mode);
  applyAccent(accent);
}

themeModeButtons.forEach(btn => btn.addEventListener('click', () => applyThemeMode(btn.dataset.mode as 'light' | 'dark')));
accentSwatches.forEach(btn => btn.addEventListener('click', () => applyAccent(btn.dataset.accent!)));

initTheme();

window.addEventListener('click', (e) => {
  const target = e.target as HTMLElement;
  if (target === settingsModal) { settingsModal.style.display = 'none'; addUserFormContainer.style.display = 'none'; }
  if (target === modalContainer) { modalContainer.style.display = 'none'; addForm.reset(); }
  if (target === historyModal) historyModal.style.display = 'none';
  if (target === changePassModal) changePassModal.style.display = 'none';
  if (target === reverseModal) reverseModal.style.display = 'none';
  if (target === celularModal) { celularModal.style.display = 'none'; celularForm.reset(); }
  if (target === monitorModal) { monitorModal.style.display = 'none'; monitorForm.reset(); }
  if ((typeof passwordModal !== 'undefined') && target === passwordModal) passwordModal.style.display = 'none';
  
  if (!target.closest('.actions-wrapper') && !target.closest('.actions-dropdown')) {
    document.querySelectorAll('.actions-dropdown.show').forEach(d => d.classList.remove('show'));
  }
});
// Exporta a aba aberta: notebooks, celulares, monitores ou o relatório (com os filtros da tela)
exportBtn.addEventListener('click', () => {
  const view = document.querySelector<HTMLButtonElement>('.tab-btn.active')?.dataset.view;
  if (view === 'celulares-view') { if (celulares.length) exportCelulares(celulares); }
  else if (view === 'monitores-view') { if (monitores.length) exportMonitores(monitores); }
  else if (view === 'protocolo-view') protocoloUi.exportar();
  else if (inventory.length) exportToExcel(inventory.filter(i => !i.is_deleted));
});
setupContractInputs('form', document.getElementById('form-serial') as HTMLInputElement);
addBtn.addEventListener('click', () => {
  editingId = null; modalTitle.textContent = 'Adicionar Ativo'; addForm.reset();
  formStatus.value = 'use'; updateStatusFieldVisibility();
  fillContractInputs('form', null);
  modalContainer.style.display = 'flex';
});

// ─── STATUS FIELD ──────────────────────────────────────────────────────────────
// Sinistro é um tipo de perda: como contém "PERDIDO", conta e filtra junto com as perdidas
// (e o protocolo do banco já o trata como status); só a etiqueta muda de cor.
const SINISTRO_USER = 'PERDIDO - SINISTRO';

function computeStatus(item: Notebook): 'use'|'stock'|'broken'|'warranty'|'lost'|'sinistro'|'training' {
  const u = item.user.toLowerCase();
  if (u.includes('quebrad')) return 'broken';
  if (u.includes('devolvid')) return 'warranty';
  if (u.includes('sinistro')) return 'sinistro';
  if (u.includes('perdid')) return 'lost';
  if (u.includes('treinamento')) return 'training';
  if (u.includes('estoque') || item.user.trim() === '') return 'stock';
  return 'use';
}
function updateStatusFieldVisibility() {
  const showUserFields = formStatus.value === 'use';
  formUserGroup.style.display = showUserFields ? '' : 'none';
  formCargoGroup.style.display = showUserFields ? '' : 'none';
}
formStatus.addEventListener('change', updateStatusFieldVisibility);

excelUpload.addEventListener('change', async (e) => {
  const file = (e.target as HTMLInputElement).files?.[0];
  if (!file) return;
  if (file.size > MAX_FILE_SIZE_MB * 1024 * 1024) { alert(`Arquivo muito grande. Limite: ${MAX_FILE_SIZE_MB}MB.`); excelUpload.value = ''; return; }
  try {
    const data = await parseExcel(await file.arrayBuffer());
    if (confirm(`Importar ${data.length} itens?`)) {
      await db.upsertItems(data);
      loadFromStorage();
    }
  } catch (err: any) {
    alert('Erro ao importar Excel: ' + err.message);
  }
  excelUpload.value = '';
});

addForm.addEventListener('submit', async (e) => {
  e.preventDefault();
  if (!canEdit()) return;
  const submitBtn = addForm.querySelector('button[type=submit]') as HTMLButtonElement;
  setLoading(submitBtn, true, 'Salvar');
  const formData = new FormData(addForm);
  const oldItem = editingId ? inventory.find(i => i.id === editingId) : null;
  const returnDate = (formData.get('return_date') as string || '-').trim();
  const hasReturnDate = returnDate !== '-' && returnDate !== '';
  const status = (formData.get('status') as string) || 'use';

  const nameCargoUser = ((formData.get('user') as string || 'ESTOQUE').trim() !== 'ESTOQUE' && (formData.get('cargo') as string || '').trim()) ?
                  `${(formData.get('user') as string || '').trim()} (${(formData.get('cargo') as string || '').trim()})` :
                  (formData.get('user') as string || 'ESTOQUE').trim();

  let finalUser: string;
  if (status === 'stock') finalUser = 'ESTOQUE';
  else if (status === 'broken') finalUser = 'QUEBRADA';
  else if (status === 'warranty') finalUser = 'DEVOLVIDA';
  else if (status === 'lost') finalUser = 'PERDIDO';
  else if (status === 'sinistro') finalUser = SINISTRO_USER;
  else if (status === 'training') finalUser = 'TREINAMENTO';
  else finalUser = nameCargoUser; // 'use'

  const notebook: Notebook = {
    id: editingId || crypto.randomUUID(),
    serial:        (formData.get('serial') as string).trim(),
    model:         (formData.get('model') as string || '-').trim(),
    user:          finalUser,
    delivery_date: formData.get('delivery_date') as string || '-',
    return_date:   returnDate,
    notes:         (formData.get('notes') as string || '').trim(),
    ...readContractInputs('form'),
    history:       oldItem ? (oldItem.history || []) : []
  };

  // Automação: Se tem data de devolução e não é estoque/defeito, volta para estoque
  const isSpecialStatus = finalUser.match(/ESTOQUE|QUEBRADA|DEVOLVIDA|PERDIDO|TREINAMENTO/);
  if (hasReturnDate && !isSpecialStatus) {
    const previousUser = finalUser;
    notebook.user = 'ESTOQUE'; // Força para estoque no objeto final
    notebook.history.push({ 
      date: today(), 
      user: 'ESTOQUE', 
      notes: `Equipamento devolvido por ${previousUser}. Retornando ao estoque.`, 
      actor: currentUserEmail 
    });
  }

  if (!editingId) {
    // Se for novo e já tiver vindo com data de devolução (caso raro mas possível no cadastro)
    if (!hasReturnDate) {
      notebook.history.push({ date: today(), user: notebook.user, notes: 'Cadastro inicial do ativo', actor: currentUserEmail });
    }
  } else if (oldItem) {
    const changes: string[] = [];
    if (oldItem.serial !== notebook.serial) changes.push(`Série: ${oldItem.serial} ➔ ${notebook.serial}`);
    if (oldItem.model !== notebook.model)   changes.push(`Modelo: ${oldItem.model} ➔ ${notebook.model}`);
    
    // Se não houve a automação de devolução (que já adicionou histórico acima), logamos a mudança normal de usuário
    if (!(hasReturnDate && !isSpecialStatus)) {
      if (oldItem.user !== notebook.user)     changes.push(`Vínculo: ${oldItem.user} ➔ ${notebook.user}`);
    }
    
    if (oldItem.notes !== notebook.notes)   changes.push(`Notas alteradas`);
    if (oldItem.return_date !== notebook.return_date && !hasReturnDate) changes.push(`Data de devolução alterada`);
    changes.push(...contractChanges(oldItem, notebook as ContractFields));

    const notesStr = changes.length > 0 ? `Alterações: ${changes.join(' | ')}` : '';
    if (notesStr) {
      notebook.history.push({ date: today(), user: notebook.user, notes: notesStr, actor: currentUserEmail });
    }
  }
  const ok = await syncItem(notebook);
  setLoading(submitBtn, false, 'Salvar');
  if (ok) { await loadFromStorage(); modalContainer.style.display = 'none'; addForm.reset(); }
});

// ─── BULK ──────────────────────────────────────────────────────────────────────
bulkCancelBtn.addEventListener('click', () => { selectedIds.clear(); selectAllCheckbox.checked = false; updateUI(); });
selectAllCheckbox.addEventListener('change', () => {
  if (selectAllCheckbox.checked) filteredInventory.forEach(i => selectedIds.add(i.id));
  else selectedIds.clear();
  updateUI();
});

// ─── STATS & ANIMATIONS ────────────────────────────────────────────────────────
function animateNumber(element: HTMLElement, start: number, end: number, duration: number) {
  if (start === end) { element.textContent = end.toString(); return; }
  let startTimestamp: number | null = null;
  const step = (timestamp: number) => {
    if (!startTimestamp) startTimestamp = timestamp;
    const progress = Math.min((timestamp - startTimestamp) / duration, 1);
    const ease = 1 - Math.pow(1 - progress, 4);
    element.textContent = Math.floor(ease * (end - start) + start).toString();
    if (progress < 1) window.requestAnimationFrame(step);
    else element.textContent = end.toString();
  };
  window.requestAnimationFrame(step);
}

function updateUI() { renderTable(); updateStats(); renderDevolvidos(); }
function updateStats() {
  const v = inventory.filter(i => !i.is_deleted);
  const stock = v.filter(i =>  i.user.toLowerCase().includes('estoque')).length;
  const inUse = v.filter(i => !i.user.toLowerCase().match(/quebrad|devolvid|estoque|reversa:|perdid|treinamento/)).length;
  const training = v.filter(i => i.user.toLowerCase().includes('treinamento')).length;
  const broken= v.filter(i =>  i.user.toLowerCase().includes('quebrad')).length;
  const noContrato = v.filter(isNotebookInContract);
  const rev   = v.filter(i =>  i.user.toLowerCase().includes('reversa:')).length;
  const lost  = v.filter(i =>  i.user.toLowerCase().includes('perdid')).length;
  const total = stock + inUse + training; // "Total" = frota ativa (Estoque + Em Uso + Treinamento); Devolvidas/Defeito/Reversa/Perdidas ficam nos cards próprios

  animateNumber(totalCount, parseInt(totalCount.textContent || '0'), total, 1000);
  animateNumber(stockCount, parseInt(stockCount.textContent || '0'), stock, 1000);
  animateNumber(useCount, parseInt(useCount.textContent || '0'), inUse, 1000);
  animateNumber(trainingCount, parseInt(trainingCount.textContent || '0'), training, 1000);
  animateNumber(brokenCount, parseInt(brokenCount.textContent || '0'), broken, 1000);
  animateNumber(contractCount, parseInt(contractCount.textContent || '0'), noContrato.length, 1000);
  contractValue.textContent = `${formatValor(noContrato.reduce((s, i) => s + (i.valor_mensal || 0), 0))}/mês`;
  animateNumber(reverseCount, parseInt(reverseCount.textContent || '0'), rev, 1000);
  animateNumber(lostCount, parseInt(lostCount.textContent || '0'), lost, 1000);
  renderContractSummary('notebook-contract-summary', v.filter(i => !i.user.toLowerCase().includes('devolvid')));
}

// ─── FILTERS & SORT ────────────────────────────────────────────────────────────
let currentFilter: 'all'|'stock'|'use'|'training'|'broken'|'contract'|'reverse'|'lost' = 'all';

// Devolvidos ficam na aba própria; aqui só contam máquinas que ainda estão com a empresa
function isNotebookInContract(i: Notebook): boolean {
  return !!i.contrato && !i.user.toLowerCase().includes('devolvid');
}
let currentSort: SortState = { column: 'serial', direction: 'asc' };

const NOTEBOOK_STATUS_ORDER = ['use', 'training', 'stock', 'broken', 'lost', 'sinistro', 'warranty'];
function notebookSortKey(i: Notebook, column: string): SortKey {
  if (i.user.toLowerCase().includes('reversa:') && column === 'situacao') return NOTEBOOK_STATUS_ORDER.length;
  switch (column) {
    case 'situacao':     return NOTEBOOK_STATUS_ORDER.indexOf(computeStatus(i));
    case 'contrato':     return textSortKey(contractName(i));
    case 'fim_contrato': return fimSortKey(i);
    case 'valor_mensal': return i.valor_mensal ?? null;
    case 'model':        return textSortKey(shortModel(i.model || ''));
    case 'user':         return textSortKey(i.user.replace(/\s*\(.*?\)$/, ''));
    case 'area':         return textSortKey(i.user.match(/\(([^)]*)\)$/)?.[1]);
    default:             return textSortKey((i as any)[column]);
  }
}

function applyFiltersAndSort() {
  let result = [...inventory];
  const query = searchInput.value.toLowerCase().trim();
  if (query) result = result.filter(i =>
    i.serial.toLowerCase().includes(query) ||
    (i.model && i.model.toLowerCase().includes(query)) ||
    i.user.toLowerCase().includes(query) ||
    (i.history && i.history.some(h => 
      (h.user && h.user.toLowerCase().includes(query)) || 
      (h.notes && h.notes.toLowerCase().includes(query))
    ))
  );
  if (currentFilter === 'stock')   result = result.filter(i =>  i.user.toLowerCase().includes('estoque'));
  else if (currentFilter === 'use') result = result.filter(i => !i.user.toLowerCase().match(/quebrad|devolvid|estoque|reversa:|perdid|treinamento/) && i.user.trim() !== '');
  else if (currentFilter === 'training') result = result.filter(i => i.user.toLowerCase().includes('treinamento'));
  else if (currentFilter === 'broken')  result = result.filter(i => i.user.toLowerCase().includes('quebrad'));
  else if (currentFilter === 'contract')result = result.filter(isNotebookInContract);
  else if (currentFilter === 'reverse') result = result.filter(i => i.user.toLowerCase().includes('reversa:'));
  else if (currentFilter === 'lost')    result = result.filter(i => i.user.toLowerCase().includes('perdid'));
  else if (currentFilter === 'all')     result = result.filter(i => !i.user.toLowerCase().match(/reversa:|devolvid/));
  fillFimFilter(notebookFimFilter, inventory.filter(i => !i.user.toLowerCase().includes('devolvid')));
  result = result.filter(i => matchesFimFilter(i, notebookFimFilter.value));
  if (!ALLOWED_SORT_COLUMNS.includes(currentSort.column)) currentSort.column = 'serial';
  filteredInventory = sortBy(result, currentSort, notebookSortKey); updateUI();
}

searchInput.addEventListener('input', applyFiltersAndSort);
notebookFimFilter.addEventListener('change', applyFiltersAndSort);
// Listeners para os Cards de Estatísticas (Filtros)
document.querySelectorAll('#notebooks-view .stat-card').forEach(card => {
  card.addEventListener('click', (e) => {
    const btn = e.currentTarget as HTMLElement;
    document.querySelector('#notebooks-view .stat-card.active')?.classList.remove('active');
    btn.classList.add('active');
    currentFilter = btn.dataset.status as any;
    applyFiltersAndSort();
  });
});

// ─── RENDER TABLE ──────────────────────────────────────────────────────────────
function renderTable() {
  const thead = document.querySelector('#inventory-table thead') as HTMLElement;
  // Máquina em uso mostra só a entrega; em estoque, só a devolução. Nos filtros
  // "Em Uso" e "No Estoque" a coluna que não se aplica nem aparece.
  const showDelivery = currentFilter !== 'stock';
  const showReturn = currentFilter !== 'use';
  if (currentFilter === 'reverse') {
    thead.innerHTML = `
      <tr>
        <th class="col-check"><input type="checkbox" id="select-all" /></th>
        <th>Nº de Série</th>
        <th class="col-wide">Usuário</th>
        <th class="col-center">Solicitado em</th>
        <th class="col-center">Situação</th>
        <th class="col-actions">Ações</th>
      </tr>
    `;
  } else {
    thead.innerHTML = `
      <tr>
        <th class="col-check"><input type="checkbox" id="select-all" /></th>
        <th class="sortable" data-sort="serial">Nº de Série</th>
        <th class="sortable" data-sort="model">Modelo</th>
        <th class="sortable col-wide" data-sort="user">Usuário</th>
        <th class="sortable col-wide" data-sort="area">Área</th>
        ${showDelivery ? '<th class="sortable col-center" data-sort="delivery_date">Entrega</th>' : ''}
        ${showReturn ? '<th class="sortable col-center" data-sort="return_date">Devolução</th>' : ''}
        <th class="sortable col-center" data-sort="valor_mensal">Valor/mês</th>
        <th class="sortable" data-sort="contrato">Contrato</th>
        <th class="sortable col-center" data-sort="fim_contrato">Fim do contrato</th>
        <th class="sortable col-center" data-sort="situacao">Situação</th>
        <th class="col-actions">Ações</th>
      </tr>
    `;
    bindSortHeaders(thead, currentSort, applyFiltersAndSort);
  }

  inventoryBody.innerHTML = '';
  actionDropdownsRoot.innerHTML = '';
  bulkBar.style.display = selectedIds.size > 0 ? 'flex' : 'none';
  selectedCountText.textContent = `${selectedIds.size} selecionados`;

  emptyMessage.style.display = filteredInventory.length === 0 ? 'block' : 'none';
  emptyMessage.textContent = inventory.length === 0
    ? 'Nenhum notebook encontrado. Carregue um arquivo Excel para começar.'
    : 'Nenhum notebook encontrado para esse filtro.';

  filteredInventory.forEach(item => {
    const isBroken    = item.user.toLowerCase().includes('quebrad');
    const isDevolvida = !isBroken && item.user.toLowerCase().includes('devolvid');
    const isReverse   = !isBroken && !isDevolvida && item.user.toLowerCase().includes('reversa:');
    const isPerdido   = !isBroken && !isDevolvida && !isReverse && item.user.toLowerCase().includes('perdid');
    const isSinistro  = isPerdido && item.user.toLowerCase().includes('sinistro');
    const isTreinamento = !isBroken && !isDevolvida && !isReverse && !isPerdido && item.user.toLowerCase().includes('treinamento');
    const isInStock   = !isBroken && !isDevolvida && !isReverse && !isPerdido && !isTreinamento && (item.user.toLowerCase().includes('estoque') || item.user.trim() === '');

    let statusClass = 'status-in-use', statusText = 'Em Uso';
    if (item.is_deleted)  { statusClass = 'status-lost';     statusText = 'Excluído'; }
    else if (isBroken)    { statusClass = 'status-broken';   statusText = 'Defeito'; }
    else if (isDevolvida) { statusClass = 'status-warranty'; statusText = 'Devolvida'; }
    else if (isReverse)   { statusClass = 'status-reversa';  statusText = 'Reversa'; }
    else if (isSinistro)  { statusClass = 'status-sinistro'; statusText = 'Sinistro'; }
    else if (isPerdido)   { statusClass = 'status-lost';     statusText = 'Perdido'; }
    else if (isTreinamento) { statusClass = 'status-training'; statusText = 'Treinamento'; }
    else if (isInStock)   { statusClass = 'status-in-stock'; statusText = 'Estoque'; }

    const tr = document.createElement('tr');
    tr.dataset.id = item.id;
    tr.className = 'row-clickable';
    if (isReverse) tr.classList.add('row-reverse');
    else if (selectedIds.has(item.id)) tr.classList.add('row-selected');
    tr.addEventListener('click', (e) => {
      const target = e.target as HTMLElement;
      if (target.closest('.row-select') || target.closest('.actions-wrapper')) return;
      if (canEdit() && !isReverse) startEdit(item.id); else showHistory(item.id);
    });

    // Checkbox
    const tdCheck = document.createElement('td');
    tdCheck.className = 'col-check';
    const cb = document.createElement('input');
    cb.type = 'checkbox'; cb.className = 'row-select'; cb.dataset.id = item.id;
    cb.checked = selectedIds.has(item.id);
    cb.addEventListener('click', (e) => { e.stopPropagation(); if (cb.checked) selectedIds.add(item.id); else selectedIds.delete(item.id); updateUI(); });
    tdCheck.appendChild(cb);

    // Data cells (XSS-safe via textContent)
    const tdSerial = document.createElement('td'); tdSerial.className = 'col-serial'; tdSerial.textContent = item.serial;
    if (item.notes) { const icon = document.createElement('span'); icon.textContent = ' (Nota)'; tdSerial.appendChild(icon); }
    const tdModel    = modelCell(item.model);
    
    // Split User and Area
    const tdUser     = document.createElement('td'); tdUser.className = 'col-wide';
    const tdArea     = document.createElement('td'); tdArea.className = 'col-wide';

    if (isReverse) {
      const name = item.user.replace(/REVERSA:\s*/i, '');
      // textContent, não innerHTML: o nome vem do banco e não pode virar HTML
      const nameSpan = document.createElement('span');
      nameSpan.className = 'reverse-user';
      nameSpan.textContent = name;
      tdUser.appendChild(nameSpan);
    } else {
      const match = item.user.match(/^(.*?)\s*\((.*?)\)$/);
      if (match) {
        tdUser.textContent = match[1];
        tdArea.textContent = match[2];
      } else {
        tdUser.textContent = item.user;
        tdArea.textContent = '-';
      }
    }

    const isInUse    = statusText === 'Em Uso';
    const tdDelivery = document.createElement('td'); tdDelivery.className = 'col-center col-date'; tdDelivery.textContent = isInStock ? '-' : item.delivery_date;
    const tdReturn   = document.createElement('td'); tdReturn.className = 'col-center col-date'; tdReturn.textContent = isInUse ? '-' : item.return_date;
    const tdStatus   = document.createElement('td'); tdStatus.className = 'col-center';
    const badge = document.createElement('span'); badge.className = `status-badge ${statusClass}`; badge.textContent = statusText;
    tdStatus.appendChild(badge);

    const tdActions = document.createElement('td');
    tdActions.className = 'col-actions';
    
    if (currentFilter === 'reverse') {
      tr.append(tdCheck, tdSerial, tdUser, tdReturn, tdStatus, tdActions);
      const quickDone = document.createElement('button');
      quickDone.className = 'btn btn-primary btn-sm';
      quickDone.textContent = 'Concluir';
      quickDone.onclick = (e) => { e.stopPropagation(); completeReverse(item.id); };
      tdActions.appendChild(quickDone);
    } else {
      tr.append(tdCheck, tdSerial, tdModel, tdUser, tdArea, ...(showDelivery ? [tdDelivery] : []), ...(showReturn ? [tdReturn] : []), ...contractCells(item), tdStatus, tdActions);
      const actionsWrapper = document.createElement('div');
      actionsWrapper.className = 'actions-wrapper';
      const trigger = document.createElement('button');
      trigger.className = 'btn-actions-trigger';
      trigger.dataset.id = item.id;
      trigger.textContent = '⋮';
      
      const dropdown = document.createElement('div');
      dropdown.className = 'actions-dropdown';
      dropdown.id = `dropdown-${item.id}`;

      const btnHistory = document.createElement('button');
      btnHistory.className = 'dropdown-item btn-history';
      btnHistory.textContent = 'Histórico';
      btnHistory.onclick = () => showHistory(item.id);
      dropdown.appendChild(btnHistory);

      if (canEdit() && !item.is_deleted) {
        if (!isReverse) {
          const editBtn = document.createElement('button');
          editBtn.className = 'dropdown-item btn-edit';
          editBtn.textContent = 'Editar';
          editBtn.onclick = () => startEdit(item.id);
          dropdown.appendChild(editBtn);
        }

        const brokenBtn = document.createElement('button');
        brokenBtn.className = 'dropdown-item btn-mark-broken';
        brokenBtn.textContent = 'Defeito';
        brokenBtn.onclick = () => markAsBrokenCloud(item.id);

        const warrantyBtn = document.createElement('button');
        warrantyBtn.className = 'dropdown-item btn-mark-warranty';
        warrantyBtn.textContent = 'Devolver';
        warrantyBtn.onclick = () => markAsWarrantyCloud(item.id);

        const lostBtn = document.createElement('button');
        lostBtn.className = 'dropdown-item btn-mark-lost';
        lostBtn.textContent = 'Perdido';
        lostBtn.onclick = () => markAsLostCloud(item.id);

        const sinistroBtn = document.createElement('button');
        sinistroBtn.className = 'dropdown-item';
        sinistroBtn.textContent = 'Sinistro';
        sinistroBtn.onclick = () => markAsSinistroCloud(item.id);

        const trainingBtn = document.createElement('button');
        trainingBtn.className = 'dropdown-item btn-mark-training';
        trainingBtn.textContent = 'Treinamento';
        trainingBtn.onclick = () => markAsTrainingCloud(item.id);

        const divider = document.createElement('div');
        divider.className = 'dropdown-divider';

        const deleteBtn = document.createElement('button');
        deleteBtn.className = 'dropdown-item btn-delete btn-danger-text';
        deleteBtn.textContent = 'Excluir';
        deleteBtn.onclick = () => handleSoftDelete(item.id);

        dropdown.append(brokenBtn, warrantyBtn, lostBtn, sinistroBtn, trainingBtn, divider, deleteBtn);
      }
      actionsWrapper.append(trigger);
      tdActions.appendChild(actionsWrapper);
      actionDropdownsRoot.appendChild(dropdown);
    }
    inventoryBody.appendChild(tr);
  });

  // Listeners
  inventoryBody.querySelectorAll('.btn-actions-trigger').forEach(btn => {
    btn.addEventListener('click', (e) => {
      e.stopPropagation();
      const trigger = e.currentTarget as HTMLButtonElement;
      const id = trigger.dataset.id;
      const dropdown = document.getElementById(`dropdown-${id}`);
      document.querySelectorAll('.actions-dropdown.show').forEach(d => { if (d.id !== `dropdown-${id}`) d.classList.remove('show'); });
      dropdown?.classList.toggle('show');
      if (dropdown?.classList.contains('show')) positionActionsDropdown(trigger, dropdown);
    });
  });
  inventoryBody.querySelectorAll('.btn-edit').forEach(btn => btn.addEventListener('click', () => startEdit((btn as HTMLElement).dataset.id!)));
  inventoryBody.querySelectorAll('.btn-mark-broken').forEach(btn => btn.addEventListener('click', () => markAsBrokenCloud((btn as HTMLElement).dataset.id!)));
  inventoryBody.querySelectorAll('.btn-mark-warranty').forEach(btn => btn.addEventListener('click', () => markAsWarrantyCloud((btn as HTMLElement).dataset.id!)));
  inventoryBody.querySelectorAll('.btn-mark-lost').forEach(btn => btn.addEventListener('click', () => markAsLostCloud((btn as HTMLElement).dataset.id!)));
  inventoryBody.querySelectorAll('.btn-delete').forEach(btn => btn.addEventListener('click', () => handleSoftDelete((btn as HTMLElement).dataset.id!)));
  inventoryBody.querySelectorAll('.btn-history').forEach(btn => btn.addEventListener('click', () => showHistory((btn as HTMLElement).dataset.id!)));
}

// ─── ACTIONS ───────────────────────────────────────────────────────────────────
async function markAsBrokenCloud(id: string) {
  if (!canEdit() || !confirm('Marcar como defeito?')) return;
  const item = inventory.find(i => i.id === id);
  if (item) { item.history.push({ date: today(), user: 'QUEBRADA', notes: 'Defeito', actor: currentUserEmail }); item.user = 'QUEBRADA'; await syncItem(item); loadFromStorage(); }
}
async function markAsWarrantyCloud(id: string) {
  if (!canEdit()) return;
  const r = prompt('Motivo da devolução:'); if (!r) return;
  const item = inventory.find(i => i.id === id);
  if (item) { item.history.push({ date: today(), user: 'DEVOLVIDA', notes: r, actor: currentUserEmail }); item.user = 'DEVOLVIDA'; await syncItem(item); loadFromStorage(); }
}
async function markAsLostCloud(id: string) {
  if (!canEdit() || !confirm('Marcar como perdido?')) return;
  const item = inventory.find(i => i.id === id);
  if (item) { item.history.push({ date: today(), user: 'PERDIDO', notes: 'Marcado como perdido', actor: currentUserEmail }); item.user = 'PERDIDO'; await syncItem(item); loadFromStorage(); }
}
async function markAsSinistroCloud(id: string) {
  if (!canEdit() || !confirm('Marcar como sinistro?')) return;
  const item = inventory.find(i => i.id === id);
  if (item) { item.history.push({ date: today(), user: SINISTRO_USER, notes: 'Marcado como sinistro', actor: currentUserEmail }); item.user = SINISTRO_USER; await syncItem(item); loadFromStorage(); }
}
async function markAsTrainingCloud(id: string) {
  if (!canEdit() || !confirm('Marcar como treinamento?')) return;
  const item = inventory.find(i => i.id === id);
  if (item) { item.history.push({ date: today(), user: 'TREINAMENTO', notes: 'Marcado como treinamento', actor: currentUserEmail }); item.user = 'TREINAMENTO'; await syncItem(item); loadFromStorage(); }
}
// Arrastar para o card Estoque: como no formulário, registra de quem o notebook voltou
async function markAsStockCloud(id: string) {
  if (!canEdit()) return;
  const item = inventory.find(i => i.id === id); if (!item) return;
  const anterior = computeStatus(item) === 'use' ? item.user : '';
  if (!confirm(anterior ? `Devolver ao estoque (estava com ${anterior})?` : 'Mover para o estoque?')) return;
  item.history.push({ date: today(), user: 'ESTOQUE', notes: anterior ? `Equipamento devolvido por ${anterior}. Retornando ao estoque.` : 'Retornou ao estoque', actor: currentUserEmail });
  item.user = 'ESTOQUE';
  await syncItem(item); loadFromStorage();
}
async function completeReverse(id: string) {
  if (!canEdit() || !confirm('Confirmar que a máquina foi coletada e retornou ao estoque?')) return;
  const item = inventory.find(i => i.id === id);
  if (item) {
    const oldUser = item.user.replace(/REVERSA:\s*/i, '');
    const todayStr = today();
    item.user = `ESTOQUE`; // Volta para o estoque
    item.return_date = todayStr;
    item.history.push({ 
      date: todayStr, 
      user: 'ESTOQUE', 
      notes: `Reversa concluída (Antigo usuário: ${oldUser}). Equipamento disponível no estoque.`, 
      actor: currentUserEmail 
    });
    await syncItem(item);
    loadFromStorage();
  }
}
async function handleSoftDelete(id: string) {
  if (!canEdit() || !confirm('Tem certeza que deseja EXCLUIR PERMANENTEMENTE este item?')) return;
  try {
    await db.deleteItems([id]);
    inventory = inventory.filter(i => i.id !== id);
    selectedIds.delete(id);
    applyFiltersAndSort();
  } catch (err: any) {
    alert('Erro ao excluir: ' + err.message);
  }
}
function startEdit(id: string) {
  if (!canEdit()) return;
  const item = inventory.find(i => i.id === id); if (!item) return;
  editingId = id; modalTitle.textContent = 'Editar Ativo';
  (document.getElementById('form-serial') as HTMLInputElement).value = item.serial;
  (document.getElementById('form-model') as HTMLInputElement).value = item.model || '';
  formStatus.value = computeStatus(item);
  updateStatusFieldVisibility();
  const baseUser = item.user.match(/ESTOQUE|QUEBRADA|DEVOLVIDA|PERDIDO|EXCLUÍDO|TREINAMENTO/) ? '' : item.user;
  const matchUser = baseUser.match(/^(.*?)\s*\((.*?)\)$/);
  if (matchUser) {
    (document.getElementById('form-user') as HTMLInputElement).value = matchUser[1];
    (document.getElementById('form-cargo') as HTMLInputElement).value = matchUser[2];
  } else {
    (document.getElementById('form-user') as HTMLInputElement).value = baseUser;
    (document.getElementById('form-cargo') as HTMLInputElement).value = '';
  }
  (document.getElementById('form-delivery') as HTMLInputElement).value = item.delivery_date !== '-' ? item.delivery_date : '';
  (document.getElementById('form-return') as HTMLInputElement).value = item.return_date !== '-' ? item.return_date : '';
  (document.getElementById('form-notes') as HTMLTextAreaElement).value = item.notes || '';
  fillContractInputs('form', item);
  modalContainer.style.display = 'flex';
}
function showHistory(id: string) {
  const item = inventory.find(i => i.id === id); if (!item) return;
  historySerialTitle.textContent = `${item.model} — SN: ${item.serial}`;
  historyTimeline.innerHTML = '';
  
  // Sort history by date descending
  const sortedHistory = [...item.history].reverse();

  sortedHistory.forEach(h => {
    const itemDiv = document.createElement('div');
    itemDiv.className = 'timeline-item';

    const notes = h.notes || '';
    let title = h.user;
    if (notes.includes('Cadastro')) title = 'Cadastro Inicial';
    else if (notes.includes('Alterações') || notes.includes('atualizados')) title = 'Edição de Ativo';
    else if (notes.includes('Defeito')) title = 'Registro de Defeito';
    else if (notes.includes('devolução')) title = 'Devolução de Equipamento';
    else if (notes.includes('Restaurado')) title = 'Restaurado da Lixeira';

    itemDiv.innerHTML = `
      <div class="timeline-content">
        <span class="timeline-date">${h.date}</span>
        <div class="timeline-title">${title}</div>
        <div class="timeline-notes">${notes}</div>
        <div class="timeline-actor">${h.actor || 'Sistema'}</div>
      </div>
    `;
    historyTimeline.appendChild(itemDiv);
  });
  historyModal.style.display = 'flex';
}

// ─── CELULARES (tabela "celulares" no Supabase, via /api/celulares) ────────────
let currentCelularFilter: 'all' | 'contrato' | Celular['status'] = 'all';
const celularSort: SortState = { column: 'imei', direction: 'asc' };
const CELULAR_STATUS_ORDER: Celular['status'][] = ['ativo', 'estoque', 'defeito', 'perdido', 'devolvido'];
function celularSortKey(c: Celular, column: string): SortKey {
  switch (column) {
    case 'situacao':     return CELULAR_STATUS_ORDER.indexOf(c.status);
    case 'contrato':     return textSortKey(contractName(c));
    case 'fim_contrato': return fimSortKey(c);
    case 'valor_mensal': return c.valor_mensal ?? null;
    case 'model':        return textSortKey(shortModel(c.model || ''));
    case 'user':         return textSortKey(c.user);
    default:             return textSortKey(c.imei);
  }
}
document.querySelectorAll('.celular-stat-card').forEach(card => {
  card.addEventListener('click', (e) => {
    const btn = e.currentTarget as HTMLElement;
    document.querySelector('.celular-stat-card.active')?.classList.remove('active');
    btn.classList.add('active');
    currentCelularFilter = btn.dataset.status as typeof currentCelularFilter;
    renderCelularesTable();
  });
});

async function loadCelulares() {
  try {
    celulares = await fetchCelulares();
    renderCelularesTable();
  } catch (err: any) {
    console.error('Erro ao carregar celulares:', err);
  }
}

addCelularBtn.addEventListener('click', () => {
  editingCelularId = null;
  celularModalTitle.textContent = 'Adicionar Celular';
  celularForm.reset();
  fillContractInputs('celular-form', null);
  updateCelularUserFieldVisibility();
  celularModal.style.display = 'flex';
});
setupContractInputs('celular-form', document.getElementById('celular-form-imei') as HTMLInputElement);
celularCloseModal.addEventListener('click', () => { celularModal.style.display = 'none'; celularForm.reset(); });

function celularStatusFromForm(value: FormDataEntryValue | null): Celular['status'] {
  return value === 'estoque' ? 'estoque' : value === 'devolvido' ? 'devolvido' : value === 'defeito' ? 'defeito' : value === 'perdido' ? 'perdido' : 'ativo';
}

// Protocolo: Estoque/Devolvido/Perdido nunca mantêm um usuário vinculado — o campo some imediatamente.
function celularClearsUser(status: Celular['status']): boolean {
  return status === 'estoque' || status === 'devolvido' || status === 'perdido';
}
function updateCelularUserFieldVisibility() {
  celularFormUserGroup.style.display = celularClearsUser(celularStatusFromForm(celularFormStatus.value)) ? 'none' : '';
}
celularFormStatus.addEventListener('change', updateCelularUserFieldVisibility);

celularForm.addEventListener('submit', async (e) => {
  e.preventDefault();
  const submitBtn = celularForm.querySelector('button[type=submit]') as HTMLButtonElement;
  setLoading(submitBtn, true, 'Salvar');
  const formData = new FormData(celularForm);
  const oldCelular = editingCelularId ? celulares.find(c => c.id === editingCelularId) : null;
  const status = celularStatusFromForm(formData.get('status'));
  const celular: Celular = {
    id: editingCelularId || crypto.randomUUID(),
    imei: (formData.get('imei') as string).trim(),
    model: (formData.get('model') as string || '').trim(),
    user: celularClearsUser(status) ? '' : (formData.get('user') as string || '').trim(),
    status,
    notes: (formData.get('notes') as string || '').trim(),
    ...readContractInputs('celular-form'),
    history: oldCelular ? [...oldCelular.history] : []
  };

  if (!oldCelular) {
    celular.history.push({ date: today(), user: celular.status, notes: 'Cadastro inicial do ativo', actor: currentUserEmail });
  } else {
    const changes: string[] = [];
    if (oldCelular.imei !== celular.imei)     changes.push(`IMEI: ${oldCelular.imei} ➔ ${celular.imei}`);
    if (oldCelular.model !== celular.model)   changes.push(`Modelo: ${oldCelular.model} ➔ ${celular.model}`);
    if (oldCelular.user !== celular.user)     changes.push(`Usuário: ${oldCelular.user || '-'} ➔ ${celular.user || '-'}`);
    if (oldCelular.status !== celular.status) changes.push(`Situação: ${oldCelular.status} ➔ ${celular.status}`);
    if (oldCelular.notes !== celular.notes)   changes.push('Notas alteradas');
    changes.push(...contractChanges(oldCelular, celular as ContractFields));
    if (changes.length > 0) {
      celular.history.push({ date: today(), user: celular.status, notes: `Alterações: ${changes.join(' | ')}`, actor: currentUserEmail });
    }
  }

  if (editingCelularId) {
    const idx = celulares.findIndex(c => c.id === editingCelularId);
    if (idx >= 0) celulares[idx] = celular;
  } else {
    celulares.push(celular);
  }
  try {
    await saveCelulares(celulares);
    await loadCelulares(); // recarrega para mostrar o que ficou gravado no banco
    celularModal.style.display = 'none';
    celularForm.reset();
  } catch (err: any) {
    alert('Erro ao salvar: ' + err.message);
  } finally {
    setLoading(submitBtn, false, 'Salvar');
  }
});

function startEditCelular(id: string) {
  const c = celulares.find(x => x.id === id); if (!c) return;
  editingCelularId = id;
  celularModalTitle.textContent = 'Editar Celular';
  (document.getElementById('celular-form-imei')   as HTMLInputElement).value = c.imei;
  (document.getElementById('celular-form-model')  as HTMLInputElement).value = c.model;
  (document.getElementById('celular-form-status') as HTMLSelectElement).value = c.status;
  (document.getElementById('celular-form-user')   as HTMLInputElement).value = c.user;
  (document.getElementById('celular-form-notes')  as HTMLTextAreaElement).value = c.notes;
  fillContractInputs('celular-form', c);
  updateCelularUserFieldVisibility();
  celularModal.style.display = 'flex';
}

async function markCelularBroken(id: string) {
  if (!confirm('Marcar como defeito?')) return;
  const c = celulares.find(x => x.id === id); if (!c) return;
  c.status = 'defeito';
  c.history.push({ date: today(), user: 'defeito', notes: 'Defeito', actor: currentUserEmail });
  try {
    await saveCelulares(celulares);
    await loadCelulares();
  } catch (err: any) {
    alert('Erro ao salvar: ' + err.message);
  }
}

async function markCelularReturned(id: string) {
  const reason = prompt('Motivo da devolução:'); if (!reason) return;
  const c = celulares.find(x => x.id === id); if (!c) return;
  c.status = 'devolvido';
  c.user = '';
  c.history.push({ date: today(), user: 'devolvido', notes: reason, actor: currentUserEmail });
  try {
    await saveCelulares(celulares);
    await loadCelulares();
  } catch (err: any) {
    alert('Erro ao salvar: ' + err.message);
  }
}

async function markCelularEstoque(id: string) {
  const c = celulares.find(x => x.id === id); if (!c) return;
  c.status = 'estoque';
  c.user = '';
  c.history.push({ date: today(), user: 'estoque', notes: 'Retornou ao estoque', actor: currentUserEmail });
  try {
    await saveCelulares(celulares);
    await loadCelulares();
  } catch (err: any) {
    alert('Erro ao salvar: ' + err.message);
  }
}

async function markCelularLost(id: string) {
  if (!confirm('Marcar este celular como perdido?')) return;
  const c = celulares.find(x => x.id === id); if (!c) return;
  c.status = 'perdido';
  c.user = '';
  c.history.push({ date: today(), user: 'perdido', notes: 'Marcado como perdido', actor: currentUserEmail });
  try {
    await saveCelulares(celulares);
    await loadCelulares();
  } catch (err: any) {
    alert('Erro ao salvar: ' + err.message);
  }
}

async function deleteCelular(id: string) {
  if (!confirm('Excluir este celular?')) return;
  celulares = celulares.filter(c => c.id !== id);
  try {
    await saveCelulares(celulares);
    await loadCelulares();
  } catch (err: any) {
    alert('Erro ao salvar: ' + err.message);
  }
}

function showCelularHistory(id: string) {
  const c = celulares.find(x => x.id === id); if (!c) return;
  historySerialTitle.textContent = `${c.model || 'Celular'} — IMEI: ${c.imei}`;
  historyTimeline.innerHTML = '';

  const sortedHistory = [...c.history].reverse();
  sortedHistory.forEach(h => {
    const itemDiv = document.createElement('div');
    itemDiv.className = 'timeline-item';

    const notes = h.notes || '';
    let title = 'Atualização';
    if (notes.includes('Cadastro')) title = 'Cadastro Inicial';
    else if (notes.includes('Alterações')) title = 'Edição de Ativo';
    else if (notes.includes('Defeito')) title = 'Registro de Defeito';
    else if (h.user === 'devolvido') title = 'Devolução de Equipamento';
    else if (h.user === 'estoque') title = 'Retorno ao Estoque';

    itemDiv.innerHTML = `
      <div class="timeline-content">
        <span class="timeline-date">${h.date}</span>
        <div class="timeline-title">${title}</div>
        <div class="timeline-notes">${notes}</div>
        <div class="timeline-actor">${h.actor || 'Sistema'}</div>
      </div>
    `;
    historyTimeline.appendChild(itemDiv);
  });
  historyModal.style.display = 'flex';
}

function renderCelularesTable() {
  celularesBody.innerHTML = '';
  celularActionDropdownsRoot.innerHTML = '';
  // Devolvidos ficam na aba "Devolvidos"
  const comEmpresa = celulares.filter(c => c.status !== 'devolvido');
  const total = comEmpresa.length;
  const ativos = comEmpresa.filter(c => c.status === 'ativo').length;
  const noContrato = comEmpresa.filter(c => c.contrato);
  const estoque = comEmpresa.filter(c => c.status === 'estoque').length;
  const defeito = comEmpresa.filter(c => c.status === 'defeito').length;
  const perdidos = comEmpresa.filter(c => c.status === 'perdido').length;
  celularTotalCount.textContent = String(total);
  celularAtivosCount.textContent = String(ativos);
  celularContratoCount.textContent = String(noContrato.length);
  celularContratoValue.textContent = `${formatValor(noContrato.reduce((s, c) => s + (c.valor_mensal || 0), 0))}/mês`;
  celularEstoqueCount.textContent = String(estoque);
  celularDefeitoCount.textContent = String(defeito);
  celularPerdidosCount.textContent = String(perdidos);
  renderDevolvidos();
  renderContractSummary('celular-contract-summary', celulares.filter(c => c.status !== 'devolvido'));

  const query = celularSearchInput.value.toLowerCase().trim();
  let visibleCelulares = currentCelularFilter === 'all' ? comEmpresa
    : currentCelularFilter === 'contrato' ? noContrato
    : comEmpresa.filter(c => c.status === currentCelularFilter);
  fillFimFilter(celularFimFilter, comEmpresa);
  visibleCelulares = sortBy(visibleCelulares.filter(c => matchesFimFilter(c, celularFimFilter.value)), celularSort, celularSortKey);
  bindSortHeaders(document.querySelector('#celulares-table thead') as HTMLElement, celularSort, renderCelularesTable);
  if (query) visibleCelulares = visibleCelulares.filter(c =>
    c.imei.toLowerCase().includes(query) ||
    (c.user && c.user.toLowerCase().includes(query)) ||
    (c.model && c.model.toLowerCase().includes(query))
  );

  celularesEmpty.style.display = visibleCelulares.length === 0 ? 'block' : 'none';
  celularesEmpty.textContent = total === 0
    ? 'Nenhum celular cadastrado ainda. Clique em "Adicionar Celular" para começar.'
    : 'Nenhum celular encontrado para essa pesquisa.';

  visibleCelulares.forEach(c => {
    const tr = document.createElement('tr');
    tr.dataset.id = c.id;

    const tdImei = document.createElement('td'); tdImei.className = 'col-serial'; tdImei.textContent = c.imei;
    const tdModel = modelCell(c.model);
    const tdUser = document.createElement('td'); tdUser.className = 'col-wide'; tdUser.textContent = c.user || '-';

    const statusClassMap: Record<Celular['status'], string> = {
      ativo: 'status-in-use', estoque: 'status-in-stock', devolvido: 'status-warranty', defeito: 'status-broken', perdido: 'status-lost'
    };
    const statusTextMap: Record<Celular['status'], string> = {
      ativo: 'Ativo', estoque: 'Estoque', devolvido: 'Devolvido', defeito: 'Defeito', perdido: 'Perdido'
    };
    const tdStatus = document.createElement('td');
    tdStatus.className = 'col-center';
    const badge = document.createElement('span');
    badge.className = `status-badge ${statusClassMap[c.status]}`;
    badge.textContent = statusTextMap[c.status];
    tdStatus.appendChild(badge);

    const tdActions = document.createElement('td');
    tdActions.className = 'col-actions';
    const actionsWrapper = document.createElement('div');
    actionsWrapper.className = 'actions-wrapper';

    const trigger = document.createElement('button');
    trigger.className = 'btn-actions-trigger';
    trigger.textContent = '⋮';

    const dropdown = document.createElement('div');
    dropdown.className = 'actions-dropdown';

    const historyBtn = document.createElement('button');
    historyBtn.className = 'dropdown-item';
    historyBtn.textContent = 'Histórico';
    historyBtn.onclick = () => showCelularHistory(c.id);

    const editBtn = document.createElement('button');
    editBtn.className = 'dropdown-item';
    editBtn.textContent = 'Editar';
    editBtn.onclick = () => startEditCelular(c.id);

    const stockBtn = document.createElement('button');
    stockBtn.className = 'dropdown-item';
    stockBtn.textContent = 'Voltar ao Estoque';
    stockBtn.onclick = () => markCelularEstoque(c.id);

    const brokenBtn = document.createElement('button');
    brokenBtn.className = 'dropdown-item';
    brokenBtn.textContent = 'Defeito';
    brokenBtn.onclick = () => markCelularBroken(c.id);

    const returnBtn = document.createElement('button');
    returnBtn.className = 'dropdown-item';
    returnBtn.textContent = 'Devolver';
    returnBtn.onclick = () => markCelularReturned(c.id);

    const lostBtn = document.createElement('button');
    lostBtn.className = 'dropdown-item';
    lostBtn.textContent = 'Perdido';
    lostBtn.onclick = () => markCelularLost(c.id);

    const divider = document.createElement('div');
    divider.className = 'dropdown-divider';

    const deleteBtn = document.createElement('button');
    deleteBtn.className = 'dropdown-item btn-danger-text';
    deleteBtn.textContent = 'Excluir';
    deleteBtn.onclick = () => deleteCelular(c.id);

    dropdown.append(historyBtn, editBtn, ...(c.status === 'estoque' ? [] : [stockBtn]), brokenBtn, returnBtn, lostBtn, divider, deleteBtn);
    trigger.onclick = (e) => {
      e.stopPropagation();
      document.querySelectorAll('.actions-dropdown.show').forEach(d => { if (d !== dropdown) d.classList.remove('show'); });
      dropdown.classList.toggle('show');
      if (dropdown.classList.contains('show')) positionActionsDropdown(trigger, dropdown);
    };
    actionsWrapper.append(trigger);
    tdActions.appendChild(actionsWrapper);
    celularActionDropdownsRoot.appendChild(dropdown);

    tr.append(tdImei, tdModel, tdUser, ...contractCells(c), tdStatus, tdActions);
    celularesBody.appendChild(tr);
  });
}

celularSearchInput.addEventListener('input', renderCelularesTable);
celularFimFilter.addEventListener('change', renderCelularesTable);

// ─── MONITORES (tabela "monitores" no Supabase, via /api/monitores) ────────────
let currentMonitorFilter: 'all' | Monitor['status'] = 'all';
const monitorSort: SortState = { column: 'serial', direction: 'asc' };
const MONITOR_STATUS_ORDER: Monitor['status'][] = ['ativo', 'estoque', 'defeito', 'perdido'];
function monitorSortKey(m: Monitor, column: string): SortKey {
  switch (column) {
    case 'situacao':     return MONITOR_STATUS_ORDER.indexOf(m.status);
    case 'contrato':     return textSortKey(contractName(m));
    case 'fim_contrato': return fimSortKey(m);
    case 'valor_mensal': return m.valor_mensal ?? null;
    case 'model':        return textSortKey(shortModel(m.model || ''));
    case 'user':         return textSortKey(m.user);
    default:             return textSortKey(m.serial);
  }
}
document.querySelectorAll('.monitor-stat-card').forEach(card => {
  card.addEventListener('click', (e) => {
    const btn = e.currentTarget as HTMLElement;
    document.querySelector('.monitor-stat-card.active')?.classList.remove('active');
    btn.classList.add('active');
    currentMonitorFilter = btn.dataset.status as 'all' | Monitor['status'];
    renderMonitoresTable();
  });
});

async function loadMonitores() {
  try {
    monitores = await fetchMonitores();
    renderMonitoresTable();
  } catch (err: any) {
    console.error('Erro ao carregar monitores:', err);
  }
}

addMonitorBtn.addEventListener('click', () => {
  editingMonitorId = null;
  monitorModalTitle.textContent = 'Adicionar Monitor';
  monitorForm.reset();
  fillContractInputs('monitor-form', null);
  updateMonitorUserFieldVisibility();
  monitorModal.style.display = 'flex';
});
setupContractInputs('monitor-form', document.getElementById('monitor-form-serial') as HTMLInputElement);
monitorCloseModal.addEventListener('click', () => { monitorModal.style.display = 'none'; monitorForm.reset(); });

function monitorStatusFromForm(value: FormDataEntryValue | null): Monitor['status'] {
  return value === 'estoque' ? 'estoque' : value === 'defeito' ? 'defeito' : value === 'perdido' ? 'perdido' : 'ativo';
}

// Como nos celulares: em Estoque ou Perdido o monitor não fica com ninguém, então o campo some
function monitorClearsUser(status: Monitor['status']): boolean {
  return status === 'estoque' || status === 'perdido';
}
const monitorFormStatus = document.getElementById('monitor-form-status') as HTMLSelectElement;
const monitorFormUserGroup = (document.getElementById('monitor-form-user') as HTMLInputElement).closest('.form-group') as HTMLElement;
function updateMonitorUserFieldVisibility() {
  monitorFormUserGroup.style.display = monitorClearsUser(monitorStatusFromForm(monitorFormStatus.value)) ? 'none' : '';
}
monitorFormStatus.addEventListener('change', updateMonitorUserFieldVisibility);

monitorForm.addEventListener('submit', async (e) => {
  e.preventDefault();
  const submitBtn = monitorForm.querySelector('button[type=submit]') as HTMLButtonElement;
  setLoading(submitBtn, true, 'Salvar');
  const formData = new FormData(monitorForm);
  const oldMonitor = editingMonitorId ? monitores.find(m => m.id === editingMonitorId) : null;
  const status = monitorStatusFromForm(formData.get('status'));
  const monitor: Monitor = {
    id: editingMonitorId || crypto.randomUUID(),
    serial: (formData.get('serial') as string).trim(),
    model: (formData.get('model') as string || '').trim(),
    user: monitorClearsUser(status) ? '' : (formData.get('user') as string || '').trim(),
    status,
    notes: (formData.get('notes') as string || '').trim(),
    ...readContractInputs('monitor-form'),
    history: oldMonitor ? [...oldMonitor.history] : []
  };

  if (!oldMonitor) {
    monitor.history.push({ date: today(), user: monitor.status, notes: 'Cadastro inicial do ativo', actor: currentUserEmail });
  } else {
    const changes: string[] = [];
    if (oldMonitor.serial !== monitor.serial) changes.push(`Série: ${oldMonitor.serial} ➔ ${monitor.serial}`);
    if (oldMonitor.model !== monitor.model)   changes.push(`Modelo: ${oldMonitor.model} ➔ ${monitor.model}`);
    if ((oldMonitor.user || '') !== monitor.user) changes.push(`Usuário: ${oldMonitor.user || '-'} ➔ ${monitor.user || '-'}`);
    if (oldMonitor.status !== monitor.status) changes.push(`Situação: ${oldMonitor.status} ➔ ${monitor.status}`);
    if (oldMonitor.notes !== monitor.notes)   changes.push('Notas alteradas');
    changes.push(...contractChanges(oldMonitor, monitor as ContractFields));
    if (changes.length > 0) {
      monitor.history.push({ date: today(), user: monitor.status, notes: `Alterações: ${changes.join(' | ')}`, actor: currentUserEmail });
    }
  }

  if (editingMonitorId) {
    const idx = monitores.findIndex(m => m.id === editingMonitorId);
    if (idx >= 0) monitores[idx] = monitor;
  } else {
    monitores.push(monitor);
  }
  try {
    await saveMonitores(monitores);
    await loadMonitores(); // recarrega para mostrar o que ficou gravado no banco
    monitorModal.style.display = 'none';
    monitorForm.reset();
  } catch (err: any) {
    alert('Erro ao salvar: ' + err.message);
  } finally {
    setLoading(submitBtn, false, 'Salvar');
  }
});

function startEditMonitor(id: string) {
  const m = monitores.find(x => x.id === id); if (!m) return;
  editingMonitorId = id;
  monitorModalTitle.textContent = 'Editar Monitor';
  (document.getElementById('monitor-form-serial') as HTMLInputElement).value = m.serial;
  (document.getElementById('monitor-form-model')  as HTMLInputElement).value = m.model;
  (document.getElementById('monitor-form-status') as HTMLSelectElement).value = m.status;
  (document.getElementById('monitor-form-user')   as HTMLInputElement).value = m.user || '';
  (document.getElementById('monitor-form-notes')  as HTMLTextAreaElement).value = m.notes;
  fillContractInputs('monitor-form', m);
  updateMonitorUserFieldVisibility();
  monitorModal.style.display = 'flex';
}

async function markMonitorDefeito(id: string) {
  if (!confirm('Marcar como defeito / manutenção?')) return;
  const m = monitores.find(x => x.id === id); if (!m) return;
  m.status = 'defeito';
  m.history.push({ date: today(), user: 'defeito', notes: 'Defeito / Manutenção', actor: currentUserEmail });
  try {
    await saveMonitores(monitores);
    await loadMonitores();
  } catch (err: any) {
    alert('Erro ao salvar: ' + err.message);
  }
}

async function markMonitorEstoque(id: string) {
  const m = monitores.find(x => x.id === id); if (!m) return;
  m.status = 'estoque';
  m.user = '';
  m.history.push({ date: today(), user: 'estoque', notes: 'Retornou ao estoque', actor: currentUserEmail });
  try {
    await saveMonitores(monitores);
    await loadMonitores();
  } catch (err: any) {
    alert('Erro ao salvar: ' + err.message);
  }
}

async function markMonitorLost(id: string) {
  if (!confirm('Marcar este monitor como perdido?')) return;
  const m = monitores.find(x => x.id === id); if (!m) return;
  m.status = 'perdido';
  m.user = '';
  m.history.push({ date: today(), user: 'perdido', notes: 'Marcado como perdido', actor: currentUserEmail });
  try {
    await saveMonitores(monitores);
    await loadMonitores();
  } catch (err: any) {
    alert('Erro ao salvar: ' + err.message);
  }
}

async function deleteMonitor(id: string) {
  if (!confirm('Excluir este monitor?')) return;
  monitores = monitores.filter(m => m.id !== id);
  try {
    await saveMonitores(monitores);
    await loadMonitores();
  } catch (err: any) {
    alert('Erro ao salvar: ' + err.message);
  }
}

function showMonitorHistory(id: string) {
  const m = monitores.find(x => x.id === id); if (!m) return;
  historySerialTitle.textContent = `${m.model || 'Monitor'} — Série: ${m.serial}`;
  historyTimeline.innerHTML = '';

  const sortedHistory = [...m.history].reverse();
  sortedHistory.forEach(h => {
    const itemDiv = document.createElement('div');
    itemDiv.className = 'timeline-item';

    const notes = h.notes || '';
    let title = 'Atualização';
    if (notes.includes('Cadastro')) title = 'Cadastro Inicial';
    else if (notes.includes('Alterações')) title = 'Edição de Ativo';
    else if (notes.includes('Defeito')) title = 'Registro de Defeito';
    else if (h.user === 'estoque') title = 'Retorno ao Estoque';

    itemDiv.innerHTML = `
      <div class="timeline-content">
        <span class="timeline-date">${h.date}</span>
        <div class="timeline-title">${title}</div>
        <div class="timeline-notes">${notes}</div>
        <div class="timeline-actor">${h.actor || 'Sistema'}</div>
      </div>
    `;
    historyTimeline.appendChild(itemDiv);
  });
  historyModal.style.display = 'flex';
}

function renderMonitoresTable() {
  monitoresBody.innerHTML = '';
  monitorActionDropdownsRoot.innerHTML = '';
  const total = monitores.length;
  const ativos = monitores.filter(m => m.status === 'ativo').length;
  const estoque = monitores.filter(m => m.status === 'estoque').length;
  const defeito = monitores.filter(m => m.status === 'defeito').length;
  const perdidos = monitores.filter(m => m.status === 'perdido').length;
  monitorTotalCount.textContent = String(total);
  monitorAtivosCount.textContent = String(ativos);
  monitorEstoqueCount.textContent = String(estoque);
  monitorDefeitoCount.textContent = String(defeito);
  monitorPerdidosCount.textContent = String(perdidos);
  renderContractSummary('monitor-contract-summary', monitores);

  const query = monitorSearchInput.value.toLowerCase().trim();
  let visibleMonitores = currentMonitorFilter === 'all'
    ? monitores
    : monitores.filter(m => m.status === currentMonitorFilter);
  fillFimFilter(monitorFimFilter, monitores);
  visibleMonitores = sortBy(visibleMonitores.filter(m => matchesFimFilter(m, monitorFimFilter.value)), monitorSort, monitorSortKey);
  bindSortHeaders(document.querySelector('#monitores-table thead') as HTMLElement, monitorSort, renderMonitoresTable);
  if (query) visibleMonitores = visibleMonitores.filter(m =>
    m.serial.toLowerCase().includes(query) ||
    (m.user && m.user.toLowerCase().includes(query)) ||
    (m.model && m.model.toLowerCase().includes(query))
  );

  monitoresEmpty.style.display = visibleMonitores.length === 0 ? 'block' : 'none';
  monitoresEmpty.textContent = total === 0
    ? 'Nenhum monitor cadastrado ainda. Clique em "Adicionar Monitor" para começar.'
    : 'Nenhum monitor encontrado para essa pesquisa.';

  visibleMonitores.forEach(m => {
    const tr = document.createElement('tr');
    tr.dataset.id = m.id;

    const tdSerial = document.createElement('td'); tdSerial.className = 'col-serial'; tdSerial.textContent = m.serial;
    const tdModel  = modelCell(m.model);
    const tdUser   = document.createElement('td'); tdUser.className = 'col-wide'; tdUser.textContent = m.user || '-';

    const statusClassMap: Record<Monitor['status'], string> = {
      ativo: 'status-in-use', estoque: 'status-in-stock', defeito: 'status-broken', perdido: 'status-lost'
    };
    const statusTextMap: Record<Monitor['status'], string> = {
      ativo: 'Ativo', estoque: 'Estoque', defeito: 'Defeito / Manutenção', perdido: 'Perdido'
    };
    const tdStatus = document.createElement('td');
    tdStatus.className = 'col-center';
    const badge = document.createElement('span');
    badge.className = `status-badge ${statusClassMap[m.status]}`;
    badge.textContent = statusTextMap[m.status];
    tdStatus.appendChild(badge);

    const tdActions = document.createElement('td');
    tdActions.className = 'col-actions';
    const actionsWrapper = document.createElement('div');
    actionsWrapper.className = 'actions-wrapper';

    const trigger = document.createElement('button');
    trigger.className = 'btn-actions-trigger';
    trigger.textContent = '⋮';

    const dropdown = document.createElement('div');
    dropdown.className = 'actions-dropdown';

    const historyBtn = document.createElement('button');
    historyBtn.className = 'dropdown-item';
    historyBtn.textContent = 'Histórico';
    historyBtn.onclick = () => showMonitorHistory(m.id);

    const editBtn = document.createElement('button');
    editBtn.className = 'dropdown-item';
    editBtn.textContent = 'Editar';
    editBtn.onclick = () => startEditMonitor(m.id);

    const brokenBtn = document.createElement('button');
    brokenBtn.className = 'dropdown-item';
    brokenBtn.textContent = 'Defeito / Manutenção';
    brokenBtn.onclick = () => markMonitorDefeito(m.id);

    const stockBtn = document.createElement('button');
    stockBtn.className = 'dropdown-item';
    stockBtn.textContent = 'Voltar ao Estoque';
    stockBtn.onclick = () => markMonitorEstoque(m.id);

    const lostBtn = document.createElement('button');
    lostBtn.className = 'dropdown-item';
    lostBtn.textContent = 'Perdido';
    lostBtn.onclick = () => markMonitorLost(m.id);

    const divider = document.createElement('div');
    divider.className = 'dropdown-divider';

    const deleteBtn = document.createElement('button');
    deleteBtn.className = 'dropdown-item btn-danger-text';
    deleteBtn.textContent = 'Excluir';
    deleteBtn.onclick = () => deleteMonitor(m.id);

    dropdown.append(historyBtn, editBtn, brokenBtn, stockBtn, lostBtn, divider, deleteBtn);
    trigger.onclick = (e) => {
      e.stopPropagation();
      document.querySelectorAll('.actions-dropdown.show').forEach(d => { if (d !== dropdown) d.classList.remove('show'); });
      dropdown.classList.toggle('show');
      if (dropdown.classList.contains('show')) positionActionsDropdown(trigger, dropdown);
    };
    actionsWrapper.append(trigger);
    tdActions.appendChild(actionsWrapper);
    monitorActionDropdownsRoot.appendChild(dropdown);

    tr.append(tdSerial, tdModel, tdUser, ...contractCells(m), tdStatus, tdActions);
    monitoresBody.appendChild(tr);
  });
}

monitorSearchInput.addEventListener('input', renderMonitoresTable);
monitorFimFilter.addEventListener('change', renderMonitoresTable);

// ─── DEVOLVIDOS (notebooks e celulares que já voltaram para a locadora) ─────────
function lastHistoryDate(history: { date: string, user: string }[], match: (user: string) => boolean): string {
  const h = [...(history || [])].reverse().find(x => match((x.user || '').toLowerCase()));
  return h?.date || '-';
}

function renderDevolvidos() {
  if (!devolvidosBody) return;
  type Row = { tipo: string, serial: string, model: string, data: string, notes: string, history: () => void, edit: () => void };
  const rows: Row[] = [
    ...inventory.filter(i => !i.is_deleted && i.user.toLowerCase().includes('devolvid')).map(i => ({
      tipo: 'Notebook', serial: i.serial, model: i.model,
      data: i.return_date && i.return_date !== '-' ? i.return_date : lastHistoryDate(i.history, u => u.includes('devolvid')),
      notes: i.notes || '', history: () => showHistory(i.id), edit: () => startEdit(i.id),
    })),
    ...celulares.filter(c => c.status === 'devolvido').map(c => ({
      tipo: 'Celular', serial: c.imei, model: c.model,
      data: lastHistoryDate(c.history, u => u === 'devolvido'),
      notes: c.notes || '', history: () => showCelularHistory(c.id), edit: () => startEditCelular(c.id),
    })),
  ];

  const summary = document.getElementById('devolvidos-summary');
  if (summary) {
    const nb = rows.filter(r => r.tipo === 'Notebook').length;
    summary.textContent = `${rows.length} equipamentos devolvidos · ${nb} notebooks · ${rows.length - nb} celulares (não contam nos totais nem no valor do contrato)`;
  }

  const query = devolvidosSearch.value.toLowerCase().trim();
  const visible = query
    ? rows.filter(r => [r.serial, r.model, shortModel(r.model), r.notes].some(t => t.toLowerCase().includes(query)))
    : rows;

  devolvidosBody.innerHTML = '';
  devolvidosEmpty.style.display = visible.length ? 'none' : 'block';
  devolvidosEmpty.textContent = rows.length ? 'Nenhum devolvido encontrado para essa pesquisa.' : 'Nenhum equipamento devolvido.';

  visible.forEach(r => {
    const tr = document.createElement('tr');
    const tdTipo = document.createElement('td'); tdTipo.textContent = r.tipo;
    const tdSerial = document.createElement('td'); tdSerial.className = 'col-serial'; tdSerial.textContent = r.serial;
    const tdModel = modelCell(r.model);
    const tdData = document.createElement('td'); tdData.className = 'col-center col-date'; tdData.textContent = r.data;
    const tdNotes = document.createElement('td'); tdNotes.textContent = r.notes || '-'; tdNotes.className = 'devolvidos-notes';
    const tdActions = document.createElement('td');
    tdActions.className = 'col-actions';
    const btnHist = document.createElement('button');
    btnHist.className = 'btn devolvidos-action'; btnHist.textContent = 'Histórico'; btnHist.onclick = r.history;
    tdActions.append(btnHist);
    if (canEdit()) {
      const btnEdit = document.createElement('button');
      btnEdit.className = 'btn devolvidos-action'; btnEdit.textContent = 'Editar'; btnEdit.onclick = r.edit;
      tdActions.append(btnEdit);
    }
    tr.append(tdTipo, tdSerial, tdModel, tdData, tdNotes, tdActions);
    devolvidosBody.appendChild(tr);
  });
}
devolvidosSearch.addEventListener('input', renderDevolvidos);

// ─── RELATÓRIO E LEMBRETES (src/protocolo.ts) ──────────────────────────────────
const protocoloUi = initProtocolo({
  podeEditar: canEdit,
  equipamentos: () => [
    ...inventory.filter(i => !i.is_deleted).map(i => ({
      tipo: 'notebook' as const, serie: i.serial, descricao: `${shortModel(i.model)} · ${i.user}`,
      contrato: i.contrato || '', fim_contrato: i.fim_contrato || '', valor_mensal: i.valor_mensal ?? null,
      devolvido: i.user.toLowerCase().includes('devolvid'),
    })),
    ...celulares.map(c => ({
      tipo: 'celular' as const, serie: c.imei, descricao: `${shortModel(c.model)} · ${c.user || '-'}`,
      contrato: c.contrato || '', fim_contrato: c.fim_contrato || '', valor_mensal: c.valor_mensal ?? null,
      devolvido: c.status === 'devolvido',
    })),
    ...monitores.map(m => ({
      tipo: 'monitor' as const, serie: m.serial, descricao: `${shortModel(m.model)} · ${m.user || '-'}`,
      contrato: m.contrato || '', fim_contrato: m.fim_contrato || '', valor_mensal: m.valor_mensal ?? null,
      devolvido: false,
    })),
  ],
});

const documentosUi = initDocumentos({ podeEditar: () => canEdit() });

// ─── Arrastar linhas para os cards de situação (src/arrastar.ts) ─────────────────
// "Em uso"/"Ativos" abre a edição já nessa situação, porque falta o nome de quem usa.
function alvo(painel: string, status: string, acao: (id: string) => void, aceita?: (id: string) => boolean): AlvoDeArraste {
  return { el: document.querySelector(`#${painel} .stat-card[data-status="${status}"]`) as HTMLElement, acao, aceita };
}
const abaDevolvidos = document.getElementById('tab-devolvidos') as HTMLElement;

tornarArrastavel({
  corpo: inventoryBody,
  podeEditar: canEdit,
  rotulo: id => {
    const i = inventory.find(x => x.id === id);
    if (!i || i.is_deleted || i.user.toLowerCase().includes('reversa:')) return null; // reversa tem fluxo próprio
    return { titulo: i.serial, detalhe: shortModel(i.model || '-') };
  },
  alvos: () => {
    const status = (id: string) => { const i = inventory.find(x => x.id === id); return i ? computeStatus(i) : null; };
    return [
      alvo('notebooks-view', 'stock', markAsStockCloud, id => status(id) !== 'stock'),
      alvo('notebooks-view', 'use', id => { startEdit(id); formStatus.value = 'use'; updateStatusFieldVisibility(); }, id => status(id) !== 'use'),
      alvo('notebooks-view', 'training', markAsTrainingCloud, id => status(id) !== 'training'),
      alvo('notebooks-view', 'broken', markAsBrokenCloud, id => status(id) !== 'broken'),
      alvo('notebooks-view', 'lost', markAsLostCloud, id => !['lost', 'sinistro'].includes(status(id) ?? '')),
      { el: abaDevolvidos, acao: markAsWarrantyCloud },
    ];
  },
});

tornarArrastavel({
  corpo: celularesBody,
  podeEditar: canEdit,
  rotulo: id => {
    const c = celulares.find(x => x.id === id);
    return c ? { titulo: c.imei, detalhe: shortModel(c.model || '-') } : null;
  },
  alvos: () => {
    const outra = (s: Celular['status']) => (id: string) => celulares.find(x => x.id === id)?.status !== s;
    return [
      alvo('celulares-view', 'ativo', id => {
        startEditCelular(id);
        celularFormStatus.value = 'ativo';
        updateCelularUserFieldVisibility();
      }, outra('ativo')),
      alvo('celulares-view', 'estoque', markCelularEstoque, outra('estoque')),
      alvo('celulares-view', 'defeito', markCelularBroken, outra('defeito')),
      alvo('celulares-view', 'perdido', markCelularLost, outra('perdido')),
      { el: abaDevolvidos, acao: markCelularReturned },
    ];
  },
});

tornarArrastavel({
  corpo: monitoresBody,
  podeEditar: canEdit,
  rotulo: id => {
    const m = monitores.find(x => x.id === id);
    return m ? { titulo: m.serial, detalhe: shortModel(m.model || '-') } : null;
  },
  alvos: () => {
    const outra = (s: Monitor['status']) => (id: string) => monitores.find(x => x.id === id)?.status !== s;
    return [
      alvo('monitores-view', 'ativo', id => {
        startEditMonitor(id);
        monitorFormStatus.value = 'ativo';
        updateMonitorUserFieldVisibility();
      }, outra('ativo')),
      alvo('monitores-view', 'estoque', markMonitorEstoque, outra('estoque')),
      alvo('monitores-view', 'defeito', markMonitorDefeito, outra('defeito')),
      alvo('monitores-view', 'perdido', markMonitorLost, outra('perdido')),
    ];
  },
});

// ─── VIEW TABS (Notebooks / Celulares) ─────────────────────────────────────────
document.querySelectorAll<HTMLButtonElement>('.tab-btn').forEach(tab => {
  tab.addEventListener('click', () => {
    document.querySelector('.tab-btn.active')?.classList.remove('active');
    tab.classList.add('active');
    const targetId = tab.dataset.view!;
    document.querySelectorAll<HTMLElement>('.view-panel').forEach(panel => {
      panel.style.display = panel.id === targetId ? 'block' : 'none';
    });
    // Importar Excel só existe para notebooks; exportar vale para notebooks, celulares e monitores
    const isNotebooksView = targetId === 'notebooks-view';
    uploadTrigger.style.display = isNotebooksView && canEdit() ? '' : 'none';
    const exportLabel: Record<string, string> = {
      'notebooks-view': 'Exportar Notebooks', 'celulares-view': 'Exportar Celulares', 'monitores-view': 'Exportar Monitores',
      'protocolo-view': 'Exportar Relatório'
    };
    exportBtn.textContent = exportLabel[targetId] || '';
    exportBtn.style.display = exportLabel[targetId] ? '' : 'none';
    // Recarrega ao abrir: o protocolo e os lembretes mudam com o que for feito nas outras abas
    if (targetId === 'protocolo-view') protocoloUi.abrirProtocolo();
    if (targetId === 'lembretes-view') protocoloUi.abrirLembretes();
    if (targetId === 'documentos-view') documentosUi.abrir();
  });
});

// ─── INITIALIZATION ───────────────────────────────────────────────────────────
checkLogin();
