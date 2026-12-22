// ─── Documentos: notas fiscais, contratos (PDF) e faturamentos (Excel) ───────────────────────────────
// Regras em src/documentos-regras.ts. Enviar e excluir também vão para o protocolo,
// como registro manual de quem fez.
import type { Plugin } from 'vite';
import crypto from 'node:crypto';
import { requireUser, readJson, sendJson, sendError, HttpError } from './auth';
import { db, run, AUTOR_HEADER } from './supabase';
import {
  BUCKET_DOCUMENTOS, CHAVE_DOCUMENTOS, VALIDADE_LINK_SEGUNDOS,
  FORMATOS, validarEnvio, descricaoDoDocumento, formatoDe, nomeParaBaixar, podeVisualizar, type Documento,
} from '../src/documentos-regras';

async function lerLista(): Promise<Documento[]> {
  const rows = await run(db().from('configuracoes').select('valor').eq('chave', CHAVE_DOCUMENTOS), 'Ler documentos');
  return rows[0]?.valor ?? [];
}

async function gravarLista(lista: Documento[], autor: string) {
  await run(db().from('configuracoes').upsert({ chave: CHAVE_DOCUMENTOS, valor: lista }).setHeader(AUTOR_HEADER, autor), 'Salvar lista de documentos');
}

async function registrar(autor: string, descricao: string) {
  await run(db().from('protocolo').insert({ autor, origem: 'manual', acao: 'registro', equipamento: null, serie: null, descricao }).setHeader(AUTOR_HEADER, autor), 'Registrar no protocolo');
}

async function buscar(body: any): Promise<[Documento, Documento[]]> {
  const lista = await lerLista();
  const doc = lista.find(d => d.id === String(body?.id ?? ''));
  if (!doc) throw new HttpError(404, 'Documento não encontrado. Recarregue a página.');
  return [doc, lista];
}

export function documentosApiPlugin(): Plugin {
  return {
    name: 'documentos-api',
    configureServer(server) {
      server.middlewares.use('/api/documentos', (req, res) => {
        (async () => {
          const route = `${req.method} ${(req.url || '/').split('?')[0]}`;
          const storage = () => db().storage.from(BUCKET_DOCUMENTOS);
          switch (route) {
            case 'GET /': {
              await requireUser(req);
              return sendJson(res, 200, await lerLista());
            }
            case 'POST /enviar': {
              const user = await requireUser(req, 'editor');
              const { conteudo, ...campos } = validarEnvio(await readJson(req), m => new HttpError(400, m));
              const id = crypto.randomUUID();
              const arquivo = `${campos.secao}/${id}.${campos.formato}`;
              await run(storage().upload(arquivo, Buffer.from(conteudo, 'base64'), { contentType: FORMATOS[campos.formato].tipo }), 'Enviar arquivo');
              const doc: Documento = { id, arquivo, ...campos, enviado_por: user.email, enviado_em: new Date().toISOString() };
              try {
                await gravarLista([...await lerLista(), doc], user.email);
              } catch (err) {
                await storage().remove([arquivo]); // sem lista, o arquivo ficaria perdido no bucket
                throw err;
              }
              await registrar(user.email, `Adicionou o documento ${descricaoDoDocumento(doc)}`);
              return sendJson(res, 200, doc);
            }
            case 'POST /abrir': {
              await requireUser(req);
              const [doc] = await buscar(await readJson(req));
              // PDF abre no navegador; planilha é baixada já com o nome do documento
              const opcoes = formatoDe(doc) === 'pdf' ? undefined : { download: nomeParaBaixar(doc) };
              const data = await run(storage().createSignedUrl(doc.arquivo, VALIDADE_LINK_SEGUNDOS, opcoes), 'Abrir arquivo');
              return sendJson(res, 200, { url: data.signedUrl });
            }
            case 'POST /conteudo': {
              // Conteúdo da planilha, para o visualizador do portal
              await requireUser(req);
              const [doc] = await buscar(await readJson(req));
              if (!podeVisualizar(doc)) throw new HttpError(400, 'Este arquivo não pode ser visualizado no portal. Use "Baixar".');
              const blob = await run(storage().download(doc.arquivo), 'Ler arquivo');
              return sendJson(res, 200, { conteudo: Buffer.from(await blob.arrayBuffer()).toString('base64') });
            }
            case 'POST /excluir': {
              const user = await requireUser(req, 'editor');
              const [doc, lista] = await buscar(await readJson(req));
              await gravarLista(lista.filter(d => d.id !== doc.id), user.email);
              await run(storage().remove([doc.arquivo]), 'Excluir arquivo');
              await registrar(user.email, `Excluiu o documento ${descricaoDoDocumento(doc)}`);
              return sendJson(res, 200, { ok: true });
            }
          }
          throw new HttpError(404, 'Rota não encontrada.');
        })().catch(err => sendError(res, err));
      });
    }
  };
}
