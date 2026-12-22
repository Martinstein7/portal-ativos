// ─── Banco (Supabase) pelo UrlFetchApp ───────────────────────────────────────────
// Mesmo banco do portal no Vite, acessado pela API REST (PostgREST) com a chave
// secreta. A URL e a chave ficam nas propriedades do script (Configurações do
// projeto → Propriedades do script), nunca no código.

export class HttpError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

/**
 * Cabeçalho com o e-mail de quem está gravando. Os gatilhos do protocolo
 * (supabase/schema.sql) o leem para registrar o autor de cada alteração.
 */
const AUTOR_HEADER = 'x-portal-autor';

// O UrlFetchApp recusa URLs longas: listas de IDs em filtros vão em lotes
const IDS_POR_LOTE = 40;

interface Pedido {
  metodo?: GoogleAppsScript.URL_Fetch.HttpMethod;
  corpo?: unknown;
  autor?: string;
  prefer?: string;
}

function conexao() {
  const props = PropertiesService.getScriptProperties();
  const url = props.getProperty('SUPABASE_URL');
  const chave = props.getProperty('SUPABASE_SERVICE_ROLE_KEY');
  if (!url || !chave) {
    throw new Error('Configure SUPABASE_URL e SUPABASE_SERVICE_ROLE_KEY em Configurações do projeto → Propriedades do script.');
  }
  return { url: url.replace(/\/+$/, ''), chave };
}

/** Chama a API REST do banco e devolve o JSON, ou lança o erro dizendo o que se tentava fazer. */
export function rest<T = unknown>(caminho: string, pedido: Pedido, oQue: string): T {
  const { url, chave } = conexao();
  const headers: Record<string, string> = { apikey: chave, Authorization: `Bearer ${chave}` };
  if (pedido.autor) headers[AUTOR_HEADER] = pedido.autor;
  if (pedido.prefer) headers.Prefer = pedido.prefer;
  const opcoes: GoogleAppsScript.URL_Fetch.URLFetchRequestOptions = {
    method: pedido.metodo || 'get',
    headers,
    muteHttpExceptions: true,
  };
  if (pedido.corpo !== undefined) {
    opcoes.contentType = 'application/json';
    opcoes.payload = JSON.stringify(pedido.corpo);
  }
  const resposta = UrlFetchApp.fetch(`${url}/rest/v1/${caminho}`, opcoes);
  const texto = resposta.getContentText();
  if (resposta.getResponseCode() >= 300) {
    let mensagem = texto;
    try { mensagem = JSON.parse(texto).message || texto; } catch { /* resposta sem JSON */ }
    throw new Error(`${oQue}: ${mensagem}`);
  }
  return (texto ? JSON.parse(texto) : null) as T;
}

// Em eq. o valor vai como está; aspas só valem dentro de listas in.(...), onde
// protegem vírgulas e parênteses (fora delas, viram parte do texto procurado)
export const filtroIgual = (coluna: string, v: string) => `${coluna}=eq.${encodeURIComponent(v)}`;
const itemDaLista = (v: string) => encodeURIComponent(`"${v.replace(/\\/g, '\\\\').replace(/"/g, '\\"')}"`);
const filtroNaLista = (ids: string[]) => `id=in.(${ids.map(itemDaLista).join(',')})`;

/** Lê a tabela inteira. O Supabase entrega no máximo 1000 linhas por consulta, então lê em páginas. */
export function selectAll<T>(tabela: string, colunas = '*'): T[] {
  const PAGINA = 1000;
  const todas: T[] = [];
  for (let de = 0; ; de += PAGINA) {
    const pagina = rest<T[]>(`${tabela}?select=${colunas}&order=id&limit=${PAGINA}&offset=${de}`, {}, `Ler ${tabela}`);
    todas.push(...pagina);
    if (pagina.length < PAGINA) return todas;
  }
}

export function selecionar<T>(tabela: string, filtro: string, colunas = '*'): T[] {
  return rest<T[]>(`${tabela}?select=${colunas}&${filtro}`, {}, `Ler ${tabela}`);
}

export function inserir(tabela: string, linhas: object | object[], autor: string, oQue: string) {
  rest(tabela, { metodo: 'post', corpo: linhas, autor, prefer: 'return=minimal' }, oQue);
}

export function upsert(tabela: string, linhas: object[], autor: string, oQue: string) {
  if (!linhas.length) return;
  rest(tabela, { metodo: 'post', corpo: linhas, autor, prefer: 'resolution=merge-duplicates,return=minimal' }, oQue);
}

/** Atualiza as linhas do filtro e devolve a chave (coluna) de cada linha alterada. */
export function atualizar(tabela: string, filtro: string, campos: object, autor: string, oQue: string, chave = 'id'): unknown[] {
  return rest(`${tabela}?${filtro}&select=${chave}`, { metodo: 'patch', corpo: campos, autor, prefer: 'return=representation' }, oQue);
}

export function excluir(tabela: string, filtro: string, autor: string, oQue: string) {
  rest(`${tabela}?${filtro}`, { metodo: 'delete', autor, prefer: 'return=minimal' }, oQue);
}

export function excluirIds(tabela: string, ids: string[], autor: string, oQue: string) {
  for (let i = 0; i < ids.length; i += IDS_POR_LOTE) excluir(tabela, filtroNaLista(ids.slice(i, i + IDS_POR_LOTE)), autor, oQue);
}

/**
 * Grava a lista inteira de uma tabela (celulares e monitores são salvos assim):
 * insere ou atualiza as linhas enviadas e depois apaga as que ficaram de fora.
 * Nessa ordem, uma falha no meio deixa linhas a mais, nunca perde nenhuma.
 */
export function substituirTabela(tabela: string, linhas: { id: string }[], autor: string) {
  upsert(tabela, linhas, autor, `Salvar ${tabela}`);
  const enviados = new Set(linhas.map(l => l.id));
  const sobrando = selectAll<{ id: string }>(tabela, 'id').map(l => l.id).filter(id => !enviados.has(id));
  excluirIds(tabela, sobrando, autor, `Salvar ${tabela}`);
}

// ─── Arquivos (Storage do Supabase) ──────────────────────────────────────────────
interface PedidoDeArquivo {
  metodo?: GoogleAppsScript.URL_Fetch.HttpMethod;
  corpo?: unknown;                        // JSON
  arquivo?: GoogleAppsScript.Base.Blob;   // envio de arquivo
}

/** Chama a API do Storage (/storage/v1/...) e devolve o JSON, ou lança o erro dizendo o que se tentava fazer. */
export function storage<T = unknown>(caminho: string, pedido: PedidoDeArquivo, oQue: string): T {
  const { url, chave } = conexao();
  const opcoes: GoogleAppsScript.URL_Fetch.URLFetchRequestOptions = {
    method: pedido.metodo || 'get',
    headers: { apikey: chave, Authorization: `Bearer ${chave}` },
    muteHttpExceptions: true,
  };
  if (pedido.arquivo) {
    opcoes.contentType = pedido.arquivo.getContentType() || 'application/octet-stream';
    opcoes.payload = pedido.arquivo.getBytes();
  } else if (pedido.corpo !== undefined) {
    opcoes.contentType = 'application/json';
    opcoes.payload = JSON.stringify(pedido.corpo);
  }
  const resposta = UrlFetchApp.fetch(`${url}/storage/v1/${caminho}`, opcoes);
  const texto = resposta.getContentText();
  if (resposta.getResponseCode() >= 300) {
    let mensagem = texto;
    try { mensagem = JSON.parse(texto).message || texto; } catch { /* resposta sem JSON */ }
    throw new Error(`${oQue}: ${mensagem}`);
  }
  return (texto ? JSON.parse(texto) : null) as T;
}

/** Baixa um arquivo do Storage e devolve o conteúdo em base64. */
export function baixarDoStorage(caminho: string, oQue: string): string {
  const { url, chave } = conexao();
  const resposta = UrlFetchApp.fetch(`${url}/storage/v1/${caminho}`, {
    headers: { apikey: chave, Authorization: `Bearer ${chave}` },
    muteHttpExceptions: true,
  });
  if (resposta.getResponseCode() >= 300) {
    const texto = resposta.getContentText();
    let mensagem = texto;
    try { mensagem = JSON.parse(texto).message || texto; } catch { /* resposta sem JSON */ }
    throw new Error(`${oQue}: ${mensagem}`);
  }
  return Utilities.base64Encode(resposta.getBlob().getBytes());
}

/** Endereço completo de um link do Storage que a API devolve sem o domínio (ex.: links assinados). */
export function enderecoDoStorage(relativo: string): string {
  return `${conexao().url}/storage/v1${relativo.startsWith('/') ? '' : '/'}${relativo}`;
}
