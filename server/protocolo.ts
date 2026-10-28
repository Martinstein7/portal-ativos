// ─── Protocolo (tabela "protocolo" do Supabase) ─────────────────────────────────
// Os registros automáticos são criados pelos gatilhos do banco (supabase/schema.sql)
// sempre que um equipamento ou lembrete muda. Aqui o portal lê a lista e grava os
// registros manuais ("Novo registro"). De propósito, não há rota para editar nem
// apagar registros: o protocolo só cresce.
import type { Plugin } from 'vite';
import { requireUser, readJson, sendJson, sendError, HttpError } from './auth';
import { db, run, selectAll } from './supabase';

const EQUIPAMENTOS = ['notebook', 'celular', 'monitor'];

interface RegistroDb {
  id: number;
  criado_em: string;
  autor: string;
  origem: 'automatico' | 'manual' | 'historico';
  acao: string;
  equipamento: string | null;
  equipamento_id: string | null;
  serie: string | null;
  descricao: string;
  alteracoes: { campo: string, antes: string | null, depois: string | null }[];
}

export function protocoloApiPlugin(): Plugin {
  return {
    name: 'protocolo-api',
    configureServer(server) {
      server.middlewares.use('/api/protocolo', (req, res) => {
        (async () => {
          if (req.method === 'GET') {
            await requireUser(req);
            const rows = await selectAll<RegistroDb>('protocolo');
            // Mais recentes primeiro (o histórico importado tem datas antigas e IDs novos)
            rows.sort((a, b) => b.criado_em.localeCompare(a.criado_em) || b.id - a.id);
            return sendJson(res, 200, rows);
          }
          if (req.method === 'POST') {
            const user = await requireUser(req, 'editor');
            const body = await readJson(req);
            const descricao = String(body.descricao ?? '').trim();
            if (!descricao) throw new HttpError(400, 'Descreva o que aconteceu.');
            if (descricao.length > 2000) throw new HttpError(400, 'Descrição muito longa (máximo de 2000 caracteres).');
            const equipamento = EQUIPAMENTOS.includes(body.equipamento) ? body.equipamento : null;
            const serie = String(body.serie ?? '').trim() || null;
            await run(db().from('protocolo').insert({ autor: user.email, origem: 'manual', acao: 'registro', equipamento, serie, descricao }), 'Salvar registro');
            return sendJson(res, 200, { ok: true });
          }
          throw new HttpError(405, 'Método não permitido.');
        })().catch(err => sendError(res, err));
      });
    }
  };
}
