// ─── Gera a versão Apps Script do portal em apps-script/build ────────────────────
//   Index.html       a tela inteira (HTML, CSS e JavaScript num arquivo só)
//   Codigo.js        o servidor (apps-script/servidor), com doGet() e api()
//   appsscript.json  fuso, permissões e publicação como web app
//
//   node scripts/gerar-apps-script.mjs
//
// Os nomes da empresa e da locadora vêm do .env, como no portal do Vite.
import fs from 'node:fs';
import path from 'node:path';
import { build } from 'vite';

const ROOT = path.resolve(import.meta.dirname, '..');
const PASTA = path.join(ROOT, 'apps-script');
const TMP = path.join(PASTA, '.tmp');
const SAIDA = path.join(PASTA, 'build');

fs.rmSync(TMP, { recursive: true, force: true });
fs.rmSync(SAIDA, { recursive: true, force: true });
fs.mkdirSync(SAIDA, { recursive: true });

// 1. Tela: o build normal, mas num pedaço só (o Apps Script serve um arquivo, não uma pasta)
await build({
  root: ROOT,
  configFile: path.join(ROOT, 'vite.config.ts'),
  logLevel: 'warn',
  build: {
    outDir: path.join(TMP, 'web'),
    emptyOutDir: true,
    cssCodeSplit: false,
    assetsInlineLimit: Number.MAX_SAFE_INTEGER,
    chunkSizeWarningLimit: Number.MAX_SAFE_INTEGER,
    rolldownOptions: { output: { codeSplitting: false } },
  },
});

const web = path.join(TMP, 'web');
const lerAsset = href => fs.readFileSync(path.join(web, href.replace(/^\//, '')), 'utf8');
let html = fs.readFileSync(path.join(web, 'index.html'), 'utf8');
html = html
  // O ícone da aba é do Google; o link para /logo.png não teria de onde vir
  .replace(/\s*<link rel="icon"[^>]*>/, '')
  .replace(/<link rel="stylesheet"[^>]*href="([^"]+)"[^>]*>/g, (_, href) => `<style>\n${lerAsset(href)}\n</style>`)
  .replace(/<script type="module"[^>]*src="([^"]+)"[^>]*><\/script>/g, (_, src) =>
    `<script type="module">\n${lerAsset(src).replace(/<\/script/gi, '<\/script')}\n</script>`);
const sobrou = html.match(/(?:src|href)="\/(?:assets\/)?[^"]+"/g);
if (sobrou) throw new Error(`Arquivos que não foram embutidos no Index.html: ${sobrou.join(', ')}`);
fs.writeFileSync(path.join(SAIDA, 'Index.html'), html);

// 2. Servidor: um script só, sem import/export, com as funções globais que o Apps Script chama
await build({
  root: ROOT,
  configFile: false,
  envDir: ROOT,
  logLevel: 'warn',
  build: {
    outDir: path.join(TMP, 'gs'),
    emptyOutDir: true,
    minify: false,
    target: 'es2020',
    lib: { entry: path.join(PASTA, 'servidor', 'index.ts'), formats: ['iife'], name: 'Portal', fileName: () => 'servidor.js' },
  },
});
const servidor = fs.readFileSync(path.join(TMP, 'gs', 'servidor.js'), 'utf8');
fs.writeFileSync(path.join(SAIDA, 'Codigo.js'), `// Gerado por scripts/gerar-apps-script.mjs: edite apps-script/servidor, não este arquivo.
${servidor}
function doGet(e) { return Portal.doGet(e); }
function api(caminho, corpo) { return Portal.api(caminho, corpo); }
`);

// 3. Configuração do projeto
fs.copyFileSync(path.join(PASTA, 'appsscript.json'), path.join(SAIDA, 'appsscript.json'));
fs.rmSync(TMP, { recursive: true, force: true });

for (const arquivo of fs.readdirSync(SAIDA)) {
  const kb = (fs.statSync(path.join(SAIDA, arquivo)).size / 1024).toFixed(0);
  console.log(`apps-script/build/${arquivo}  ${kb} KB`);
}
