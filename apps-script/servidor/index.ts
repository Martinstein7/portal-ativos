// ─── Entrada do web app ──────────────────────────────────────────────────────────
// doGet entrega a página (Index.html, gerada a partir do portal pelo build) e api()
// responde às mesmas rotas que o servidor do Vite atende em /api/... A página chama
// api() por google.script.run (ver src/services/api.ts).
import { EMPRESA } from '../../src/marca';
import { rotasDeAcesso } from './acesso';
import { rotasDeEquipamentos } from './equipamentos';
import { rotasDeRegistros } from './registros';
import { rotasDeDocumentos } from './documentos';
import { HttpError } from './supabase';

const ROTAS: Record<string, (corpo: any) => unknown> = { ...rotasDeAcesso, ...rotasDeEquipamentos, ...rotasDeRegistros, ...rotasDeDocumentos };

export function doGet(): GoogleAppsScript.HTML.HtmlOutput {
  return HtmlService.createHtmlOutputFromFile('Index')
    .setTitle(`${EMPRESA} | Gestão de Ativos`)
    .addMetaTag('viewport', 'width=device-width, initial-scale=1');
}

/** Recebe o caminho e o corpo em JSON e devolve {ok, data} ou {ok: false, error}, também em JSON. */
export function api(caminho: string, corpoJson: string | null): string {
  try {
    const corpo = corpoJson == null ? undefined : JSON.parse(corpoJson);
    const rota = `${corpo === undefined ? 'GET' : 'POST'} ${caminho.split('?')[0]}`;
    const tratar = ROTAS[rota];
    if (!tratar) throw new HttpError(404, 'Esta função não existe na versão Google do portal.');
    return JSON.stringify({ ok: true, data: tratar(corpo) });
  } catch (erro) {
    if (!(erro instanceof HttpError)) console.error(erro);
    return JSON.stringify({ ok: false, error: erro instanceof Error ? erro.message : String(erro) });
  }
}
