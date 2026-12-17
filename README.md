# Customer Experience Hub

MVP inicial da plataforma de experiência do cliente para EvolutionSoft e Evolution MKT.

## O que já está pronto
- Interface inicial com dashboard executivo.
- Alternância visual entre visão consolidada, EvolutionSoft e Evolution MKT.
- Navegação para pesquisas, respostas, planos de ação, integrações e acessos.
- Dados demonstrativos isolados em `src/lib/mock-data.ts`.
- Estrutura preparada para evoluir para PostgreSQL + Prisma e integração Google Forms/Sheets.

## Importante
O texto acima descreve o MVP visual original e não o estado atual do projeto. O sistema agora inclui APIs, autenticação, permissões por empresa e persistência com Prisma/PostgreSQL. As migrations recentes ainda precisam ser revisadas e testadas em uma cópia isolada do banco antes de qualquer uso em produção.

## Como executar no Windows (PowerShell)

```powershell
cd C:\\
Expand-Archive -Path "$HOME\\Downloads\\customer-experience-hub.zip" -DestinationPath "C:\\" -Force
cd C:\\customer-experience-hub
npm install
npm run dev
```

Abra http://localhost:3000

Se o ZIP for extraído em outra pasta, ajuste o `cd` para o caminho correspondente.

## Logotipos de pesquisas personalizadas

O upload usa Vercel Blob. Configure `BLOB_READ_WRITE_TOKEN` no ambiente local e nas variáveis do projeto Vercel; o token nunca deve ser commitado. Os arquivos aceitos são PNG, JPG, JPEG e SVG, com limite de 2 MB. O SVG é validado e reduzido a um subconjunto seguro antes do armazenamento.

## Antes de testar
1. Use Node.js 20.19 ou superior e configure uma cópia local isolada do PostgreSQL em `DATABASE_URL`.
2. Execute `npm run db:validate`, `npm test` e `npx tsc --noEmit`.
3. Revise as migrations pendentes e teste-as somente nessa cópia isolada; elas não são aplicadas automaticamente.
4. Configure `BLOB_READ_WRITE_TOKEN` para testar uploads de logotipo.
