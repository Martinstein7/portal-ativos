# Portal de Ativos

Portal interno para controlar os equipamentos de TI locados pela empresa: **notebooks, celulares e monitores**. Para cada máquina, mostra quem está usando, em que situação ela está e o que diz o contrato de locação: valor mensal e data de fim.

Roda numa máquina da empresa e fica acessível pela rede interna.

## Funcionalidades

- **Inventário por tipo de equipamento.** Abas de Notebooks, Celulares e Monitores, mais uma aba de **Devolvidos** que reúne o que já voltou para a locadora.
- **Situações.** Em uso, estoque, treinamento, defeito, perdido e reversa. Cada mudança fica no **histórico** do equipamento, com data e autor.
- **Contratos.** Cada equipamento tem contrato, valor mensal e fim do contrato.
  - Etiquetas destacam o que **vence em breve** (até 3 meses) ou já está em **prazo indeterminado**.
  - Valores que não vêm de uma proposta localizada aparecem como **estimados**.
  - O card **No Contrato** soma as máquinas e o valor mensal.
- **Preenchimento automático.** Ao digitar a série de um equipamento que está no catálogo de contratos, os campos de contrato se preenchem sozinhos.
- **Login local** com três níveis de acesso:

  | Nível | O que pode fazer |
  |---|---|
  | Visualizador | ver |
  | Editor | ver e alterar |
  | Admin | tudo, incluindo usuários |

  O admin cria acessos por **link de convite**: a pessoa abre o link e define a própria senha.
- **Importar e exportar Excel** dos notebooks.
- **Temas** claro e escuro, com cor de destaque configurável.

## Como rodar

Requisitos: Node.js 20 ou mais recente e acesso ao projeto do portal no Supabase.

```bash
npm install
cp .env.example .env   # e preencha as três variáveis
npm run dev
```

| Variável | Onde encontrar |
|---|---|
| `SUPABASE_URL` | Supabase → Project Settings → Data API → Project URL |
| `SUPABASE_SERVICE_ROLE_KEY` | Supabase → Project Settings → API Keys → secret key (`sb_secret_...`) |
| `ADMIN_EMAIL` | e-mail do primeiro admin, usado só com o banco vazio |

O portal abre em `http://localhost:5173`. O terminal também mostra o endereço na rede local, que pode ser compartilhado com a equipe.

Num banco novo, sem nenhum usuário, o terminal mostra um **link de convite** para o admin definido em `ADMIN_EMAIL`. Esse link aparece só enquanto o admin não tiver definido a senha.

## Onde ficam os dados

O servidor do Vite também funciona como API (pasta `server/`). Os dados ficam no **Supabase**, um banco Postgres na nuvem:

| Tabela | Conteúdo |
|---|---|
| `notebooks` | inventário de notebooks, com o histórico de cada um |
| `celulares` | inventário de celulares |
| `monitores` | inventário de monitores |
| `usuarios_portal` | acessos ao portal, com senha em hash scrypt |
| `configuracoes` | `segredo_sessao` (chave que assina os logins) e `catalogo_contratos` (propostas, preços e números de série) |

- **Só o servidor acessa o banco**, com a chave secreta do `.env`. O RLS está ligado e sem políticas, então a chave pública não lê nada. O navegador fala só com `/api/...`.
- **Os dados podem ser vistos e editados no painel do Supabase** (Table Editor). Depois de mudar o catálogo de contratos por lá, reinicie o portal, porque ele lê o catálogo uma vez por subida.
- **Para criar o banco do zero**, cole [supabase/schema.sql](supabase/schema.sql) no SQL Editor do projeto e clique em Run.

### Cuidados com o banco

- **O projeto pertence a uma organização da empresa no Supabase, não a uma pessoa.** Mantenha sempre pelo menos dois Owners (Organization Settings → Team). Para passar o portal adiante, convide a pessoa nova como Owner. Só depois que ela aceitar, quem está saindo deixa a organização.
- **No plano gratuito, o projeto pausa** depois de cerca de uma semana sem uso, e só um membro da organização consegue reativá-lo pelo painel.
- **O plano gratuito não faz backup automático.** Exporte o Excel pelo portal de tempos em tempos e guarde numa pasta da empresa.
- **Para trocar a chave secreta**, crie uma nova em API Keys, coloque no `.env`, reinicie o portal e apague a antiga. Faça isso também se a chave vazar.

### Migração das planilhas (28/10/2026)

Até outubro de 2026, os dados ficavam em `Notebooks.xlsx`, `Celulares.xlsx`, `Monitores.xlsx`, `usuarios.json` e `data/contratos.json`. Eles foram copiados para o banco com [scripts/migrar-para-supabase.mjs](scripts/migrar-para-supabase.mjs), que confere campo a campo o que gravou. Os arquivos antigos ficam só como backup, fora do git.

### Formato do catálogo de contratos

Fica em `configuracoes`, na linha `catalogo_contratos`, coluna `valor`:

```json
{
  "contratos": [
    { "id": "NUMERO-DA-PROPOSTA", "label": "Descrição curta", "fim": "AAAA-MM", "valor": 0 }
  ],
  "anexo": {
    "contrato": "NUMERO-DA-PROPOSTA",
    "fim": "AAAA-MM",
    "precos":  { "CODIGO-DO-MODELO": 0 },
    "seriais": { "CODIGO-DO-MODELO": ["SERIE1", "SERIE2"] }
  }
}
```

Sem essa linha o portal funciona normalmente. Só o preenchimento automático de contratos fica desligado.

## Estrutura

```
index.html                       telas, abas e formulários
style.css                        estilos e temas
src/main.ts                      lógica da interface
src/contratos.ts                 regras de contrato (vencimento, formatação, catálogo)
src/modelo.ts                    nomes curtos de modelo para as tabelas
src/excel.ts                     importação e exportação de Excel
src/services/                    chamadas à API do servidor
server/supabase.ts               conexão com o banco e ajudantes de leitura e gravação
server/auth.ts                   login, sessões, convites e permissões
server/notebooks.ts              API de notebooks
server/celulares.ts              API de celulares
server/monitores.ts              API de monitores
server/catalogo.ts               carga e entrega do catálogo de contratos
supabase/schema.sql              tabelas do banco
scripts/migrar-para-supabase.mjs migração única das planilhas para o banco
vite.config.ts                   servidor de desenvolvimento, que liga as APIs
```

## Segurança

- Nenhum dado real vai para o repositório: `.env`, planilhas, PDFs e backups estão no `.gitignore`.
- A chave secreta do Supabase fica só no `.env` do servidor, nunca com prefixo `VITE_`, que a mandaria para o navegador.
- Todas as rotas da API exigem login. Gravar exige nível Editor, e gerenciar usuários exige Admin.
- O portal foi feito para a **rede interna**. Para expô-lo na internet, coloque-o atrás de HTTPS.
