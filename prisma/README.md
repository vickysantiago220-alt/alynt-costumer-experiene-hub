# Prisma: segurança e regras de backend

O schema reforça integridade referencial entre empresa, pesquisa, revisão, ciclo,
integração, resposta e pergunta. Essas chaves compostas **não autorizam consultas**.
O Prisma Client não filtra automaticamente por `companyId`.

## Autorização obrigatória por Membership

- Resolver o usuário da sessão no servidor; nunca aceitar `companyId` como prova de
  acesso vindo do cliente.
- Antes de cada operação, confirmar uma `Membership` ativa (`revokedAt IS NULL`) para
  a empresa solicitada e verificar o papel exigido.
- Derivar `companyId` do contexto autorizado e incluí-lo em toda leitura, escrita,
  atualização e exclusão lógica. Usar uma camada/repositório tenant-scoped; não expor
  o Prisma Client irrestrito aos handlers.
- Validar autorização também em tarefas em background e webhooks. Para Forms,
  autenticar o segredo da integração e derivar empresa/ciclo pela integração cadastrada.

## Avaliação para PostgreSQL RLS

RLS é uma segunda barreira recomendada antes de produção multiempresa. Ainda não há
políticas RLS no Prisma schema: devem ser criadas em migrations SQL revisadas, junto
com políticas para todas as tabelas tenant-scoped (incluindo junções e eventos).

Usar uma role de aplicação sem `BYPASSRLS`, habilitar `ROW LEVEL SECURITY` e considerar
`FORCE ROW LEVEL SECURITY`. Após validar Membership no backend, definir o tenant na
mesma transação PostgreSQL, preferencialmente com variável local à transação, por
exemplo `set_config('app.company_id', ..., true)`. As políticas devem comparar a coluna
`companyId` com esse contexto e falhar fechadas quando ele não estiver definido. Não
usar configuração de sessão persistente em pool de conexões. Criar testes de isolamento
entre duas empresas e verificar comportamento com conexão reutilizada. A role de
migração deve ser separada da role usada pela aplicação.

RLS não substitui autorização por Membership, validação de papel, autenticação de
integração ou revisão de consultas administrativas.

## Integrações, segredos e idempotência

- `credentialsCiphertext` armazena apenas um envelope criptografado. O backend precisa
  criptografar/descriptografar com KMS ou serviço equivalente e gerir rotação de chaves.
  Nunca registrar o campo em logs nem incluí-lo em DTOs/consultas comuns; preferir
  `select` explícito de campos permitidos.
- Para Forms sem ID externo, gerar e exigir um `ingestionKey` estável por tentativa
  lógica antes da persistência. Retries precisam reutilizar a mesma chave. Se o emissor
  não puder fornecer chave idempotente, rejeitar/quarentenar o envio para tratamento
  explícito em vez de deduplicar por conteúdo e descartar feedback legítimo.
- `externalResponseId` único por integração impede reimportar a mesma resposta de um
  Form. Tratar conflito de unicidade como envio já processado, com resposta idempotente.

## Pesquisas, métricas e histórico

- Publicar uma nova `SurveyRevision` em vez de editar uma revisão usada por ciclos.
  O caráter imutável de `snapshot` e das perguntas é uma regra do backend; o banco não
  impede `UPDATE` desses campos sem triggers/políticas adicionais.
- `Question.minValue`/`maxValue` guardam limites configuráveis para CSAT, CES, NUMBER e
  SCALE. Validar no backend; para NPS exigir inteiro de 0 a 10. Validar também formato
  e opções de perguntas de escolha e o tipo de `ResponseAnswer.value`.
- Criar uma `SurveyCycle` por ano/período conforme a regra de negócio. `year` é explícito;
  `startsAt`/`endsAt` descrevem o período. As integrações usadas no ciclo são ligadas
  por `SurveyCycleIntegration`.

## Retenção

Relações históricas usam `Restrict`, e empresas, clientes, pesquisas, ciclos e
integrações têm campos de arquivamento. Implementar exclusão lógica e política de
retenção no backend; não apagar respostas ou revisões como efeito de exclusão em
cascata.
