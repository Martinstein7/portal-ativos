// ─── Catálogo dos contratos (configuracoes → 'catalogo_contratos' no Supabase) ──
// Propostas, preços e números de série são confidenciais: ficam só no banco e são
// servidos ao navegador apenas para quem está logado. É lido uma vez por subida do
// servidor; depois de alterá-lo no painel do Supabase, reinicie o portal.
import type { Plugin } from 'vite';
import { loadCatalogo, type CatalogoContratos } from '../src/contratos';
import { requireUser, sendJson, sendError } from './auth';
import { db, run } from './supabase';

let carregado: Promise<CatalogoContratos> | null = null;

/** Carrega o catálogo na primeira chamada. As regras de contrato dependem dele. */
export function carregarCatalogo(): Promise<CatalogoContratos> {
  carregado ??= (async () => {
    const rows = await run(db().from('configuracoes').select('valor').eq('chave', 'catalogo_contratos'), 'Ler catálogo de contratos');
    if (!rows.length) console.warn('  Catálogo de contratos não está no banco: contratos não serão preenchidos automaticamente.');
    const catalogo: CatalogoContratos = rows[0]?.valor ?? { contratos: [] };
    loadCatalogo(catalogo);
    return catalogo;
  })();
  carregado.catch(() => { carregado = null; }); // falhou (ex.: sem internet): tenta de novo na próxima requisição
  return carregado;
}

export function catalogoApiPlugin(): Plugin {
  return {
    name: 'catalogo-contratos-api',
    configureServer(server) {
      server.middlewares.use('/api/contratos/catalogo', (req, res) => {
        requireUser(req)
          .then(() => carregarCatalogo())
          .then(catalogo => sendJson(res, 200, catalogo))
          .catch(err => sendError(res, err));
      });
    }
  };
}
