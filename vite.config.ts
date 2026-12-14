import { defineConfig, loadEnv } from 'vite';
import os from 'node:os';
import { connectSupabase } from './server/supabase';
import { authApiPlugin } from './server/auth';
import { catalogoApiPlugin } from './server/catalogo';
import { notebooksApiPlugin } from './server/notebooks';
import { celularesApiPlugin } from './server/celulares';
import { monitoresApiPlugin } from './server/monitores';
import { protocoloApiPlugin } from './server/protocolo';
import { lembretesApiPlugin } from './server/lembretes';
import { documentosApiPlugin } from './server/documentos';

// IP da máquina na rede local — usado para montar links de convite que funcionem
// em outros computadores mesmo quando o admin abre o portal via localhost.
function getLanHost(): string {
  const addresses = Object.values(os.networkInterfaces())
    .flat()
    .filter(a => a && a.family === 'IPv4' && !a.internal)
    .map(a => a!.address);
  return addresses.find(a => /^(192\.168|10\.|172\.(1[6-9]|2\d|3[01])\.)/.test(a)) || addresses[0] || '';
}

// O servidor do Vite também é a API do portal (pasta server/), com os dados no Supabase.
export default defineConfig(({ command, mode }) => {
  const env = loadEnv(mode, process.cwd(), '');
  if (command === 'serve') connectSupabase(env); // o build só gera o front-end e não usa o banco
  // Nomes do .env no index.html (%EMPRESA%, %LOCADORA%); no TypeScript eles vêm de src/marca.ts
  const marca = { EMPRESA: env.VITE_EMPRESA || 'Empresa', LOCADORA: env.VITE_LOCADORA || 'Locadora' };
  return {
    plugins: [
      {
        name: 'marca-no-html',
        transformIndexHtml: (html: string) =>
          html.replace(/%(EMPRESA|LOCADORA)%/g, (_, nome: keyof typeof marca) => marca[nome]),
      },
      authApiPlugin({ bootstrapAdmin: env.ADMIN_EMAIL }),
      catalogoApiPlugin(),
      notebooksApiPlugin(),
      celularesApiPlugin(),
      monitoresApiPlugin(),
      protocoloApiPlugin(),
      lembretesApiPlugin(),
      documentosApiPlugin(),
    ],
    define: { __LAN_HOST__: JSON.stringify(getLanHost()) },
  };
});
