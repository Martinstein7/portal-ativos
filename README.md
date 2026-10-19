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

Requisitos: Node.js 20 ou mais recente.

```bash
npm install
cp .env.example .env   # e preencha ADMIN_EMAIL
npm run dev
```

O portal abre em `http://localhost:5173`. O terminal também mostra o endereço na rede local, que pode ser compartilhado com a equipe.

Na primeira execução, o terminal mostra um **link de convite** para o admin definido em `ADMIN_EMAIL`. Esse link aparece só enquanto o admin não tiver definido a senha.

## Onde ficam os dados

O servidor do Vite também funciona como API (pasta `server/`). Os dados ficam em arquivos na raiz do projeto, **fora do git**:

| Arquivo | Conteúdo |
|---|---|
| `Notebooks.xlsx` | inventário de notebooks |
| `Celulares.xlsx` | inventário de celulares |
| `Monitores.xlsx` | inventário de monitores |
| `usuarios.json` | usuários, com senha em hash scrypt, e a chave das sessões |
| `data/contratos.json` | catálogo de contratos: propostas, preços e números de série |

As planilhas podem ser abertas no Excel. Feche o arquivo antes de salvar algo pelo portal: com a planilha aberta, a gravação falha.

### Formato de `data/contratos.json`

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

Sem esse arquivo o portal funciona normalmente. Só o preenchimento automático de contratos fica desligado.

## Estrutura

```
index.html            telas, abas e formulários
style.css             estilos e temas
src/main.ts           lógica da interface
src/contratos.ts      regras de contrato (vencimento, formatação, catálogo)
src/modelo.ts         nomes curtos de modelo para as tabelas
src/excel.ts          importação e exportação de Excel
src/services/         chamadas à API do servidor
server/auth.ts        login, sessões, convites e permissões
server/notebooks.ts   API e planilha de notebooks
server/planilha.ts    leitura e gravação comuns às planilhas
server/catalogo.ts    carga e entrega do catálogo de contratos
vite.config.ts        servidor de desenvolvimento e API de celulares e monitores
```

## Segurança

- Nenhum dado real vai para o repositório: planilhas, usuários, contratos, PDFs, backups e `.env` estão no `.gitignore`.
- Todas as rotas da API exigem login. Gravar exige nível Editor, e gerenciar usuários exige Admin.
- O portal foi feito para a **rede interna**. Para expô-lo na internet, coloque-o atrás de HTTPS.
