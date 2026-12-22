// ─── Documentos: notas fiscais, contratos (PDF) e faturamentos (Excel) ───────────────────────────────
// Mesmas regras de server/documentos.ts (ver src/documentos-regras.ts).
import { exigirUsuario } from './acesso';
import { HttpError, baixarDoStorage, enderecoDoStorage, filtroIgual, inserir, selecionar, storage, upsert } from './supabase';
import {
  BUCKET_DOCUMENTOS, CHAVE_DOCUMENTOS, VALIDADE_LINK_SEGUNDOS,
  FORMATOS, validarEnvio, descricaoDoDocumento, formatoDe, nomeParaBaixar, podeVisualizar, type Documento,
} from '../../src/documentos-regras';

function lerLista(): Documento[] {
  return selecionar<{ valor: Documento[] }>('configuracoes', filtroIgual('chave', CHAVE_DOCUMENTOS), 'valor')[0]?.valor ?? [];
}

function gravarLista(lista: Documento[], autor: string) {
  upsert('configuracoes', [{ chave: CHAVE_DOCUMENTOS, valor: lista }], autor, 'Salvar lista de documentos');
}

function registrar(autor: string, descricao: string) {
  inserir('protocolo', { autor, origem: 'manual', acao: 'registro', equipamento: null, serie: null, descricao }, autor, 'Registrar no protocolo');
}

function buscar(corpo: any): [Documento, Documento[]] {
  const lista = lerLista();
  const doc = lista.find(d => d.id === String(corpo?.id ?? ''));
  if (!doc) throw new HttpError(404, 'Documento não encontrado. Recarregue a página.');
  return [doc, lista];
}

const removerArquivo = (arquivo: string, oQue: string) =>
  storage(`object/${BUCKET_DOCUMENTOS}`, { metodo: 'delete', corpo: { prefixes: [arquivo] } }, oQue);

export const rotasDeDocumentos: Record<string, (corpo: any) => unknown> = {
  'GET /api/documentos': () => {
    exigirUsuario();
    return lerLista();
  },

  'POST /api/documentos/enviar': corpo => {
    const usuario = exigirUsuario('editor');
    const { conteudo, ...campos } = validarEnvio(corpo, m => new HttpError(400, m));
    const id = Utilities.getUuid();
    const arquivo = `${campos.secao}/${id}.${campos.formato}`;
    const blob = Utilities.newBlob(Utilities.base64Decode(conteudo), FORMATOS[campos.formato].tipo, `${id}.${campos.formato}`);
    storage(`object/${BUCKET_DOCUMENTOS}/${arquivo}`, { metodo: 'post', arquivo: blob }, 'Enviar arquivo');
    const doc: Documento = { id, arquivo, ...campos, enviado_por: usuario.email, enviado_em: new Date().toISOString() };
    try {
      gravarLista([...lerLista(), doc], usuario.email);
    } catch (erro) {
      removerArquivo(arquivo, 'Desfazer envio'); // sem lista, o arquivo ficaria perdido no bucket
      throw erro;
    }
    registrar(usuario.email, `Adicionou o documento ${descricaoDoDocumento(doc)}`);
    return doc;
  },

  'POST /api/documentos/abrir': corpo => {
    exigirUsuario();
    const [doc] = buscar(corpo);
    const { signedURL } = storage<{ signedURL: string }>(`object/sign/${BUCKET_DOCUMENTOS}/${doc.arquivo}`,
      { metodo: 'post', corpo: { expiresIn: VALIDADE_LINK_SEGUNDOS } }, 'Abrir arquivo');
    // PDF abre no navegador; planilha é baixada já com o nome do documento
    const url = enderecoDoStorage(signedURL);
    return { url: formatoDe(doc) === 'pdf' ? url : `${url}&download=${encodeURIComponent(nomeParaBaixar(doc))}` };
  },

  'POST /api/documentos/conteudo': corpo => {
    // Conteúdo da planilha, para o visualizador do portal
    exigirUsuario();
    const [doc] = buscar(corpo);
    if (!podeVisualizar(doc)) throw new HttpError(400, 'Este arquivo não pode ser visualizado no portal. Use "Baixar".');
    return { conteudo: baixarDoStorage(`object/${BUCKET_DOCUMENTOS}/${doc.arquivo}`, 'Ler arquivo') };
  },

  'POST /api/documentos/excluir': corpo => {
    const usuario = exigirUsuario('editor');
    const [doc, lista] = buscar(corpo);
    gravarLista(lista.filter(d => d.id !== doc.id), usuario.email);
    removerArquivo(doc.arquivo, 'Excluir arquivo');
    registrar(usuario.email, `Excluiu o documento ${descricaoDoDocumento(doc)}`);
    return { ok: true };
  },
};
