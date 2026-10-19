// ─── Catálogo dos contratos (data/contratos.json — fora do git) ─────────────────
// Carregado já na importação do módulo, antes de qualquer leitura de planilha,
// e servido ao navegador só para quem está logado.
import { readFileSync } from 'node:fs';
import path from 'node:path';
import type { Plugin } from 'vite';
import { loadCatalogo, type CatalogoContratos } from '../src/contratos';
import { requireUser, sendJson, sendError } from './auth';

const CATALOGO_FILE = path.resolve(__dirname, '..', 'data', 'contratos.json');

let catalogo: CatalogoContratos = { contratos: [] };
try {
  catalogo = JSON.parse(readFileSync(CATALOGO_FILE, 'utf-8'));
} catch (err: any) {
  if (err.code !== 'ENOENT') throw err;
  console.warn('  data/contratos.json não encontrado: contratos não serão preenchidos automaticamente.');
}
loadCatalogo(catalogo);

export function catalogoApiPlugin(): Plugin {
  return {
    name: 'catalogo-contratos-api',
    configureServer(server) {
      server.middlewares.use('/api/contratos/catalogo', (req, res) => {
        requireUser(req)
          .then(() => sendJson(res, 200, catalogo))
          .catch(err => sendError(res, err));
      });
    }
  };
}
