# Customer Experience Hub

MVP inicial da plataforma de experiência do cliente para EvolutionSoft e Evolution MKT.

## O que já está pronto
- Interface inicial com dashboard executivo.
- Alternância visual entre visão consolidada, EvolutionSoft e Evolution MKT.
- Navegação para pesquisas, respostas, planos de ação, integrações e acessos.
- Dados demonstrativos isolados em `src/lib/mock-data.ts`.
- Estrutura preparada para evoluir para PostgreSQL + Prisma e integração Google Forms/Sheets.

## Importante
Esta versão é somente a camada visual e de navegação, com dados fictícios para demonstração. Ainda **não** grava dados, autentica usuários nem aplica permissões reais. A separação por empresa precisa ser implementada e validada no backend antes de usar dados reais.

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

## Próximas etapas
1. Configurar PostgreSQL e Prisma (`npm run db:validate` e `npm run db:generate`).
2. Aplicar a primeira migration somente depois de configurar e autenticar uma conexão PostgreSQL.
3. Criar as entidades Company, User, Membership, Client, Survey, SurveyCycle, Question, Response, ResponseAnswer e Integration (modeladas em `prisma/schema.prisma`).
4. Implementar login e permissões por empresa.
5. Criar endpoint seguro para receber envios do Google Apps Script.
6. Configurar idempotência, validação e logs de integração.
7. Substituir os dados demonstrativos pelas consultas ao banco.
