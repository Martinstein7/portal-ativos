# Portal no Google Apps Script

Versão do portal publicada como **web app do Apps Script**: fica no ar pelo Google, sem depender de uma máquina ligada, e o login é a **conta Google da empresa**. Os dados continuam no mesmo Supabase, com os mesmos gatilhos do relatório.

## Como funciona

| Parte | Onde fica |
|---|---|
| Tela | `index.html`, `style.css` e `src/`, os mesmos do portal do Vite. O build junta tudo em `Index.html`. |
| Servidor | `apps-script/servidor/`: as mesmas rotas de `server/`, com `UrlFetchApp` no lugar do supabase-js. Vira `Codigo.js`. |
| Ponte | A tela chama `google.script.run.api(caminho, corpo)` em vez de `fetch('/api/...')` (ver `src/services/api.ts`). |
| Login | O e-mail da conta Google de quem abre o portal. O nível (visualizador, editor, admin) continua em `usuarios_portal`. |

Senha, convite, redefinição de senha e "Sair" não existem nesta versão. Para dar acesso a alguém, um admin informa o e-mail e o nível em Configurações → Dar Acesso a um Colega.

## Publicar pela primeira vez

Feito uma vez, por quem vai ser dono do script. Use uma conta da empresa que não vá sair, ou um Drive compartilhado da área.

1. **Ative a API do Apps Script** na conta: https://script.google.com/home/usersettings
2. **Entre no clasp** (ferramenta do Google que envia o código):
   ```bash
   npx @google/clasp login
   ```
3. **Crie o projeto**, de dentro da pasta `apps-script`:
   ```bash
   cd apps-script
   npx @google/clasp create --type standalone --title "Portal de Ativos" --rootDir build
   ```
   Isso cria `apps-script/.clasp.json`, que liga a pasta ao projeto. Ele fica fora do git.
4. **Envie o código**, da raiz do projeto, com o `.env` preenchido (os nomes da empresa vêm dele):
   ```bash
   npm run apps-script:enviar
   ```
5. **Guarde a chave do banco no script**: abra o projeto (`npx @google/clasp open-script`), vá em Configurações do projeto → Propriedades do script e crie:
   - `SUPABASE_URL`
   - `SUPABASE_SERVICE_ROLE_KEY`
6. **Publique**: Implantar → Nova implantação → Tipo: App da Web.
   - Executar como: **Eu** (o dono do script, que guarda a chave do banco)
   - Quem pode acessar: **Qualquer pessoa em [domínio da empresa]**
   - Autorize as permissões pedidas: acesso a serviços externos (o Supabase) e ao e-mail de quem abre.
7. Abra a URL do app da Web e confira se seu e-mail e seu nível aparecem na barra lateral.

O e-mail de cada pessoa em `usuarios_portal` precisa ser **o mesmo da conta Google** dela.

## Atualizar

```bash
npm run apps-script:enviar
```

Depois, em Implantar → Gerenciar implantações, edite a implantação e escolha **Nova versão**. A URL continua a mesma.

## Limites

- Cada chamada ao servidor leva de 0,5 a 2 segundos, mais que na rede interna. O portal já carrega as listas uma vez e filtra no navegador.
- O Apps Script tem cota diária de chamadas externas. Para uma equipe pequena, sobra.
- O `Index.html` tem cerca de 1 MB, quase tudo da biblioteca de Excel.
