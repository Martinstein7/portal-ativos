// ─── Lembretes (tabela "lembretes" do Supabase) ─────────────────────────────────
// Retiradas, entregas e outros agendamentos. Cada mudança também vai para o
// protocolo, pelo gatilho do banco (por isso toda gravação envia o autor).
import type { Plugin } from 'vite';
import { requireUser, readJson, sendJson, sendError, HttpError } from './auth';
import { db, run, selectAll, AUTOR_HEADER } from './supabase';

const EQUIPAMENTOS = ['notebook', 'celular', 'monitor'];

interface LembreteDb {
  id: string;
  titulo: string;
  data: string;               // AAAA-MM-DD
  equipamento: string | null;
  serie: string | null;
  observacoes: string;
  criado_por: string;
  criado_em: string;
  concluido_em: string | null;
  concluido_por: string | null;
}

/** Campos editáveis de um lembrete, validados. */
function camposDoLembrete(body: any) {
  const titulo = String(body.titulo ?? '').trim();
  if (!titulo) throw new HttpError(400, 'Dê um título ao lembrete.');
  if (titulo.length > 200) throw new HttpError(400, 'Título muito longo (máximo de 200 caracteres).');
  const data = String(body.data ?? '').trim();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(data)) throw new HttpError(400, 'Informe a data do lembrete.');
  const observacoes = String(body.observacoes ?? '').trim();
  if (observacoes.length > 2000) throw new HttpError(400, 'Observações muito longas (máximo de 2000 caracteres).');
  return {
    titulo,
    data,
    equipamento: EQUIPAMENTOS.includes(body.equipamento) ? body.equipamento : null,
    serie: String(body.serie ?? '').trim() || null,
    observacoes,
  };
}

function idDoCorpo(body: any): string {
  const id = String(body.id ?? '');
  if (!id) throw new HttpError(400, 'Lembrete não informado.');
  return id;
}

/** Atualiza um lembrete e confirma que ele existia. */
async function atualizar(id: string, campos: Partial<LembreteDb>, autor: string, what: string) {
  const rows = await run<{ id: string }[]>(db().from('lembretes').update(campos).eq('id', id).select('id').setHeader(AUTOR_HEADER, autor), what);
  if (!rows.length) throw new HttpError(404, 'Lembrete não encontrado.');
}

export function lembretesApiPlugin(): Plugin {
  return {
    name: 'lembretes-api',
    configureServer(server) {
      server.middlewares.use('/api/lembretes', (req, res) => {
        (async () => {
          const route = `${req.method} ${(req.url || '/').split('?')[0]}`;
          switch (route) {
            case 'GET /': {
              await requireUser(req);
              const rows = await selectAll<LembreteDb>('lembretes');
              rows.sort((a, b) => a.data.localeCompare(b.data) || a.criado_em.localeCompare(b.criado_em));
              return sendJson(res, 200, rows);
            }
            case 'POST /salvar': {
              const user = await requireUser(req, 'editor');
              const body = await readJson(req);
              const campos = camposDoLembrete(body);
              if (body.id) await atualizar(String(body.id), campos, user.email, 'Salvar lembrete');
              else await run(db().from('lembretes').insert({ ...campos, criado_por: user.email }).setHeader(AUTOR_HEADER, user.email), 'Salvar lembrete');
              return sendJson(res, 200, { ok: true });
            }
            case 'POST /concluir': {
              const user = await requireUser(req, 'editor');
              await atualizar(idDoCorpo(await readJson(req)), { concluido_em: new Date().toISOString(), concluido_por: user.email }, user.email, 'Concluir lembrete');
              return sendJson(res, 200, { ok: true });
            }
            case 'POST /reabrir': {
              const user = await requireUser(req, 'editor');
              await atualizar(idDoCorpo(await readJson(req)), { concluido_em: null, concluido_por: null }, user.email, 'Reabrir lembrete');
              return sendJson(res, 200, { ok: true });
            }
            case 'POST /excluir': {
              const user = await requireUser(req, 'editor');
              const id = idDoCorpo(await readJson(req));
              await run(db().from('lembretes').delete().eq('id', id).setHeader(AUTOR_HEADER, user.email), 'Excluir lembrete');
              return sendJson(res, 200, { ok: true });
            }
          }
          throw new HttpError(404, 'Rota não encontrada.');
        })().catch(err => sendError(res, err));
      });
    }
  };
}
