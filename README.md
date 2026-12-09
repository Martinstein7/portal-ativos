# Portal de Ativos

Portal interno para controlar os equipamentos de TI que uma empresa aluga de uma locadora: **notebooks, celulares e monitores**. Para cada máquina, mostra quem está usando, em que situação ela está e o que diz o contrato de locação: valor mensal e data de fim.

Roda numa máquina da empresa e fica acessível pela rede interna.

## Funcionalidades

- **Barra lateral** com a navegação: Notebooks, Celulares, Monitores e Devolvidos (inventário), Lembretes e Relatório (acompanhamento), e o menu Opções no rodapé. Em telas estreitas, ela vira uma faixa no topo.
- **Inventário por tipo de equipamento.** Notebooks, Celulares e Monitores, mais **Devolvidos**, que reúne o que já voltou para a locadora.
- **Situações.** Em uso, estoque, treinamento, defeito, perdido e reversa. Cada mudança fica no **histórico** do equipamento, com data e autor.
  - Nos notebooks, **sinistro** é um tipo de perda: aparece no card "Perdidas / Sinistro", junto com as perdidas, com a etiqueta roxa.
  - Nos monitores, **Defeito / Manutenção** tem card próprio, separado dos perdidos.
- **Contratos.** Cada equipamento tem contrato, valor mensal, início e fim do contrato.
  - O início é o que vier depois entre a assinatura do contrato e a instalação da máquina. Na tabela, aparece embaixo do fim ("desde 09/01/2024").
    - Nos estimados, que não têm proposta, o início é a instalação.
    - Ao escolher um contrato no formulário, o início vem preenchido com a assinatura. Ajuste para a data de instalação se a máquina chegou depois.
  - Etiquetas destacam o que **vence em breve** (até 3 meses) ou já está em **prazo indeterminado**.
  - Valores que não vêm de uma proposta localizada aparecem como **estimados**.
  - O card **No Contrato** soma as máquinas e o valor mensal.
- **Preenchimento automático.** Ao digitar a série de um equipamento que está no catálogo de contratos, os campos de contrato se preenchem sozinhos.
- **Relatório.** Registra tudo o que acontece com os equipamentos, sem ninguém precisar lembrar. No banco, os registros ficam na tabela `protocolo`.
  - Cada cadastro, exclusão e campo alterado vira um registro com quem fez, quando e o antes e depois. Exemplo: "Status alterado para ESTOQUE (antes estava com Fulano (Vendas))".
  - O registro é feito pelo próprio banco, por gatilhos, então pega até edições feitas direto no painel do Supabase. Essas aparecem com o autor "painel do Supabase".
  - A tela mostra uma frase curta por registro. O texto completo, como a situação na época ou a justificativa de uma data, aparece em **detalhes**. As regras de resumo ficam em `resumirRegistro`, em `src/protocolo.ts`.
  - **Novo registro** anota o que não muda nenhum campo, como um envio para conserto ou uma conversa com a locadora.
  - Há filtros por tipo, período e pesquisa. **Exportar Relatório** leva para o Excel o que estiver filtrado, com o resumo e os detalhes em colunas separadas.
  - O histórico anterior ao relatório foi importado com o tipo "Histórico".
- **Lembretes.** Mostra o que foi agendado (retiradas, entregas e outras tarefas) e os contratos que vencem em até 3 meses ou já venceram. O número ao lado de Lembretes conta os atrasados ou para hoje. Agendar, remarcar, concluir e excluir também entram no relatório.
- **Login local** com três níveis de acesso:

  | Nível | O que pode fazer |
  |---|---|
  | Visualizador | ver |
  | Editor | ver e alterar |
  | Admin | tudo, incluindo usuários |

  O admin cria acessos por **link de convite**: a pessoa abre o link e define a própria senha. Se alguém esquecer a senha, o admin gera um **link de redefinição** em Configurações → Redefinir Senha: a senha antiga para de funcionar na hora e a pessoa define outra pelo link.
- **Importar e exportar Excel** dos notebooks.
- **Temas** claro e escuro, com cor de destaque configurável, incluindo um tema **preto e branco** em que as situações se distinguem pelo formato dos selos, não pela cor.

## Como rodar

Requisitos: Node.js 20 ou mais recente e acesso ao projeto do portal no Supabase.

```bash
npm install
cp .env.example .env   # e preencha as variáveis
npm run dev
```

| Variável | Onde encontrar |
|---|---|
| `SUPABASE_URL` | Supabase → Project Settings → Data API → Project URL |
| `SUPABASE_SERVICE_ROLE_KEY` | Supabase → Project Settings → API Keys → secret key (`sb_secret_...`) |
| `ADMIN_EMAIL` | e-mail do primeiro admin, usado só com o banco vazio |
| `VITE_EMPRESA` | nome da empresa mostrado no portal e nas planilhas exportadas |
| `VITE_LOCADORA` | nome da locadora dos equipamentos |

`VITE_EMPRESA` e `VITE_LOCADORA` também formam a chave da sessão e o ID do contrato estimado (ex.: `LOCADORA-ESTIMADO`). Defina os dois antes de começar a usar e não mude depois: trocar desloga todo mundo e desliga os contratos estimados já gravados.

O portal abre em `http://localhost:5173`. O terminal também mostra o endereço na rede local, que pode ser compartilhado com a equipe.

### No dia a dia, sem abrir o projeto

- **Ligar:** dois cliques em `iniciar-portal.vbs`, ou num atalho para ele na Área de Trabalho. Se o portal já estiver no ar, só abre o navegador. Se não, liga o servidor em segundo plano, sem janela, e abre o navegador quando ele responder.
- **Desligar:** dois cliques em `parar-portal.cmd`. Quem estiver usando perde o acesso até alguém ligar de novo.
- **Endereço para a equipe:** fica em `portal.log`, na linha `Network`. O IP vem da rede (DHCP) e pode mudar quando a máquina troca de rede ou reinicia.
- O portal só fica no ar enquanto esta máquina estiver ligada e com o servidor rodando.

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
| `protocolo` | registro de tudo o que aconteceu: automático (gatilhos), manual ou histórico importado. O portal não edita nem apaga registros |
| `lembretes` | agendamentos com data, quem criou e quem concluiu |

O autor de cada registro automático vem do cabeçalho `x-portal-autor`, que o servidor envia com o e-mail de quem está logado. Uma gravação nova no servidor também precisa enviá-lo (ver `AUTOR_HEADER` em `server/supabase.ts`).

- **Só o servidor acessa o banco**, com a chave secreta do `.env`. O RLS está ligado e sem políticas, então a chave pública não lê nada. O navegador fala só com `/api/...`.
- **Os dados podem ser vistos e editados no painel do Supabase** (Table Editor). Depois de mudar o catálogo de contratos por lá, reinicie o portal, porque ele lê o catálogo uma vez por subida.
- **Para criar o banco do zero**, cole [supabase/schema.sql](supabase/schema.sql) no SQL Editor do projeto e clique em Run.

### Cuidados com o banco

- **O projeto pertence a uma organização da empresa no Supabase, não a uma pessoa.** Mantenha sempre pelo menos dois Owners (Organization Settings → Team). Para passar o portal adiante, convide a pessoa nova como Owner. Só depois que ela aceitar, quem está saindo deixa a organização.
- **No plano gratuito, o projeto pausa** depois de cerca de uma semana sem uso, e só um membro da organização consegue reativá-lo pelo painel.
- **O plano gratuito não faz backup automático.** Exporte o Excel pelo portal de tempos em tempos e guarde numa pasta da empresa.
- **Para trocar a chave secreta**, crie uma nova em API Keys, coloque no `.env`, reinicie o portal e apague a antiga. Faça isso também se a chave vazar.

### Migração das planilhas (28/10/2026)

Até outubro de 2026, os dados ficavam em planilhas (`Notebooks.xlsx`, `Celulares.xlsx`, `Monitores.xlsx`), `usuarios.json` e `data/contratos.json`. Eles foram copiados para o banco com [scripts/migrar-para-supabase.mjs](scripts/migrar-para-supabase.mjs), que confere campo a campo o que gravou. Os arquivos antigos ficam só como backup em `backups/`, fora do git.

O histórico anterior ao protocolo (de 2022 a outubro de 2026) foi levado para a tabela `protocolo` com [scripts/importar-historico-protocolo.mjs](scripts/importar-historico-protocolo.mjs). Entraram três fontes:
- o histórico guardado em cada equipamento;
- os notebooks do controle antigo que não estão mais no portal;
- a aba TROCAS de `Controle_2026.xlsx`, com a data do arquivo, porque a planilha não tem data por linha.

O início do contrato de cada equipamento foi preenchido com [scripts/preencher-inicio-contrato.mjs](scripts/preencher-inicio-contrato.mjs). Ele usa as datas de assinatura das propostas e a data de instalação que o relatório da locadora deixou no histórico de cada máquina. Esse script nunca sobrescreve um início já preenchido.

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
src/marca.ts                     nomes da empresa e da locadora (vêm do .env)
src/contratos.ts                 regras de contrato (vencimento, formatação, catálogo)
src/modelo.ts                    nomes curtos de modelo para as tabelas
src/excel.ts                     importação e exportação de Excel
src/protocolo.ts                 telas de relatório e lembretes, e o resumo de cada registro
src/services/                    chamadas à API do servidor
server/supabase.ts               conexão com o banco e ajudantes de leitura e gravação
server/datas.ts                  conversão das datas do portal para o banco
server/auth.ts                   login, sessões, convites e permissões
server/notebooks.ts              API de notebooks
server/celulares.ts              API de celulares
server/monitores.ts              API de monitores
server/protocolo.ts              API do relatório (lista e registros manuais)
server/lembretes.ts              API dos lembretes
server/catalogo.ts               carga e entrega do catálogo de contratos
supabase/schema.sql              tabelas e gatilhos do banco
scripts/migrar-para-supabase.mjs migração única das planilhas para o banco
scripts/importar-historico-protocolo.mjs  importação única do histórico antigo para o protocolo
scripts/preencher-inicio-contrato.mjs     preenchimento único do início do contrato
vite.config.ts                   servidor de desenvolvimento, que liga as APIs
```

## Segurança

- Nenhum dado real vai para o repositório: `.env`, planilhas, PDFs e backups estão no `.gitignore`.
- A chave secreta do Supabase fica só no `.env` do servidor, nunca com prefixo `VITE_`, que a mandaria para o navegador.
- Todas as rotas da API exigem login. Gravar exige nível Editor, e gerenciar usuários exige Admin.
- O portal foi feito para a **rede interna**. Para expô-lo na internet, coloque-o atrás de HTTPS.
