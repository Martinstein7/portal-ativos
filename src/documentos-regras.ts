// ─── Documentos (aba Documentos): regras comuns aos dois servidores ─────────────
// Os PDFs ficam no Storage do Supabase, no bucket privado "documentos" (só a chave
// secreta lê e grava). A lista, com nome, seção e quem enviou, fica em
// configuracoes → 'documentos'. Para abrir, o servidor gera um link temporário.

export type SecaoDocumento = 'notas' | 'contratos';

export const SECOES_DOCUMENTO: Record<SecaoDocumento, string> = {
  notas: 'Notas fiscais',
  contratos: 'Contratos',
};

export const BUCKET_DOCUMENTOS = 'documentos';
export const CHAVE_DOCUMENTOS = 'documentos';
export const TAMANHO_MAXIMO_DOCUMENTO = 10 * 1024 * 1024; // igual ao limite do bucket
export const VALIDADE_LINK_SEGUNDOS = 10 * 60;

export interface Documento {
  id: string;
  secao: SecaoDocumento;
  nome: string;
  observacoes: string;
  arquivo: string;      // caminho no bucket: <seção>/<id>.pdf
  tamanho: number;      // bytes
  enviado_por: string;
  enviado_em: string;   // ISO
}

/** Valida o envio de um PDF (conteúdo em base64) e devolve os campos limpos. */
export function validarEnvio(corpo: any, erro: (mensagem: string) => Error) {
  const secao = corpo?.secao as SecaoDocumento;
  if (!(secao in SECOES_DOCUMENTO)) throw erro('Escolha se o documento é uma nota fiscal ou um contrato.');
  const nome = String(corpo.nome ?? '').trim();
  if (!nome) throw erro('Dê um nome ao documento.');
  if (nome.length > 200) throw erro('Nome muito longo (máximo de 200 caracteres).');
  const observacoes = String(corpo.observacoes ?? '').trim();
  if (observacoes.length > 1000) throw erro('Observações muito longas (máximo de 1000 caracteres).');
  const conteudo = String(corpo.conteudo ?? '').replace(/\s/g, '');
  // "%PDF" em base64 começa com "JVBER"
  if (!conteudo.startsWith('JVBER')) throw erro('O arquivo precisa ser um PDF.');
  const tamanho = Math.floor(conteudo.length * 3 / 4) - (conteudo.match(/=+$/)?.[0].length ?? 0);
  if (tamanho > TAMANHO_MAXIMO_DOCUMENTO) throw erro('O PDF passa de 10 MB. Reduza o arquivo e tente de novo.');
  return { secao, nome, observacoes, conteudo, tamanho };
}

export function descricaoDoDocumento(d: Pick<Documento, 'nome' | 'secao'>): string {
  return `"${d.nome}" (${SECOES_DOCUMENTO[d.secao]})`;
}
