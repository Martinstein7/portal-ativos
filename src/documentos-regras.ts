// ─── Documentos (aba Documentos): regras comuns aos dois servidores ─────────────
// Notas fiscais e contratos são PDFs; faturamentos são planilhas do Excel.
// Os arquivos ficam no Storage do Supabase, no bucket privado "documentos" (só a chave
// secreta lê e grava). A lista, com nome, seção e quem enviou, fica em
// configuracoes → 'documentos'. Para abrir, o servidor gera um link temporário.

export type SecaoDocumento = 'notas' | 'contratos' | 'faturamentos';

export const SECOES_DOCUMENTO: Record<SecaoDocumento, string> = {
  notas: 'Notas fiscais',
  contratos: 'Contratos',
  faturamentos: 'Faturamentos',
};

export type FormatoDocumento = 'pdf' | 'xlsx' | 'xls';

export const FORMATOS: Record<FormatoDocumento, { tipo: string, rotulo: string }> = {
  pdf:  { tipo: 'application/pdf', rotulo: 'PDF' },
  xlsx: { tipo: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', rotulo: 'Excel' },
  xls:  { tipo: 'application/vnd.ms-excel', rotulo: 'Excel' },
};

/** Formatos aceitos em cada seção. */
export const FORMATOS_DA_SECAO: Record<SecaoDocumento, FormatoDocumento[]> = {
  notas: ['pdf'],
  contratos: ['pdf'],
  faturamentos: ['xlsx', 'xls'],
};

/** O que a seção aceita, para as mensagens: "um PDF" ou "uma planilha do Excel". */
export function descricaoDoFormato(secao: SecaoDocumento): string {
  return FORMATOS_DA_SECAO[secao].includes('pdf') ? 'um PDF' : 'uma planilha do Excel (.xlsx ou .xls)';
}

/** Formato pelo começo do conteúdo em base64 (assinatura do arquivo), não pelo nome. */
function formatoDoConteudo(base64: string): FormatoDocumento | null {
  if (base64.startsWith('JVBER')) return 'pdf';     // "%PDF"
  if (base64.startsWith('UEsDB')) return 'xlsx';    // "PK\x03\x04" (zip do Excel novo)
  if (base64.startsWith('0M8R4KGx')) return 'xls';  // cabeçalho OLE do Excel antigo
  return null;
}

export const BUCKET_DOCUMENTOS = 'documentos';
export const CHAVE_DOCUMENTOS = 'documentos';
export const TAMANHO_MAXIMO_DOCUMENTO = 10 * 1024 * 1024; // igual ao limite do bucket
export const VALIDADE_LINK_SEGUNDOS = 10 * 60;

export interface Documento {
  id: string;
  secao: SecaoDocumento;
  nome: string;
  observacoes: string;
  arquivo: string;      // caminho no bucket: <seção>/<id>.<formato>
  formato?: FormatoDocumento; // ausente nos primeiros envios, que eram todos PDF
  tamanho: number;      // bytes
  enviado_por: string;
  enviado_em: string;   // ISO
}

export const formatoDe = (d: Pick<Documento, 'formato'>): FormatoDocumento => d.formato ?? 'pdf';

/** Planilhas .xlsx podem ser vistas no próprio portal; o .xls (Excel antigo) só baixando. */
export const podeVisualizar = (d: Pick<Documento, 'formato'>) => formatoDe(d) === 'xlsx';

/** Nome do arquivo ao baixar: o nome do documento com a extensão. */
export function nomeParaBaixar(d: Pick<Documento, 'nome' | 'formato'>): string {
  return `${d.nome.replace(/[\\/:*?"<>|]+/g, ' ').trim() || 'documento'}.${formatoDe(d)}`;
}

/** Valida o envio de um arquivo (conteúdo em base64) e devolve os campos limpos. */
export function validarEnvio(corpo: any, erro: (mensagem: string) => Error) {
  const secao = corpo?.secao as SecaoDocumento;
  if (!(secao in SECOES_DOCUMENTO)) throw erro('Escolha a seção do documento.');
  const nome = String(corpo.nome ?? '').trim();
  if (!nome) throw erro('Dê um nome ao documento.');
  if (nome.length > 200) throw erro('Nome muito longo (máximo de 200 caracteres).');
  const observacoes = String(corpo.observacoes ?? '').trim();
  if (observacoes.length > 1000) throw erro('Observações muito longas (máximo de 1000 caracteres).');
  const conteudo = String(corpo.conteudo ?? '').replace(/\s/g, '');
  const formato = formatoDoConteudo(conteudo);
  if (!formato || !FORMATOS_DA_SECAO[secao].includes(formato))
    throw erro(`Em ${SECOES_DOCUMENTO[secao]}, o arquivo precisa ser ${descricaoDoFormato(secao)}.`);
  const tamanho = Math.floor(conteudo.length * 3 / 4) - (conteudo.match(/=+$/)?.[0].length ?? 0);
  if (tamanho > TAMANHO_MAXIMO_DOCUMENTO) throw erro('O arquivo passa de 10 MB. Reduza o arquivo e tente de novo.');
  return { secao, nome, observacoes, conteudo, tamanho, formato };
}

export function descricaoDoDocumento(d: Pick<Documento, 'nome' | 'secao'>): string {
  return `"${d.nome}" (${SECOES_DOCUMENTO[d.secao]})`;
}
