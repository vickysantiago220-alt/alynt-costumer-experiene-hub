-- CreateSchema
CREATE SCHEMA IF NOT EXISTS "public";

-- CreateEnum
CREATE TYPE "MembershipRole" AS ENUM ('OWNER', 'DIRECTOR', 'ADMIN', 'ANALYST', 'VIEWER');

-- CreateEnum
CREATE TYPE "SurveyStatus" AS ENUM ('DRAFT', 'ACTIVE', 'PAUSED', 'ARCHIVED');

-- CreateEnum
CREATE TYPE "CycleStatus" AS ENUM ('PLANNED', 'OPEN', 'CLOSED', 'ARCHIVED');

-- CreateEnum
CREATE TYPE "QuestionType" AS ENUM ('NPS', 'CSAT', 'CES', 'TEXT', 'SINGLE_CHOICE', 'MULTIPLE_CHOICE', 'NUMBER', 'SCALE');

-- CreateEnum
CREATE TYPE "IntegrationProvider" AS ENUM ('GOOGLE_FORMS', 'GOOGLE_SHEETS', 'WEBHOOK');

-- CreateEnum
CREATE TYPE "IntegrationStatus" AS ENUM ('INACTIVE', 'ACTIVE', 'ERROR');

-- CreateEnum
CREATE TYPE "ActionPriority" AS ENUM ('LOW', 'MEDIUM', 'HIGH', 'URGENT');

-- CreateEnum
CREATE TYPE "ActionPlanStatus" AS ENUM ('OPEN', 'IN_PROGRESS', 'BLOCKED', 'COMPLETED', 'CANCELLED');

-- CreateEnum
CREATE TYPE "ActionTaskStatus" AS ENUM ('TODO', 'IN_PROGRESS', 'BLOCKED', 'COMPLETED', 'CANCELLED');

-- CreateEnum
CREATE TYPE "ActionEventType" AS ENUM ('PLAN_CREATED', 'PLAN_UPDATED', 'TASK_CREATED', 'TASK_UPDATED', 'COMMENT', 'STATUS_CHANGED');

-- CreateTable
CREATE TABLE "Company" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "slug" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "archivedAt" TIMESTAMP(3),

    CONSTRAINT "Company_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "User" (
    "id" TEXT NOT NULL,
    "name" TEXT,
    "email" TEXT NOT NULL,
    "passwordHash" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "disabledAt" TIMESTAMP(3),

    CONSTRAINT "User_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Membership" (
    "id" TEXT NOT NULL,
    "companyId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "role" "MembershipRole" NOT NULL DEFAULT 'VIEWER',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "revokedAt" TIMESTAMP(3),

    CONSTRAINT "Membership_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Client" (
    "id" TEXT NOT NULL,
    "companyId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "email" TEXT,
    "externalId" TEXT,
    "metadata" JSONB,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "archivedAt" TIMESTAMP(3),

    CONSTRAINT "Client_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Solution" (
    "id" TEXT NOT NULL,
    "companyId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "description" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "archivedAt" TIMESTAMP(3),

    CONSTRAINT "Solution_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ClientSolution" (
    "companyId" TEXT NOT NULL,
    "clientId" TEXT NOT NULL,
    "solutionId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ClientSolution_pkey" PRIMARY KEY ("clientId","solutionId")
);

-- CreateTable
CREATE TABLE "Survey" (
    "id" TEXT NOT NULL,
    "companyId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "description" TEXT,
    "status" "SurveyStatus" NOT NULL DEFAULT 'DRAFT',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "archivedAt" TIMESTAMP(3),

    CONSTRAINT "Survey_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "SurveyRevision" (
    "id" TEXT NOT NULL,
    "companyId" TEXT NOT NULL,
    "surveyId" TEXT NOT NULL,
    "version" INTEGER NOT NULL,
    "title" TEXT NOT NULL,
    "description" TEXT,
    "snapshot" JSONB NOT NULL,
    "publishedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "SurveyRevision_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "SurveyCycle" (
    "id" TEXT NOT NULL,
    "companyId" TEXT NOT NULL,
    "surveyId" TEXT NOT NULL,
    "revisionId" TEXT NOT NULL,
    "clientId" TEXT,
    "year" INTEGER NOT NULL,
    "name" TEXT NOT NULL,
    "status" "CycleStatus" NOT NULL DEFAULT 'PLANNED',
    "startsAt" TIMESTAMP(3),
    "endsAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "archivedAt" TIMESTAMP(3),

    CONSTRAINT "SurveyCycle_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Question" (
    "id" TEXT NOT NULL,
    "companyId" TEXT NOT NULL,
    "surveyId" TEXT NOT NULL,
    "revisionId" TEXT NOT NULL,
    "externalKey" TEXT,
    "text" TEXT NOT NULL,
    "type" "QuestionType" NOT NULL,
    "required" BOOLEAN NOT NULL DEFAULT false,
    "position" INTEGER NOT NULL,
    "minValue" DECIMAL(12,4),
    "maxValue" DECIMAL(12,4),
    "options" JSONB,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Question_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Integration" (
    "id" TEXT NOT NULL,
    "companyId" TEXT NOT NULL,
    "provider" "IntegrationProvider" NOT NULL,
    "name" TEXT NOT NULL,
    "externalFormId" TEXT,
    "status" "IntegrationStatus" NOT NULL DEFAULT 'INACTIVE',
    "credentialsCiphertext" BYTEA,
    "settings" JSONB,
    "lastSyncedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "archivedAt" TIMESTAMP(3),

    CONSTRAINT "Integration_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "SurveyCycleIntegration" (
    "companyId" TEXT NOT NULL,
    "cycleId" TEXT NOT NULL,
    "surveyId" TEXT NOT NULL,
    "revisionId" TEXT NOT NULL,
    "integrationId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "SurveyCycleIntegration_pkey" PRIMARY KEY ("cycleId","integrationId")
);

-- CreateTable
CREATE TABLE "IntegrationQuestionMapping" (
    "id" TEXT NOT NULL,
    "companyId" TEXT NOT NULL,
    "integrationId" TEXT NOT NULL,
    "surveyId" TEXT NOT NULL,
    "revisionId" TEXT NOT NULL,
    "questionId" TEXT NOT NULL,
    "externalQuestionId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "IntegrationQuestionMapping_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Response" (
    "id" TEXT NOT NULL,
    "companyId" TEXT NOT NULL,
    "surveyId" TEXT NOT NULL,
    "revisionId" TEXT NOT NULL,
    "cycleId" TEXT NOT NULL,
    "integrationId" TEXT NOT NULL,
    "externalResponseId" TEXT,
    "ingestionKey" TEXT NOT NULL,
    "respondentEmail" TEXT,
    "submittedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "receivedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "payloadFingerprint" TEXT,

    CONSTRAINT "Response_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ResponseAnswer" (
    "id" TEXT NOT NULL,
    "companyId" TEXT NOT NULL,
    "surveyId" TEXT NOT NULL,
    "revisionId" TEXT NOT NULL,
    "cycleId" TEXT NOT NULL,
    "responseId" TEXT NOT NULL,
    "questionId" TEXT NOT NULL,
    "value" JSONB NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ResponseAnswer_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ActionPlan" (
    "id" TEXT NOT NULL,
    "companyId" TEXT NOT NULL,
    "responseId" TEXT NOT NULL,
    "responseSurveyId" TEXT NOT NULL,
    "responseRevisionId" TEXT NOT NULL,
    "responseCycleId" TEXT NOT NULL,
    "feedbackAnswerId" TEXT,
    "title" TEXT NOT NULL,
    "description" TEXT,
    "priority" "ActionPriority" NOT NULL DEFAULT 'MEDIUM',
    "status" "ActionPlanStatus" NOT NULL DEFAULT 'OPEN',
    "dueAt" TIMESTAMP(3),
    "assigneeMembershipId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "completedAt" TIMESTAMP(3),
    "archivedAt" TIMESTAMP(3),

    CONSTRAINT "ActionPlan_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ActionTask" (
    "id" TEXT NOT NULL,
    "companyId" TEXT NOT NULL,
    "actionPlanId" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "description" TEXT,
    "status" "ActionTaskStatus" NOT NULL DEFAULT 'TODO',
    "dueAt" TIMESTAMP(3),
    "assigneeMembershipId" TEXT,
    "position" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "completedAt" TIMESTAMP(3),

    CONSTRAINT "ActionTask_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ActionEvent" (
    "id" TEXT NOT NULL,
    "companyId" TEXT NOT NULL,
    "actionPlanId" TEXT NOT NULL,
    "actionTaskId" TEXT,
    "actorMembershipId" TEXT,
    "type" "ActionEventType" NOT NULL,
    "body" TEXT,
    "changes" JSONB,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ActionEvent_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "Company_slug_key" ON "Company"("slug");

-- CreateIndex
CREATE INDEX "Company_archivedAt_name_idx" ON "Company"("archivedAt", "name");

-- CreateIndex
CREATE UNIQUE INDEX "User_email_key" ON "User"("email");

-- CreateIndex
CREATE INDEX "Membership_userId_revokedAt_role_idx" ON "Membership"("userId", "revokedAt", "role");

-- CreateIndex
CREATE INDEX "Membership_companyId_revokedAt_role_idx" ON "Membership"("companyId", "revokedAt", "role");

-- CreateIndex
CREATE UNIQUE INDEX "Membership_companyId_userId_key" ON "Membership"("companyId", "userId");

-- CreateIndex
CREATE UNIQUE INDEX "Membership_id_companyId_key" ON "Membership"("id", "companyId");

-- CreateIndex
CREATE INDEX "Client_companyId_archivedAt_name_idx" ON "Client"("companyId", "archivedAt", "name");

-- CreateIndex
CREATE INDEX "Client_companyId_email_idx" ON "Client"("companyId", "email");

-- CreateIndex
CREATE UNIQUE INDEX "Client_id_companyId_key" ON "Client"("id", "companyId");

-- CreateIndex
CREATE UNIQUE INDEX "Client_companyId_externalId_key" ON "Client"("companyId", "externalId");

-- CreateIndex
CREATE INDEX "Solution_companyId_archivedAt_name_idx" ON "Solution"("companyId", "archivedAt", "name");

-- CreateIndex
CREATE UNIQUE INDEX "Solution_id_companyId_key" ON "Solution"("id", "companyId");

-- CreateIndex
CREATE UNIQUE INDEX "Solution_companyId_name_key" ON "Solution"("companyId", "name");

-- CreateIndex
CREATE INDEX "ClientSolution_clientId_companyId_idx" ON "ClientSolution"("clientId", "companyId");

-- CreateIndex
CREATE INDEX "ClientSolution_solutionId_companyId_idx" ON "ClientSolution"("solutionId", "companyId");

-- CreateIndex
CREATE INDEX "ClientSolution_companyId_clientId_idx" ON "ClientSolution"("companyId", "clientId");

-- CreateIndex
CREATE INDEX "Survey_companyId_status_archivedAt_idx" ON "Survey"("companyId", "status", "archivedAt");

-- CreateIndex
CREATE UNIQUE INDEX "Survey_id_companyId_key" ON "Survey"("id", "companyId");

-- CreateIndex
CREATE INDEX "SurveyRevision_surveyId_companyId_idx" ON "SurveyRevision"("surveyId", "companyId");

-- CreateIndex
CREATE INDEX "SurveyRevision_companyId_surveyId_publishedAt_idx" ON "SurveyRevision"("companyId", "surveyId", "publishedAt");

-- CreateIndex
CREATE UNIQUE INDEX "SurveyRevision_id_companyId_surveyId_key" ON "SurveyRevision"("id", "companyId", "surveyId");

-- CreateIndex
CREATE UNIQUE INDEX "SurveyRevision_surveyId_version_key" ON "SurveyRevision"("surveyId", "version");

-- CreateIndex
CREATE INDEX "SurveyCycle_surveyId_companyId_idx" ON "SurveyCycle"("surveyId", "companyId");

-- CreateIndex
CREATE INDEX "SurveyCycle_revisionId_companyId_surveyId_idx" ON "SurveyCycle"("revisionId", "companyId", "surveyId");

-- CreateIndex
CREATE INDEX "SurveyCycle_companyId_surveyId_year_status_idx" ON "SurveyCycle"("companyId", "surveyId", "year", "status");

-- CreateIndex
CREATE INDEX "SurveyCycle_clientId_companyId_idx" ON "SurveyCycle"("clientId", "companyId");

-- CreateIndex
CREATE UNIQUE INDEX "SurveyCycle_id_companyId_surveyId_revisionId_key" ON "SurveyCycle"("id", "companyId", "surveyId", "revisionId");

-- CreateIndex
CREATE INDEX "Question_revisionId_companyId_surveyId_idx" ON "Question"("revisionId", "companyId", "surveyId");

-- CreateIndex
CREATE INDEX "Question_companyId_surveyId_revisionId_idx" ON "Question"("companyId", "surveyId", "revisionId");

-- CreateIndex
CREATE UNIQUE INDEX "Question_id_companyId_surveyId_revisionId_key" ON "Question"("id", "companyId", "surveyId", "revisionId");

-- CreateIndex
CREATE UNIQUE INDEX "Question_revisionId_position_key" ON "Question"("revisionId", "position");

-- CreateIndex
CREATE UNIQUE INDEX "Question_revisionId_externalKey_key" ON "Question"("revisionId", "externalKey");

-- CreateIndex
CREATE INDEX "Integration_companyId_provider_status_archivedAt_idx" ON "Integration"("companyId", "provider", "status", "archivedAt");

-- CreateIndex
CREATE UNIQUE INDEX "Integration_id_companyId_key" ON "Integration"("id", "companyId");

-- CreateIndex
CREATE UNIQUE INDEX "Integration_companyId_provider_externalFormId_key" ON "Integration"("companyId", "provider", "externalFormId");

-- CreateIndex
CREATE INDEX "SurveyCycleIntegration_cycleId_companyId_surveyId_revisionI_idx" ON "SurveyCycleIntegration"("cycleId", "companyId", "surveyId", "revisionId");

-- CreateIndex
CREATE INDEX "SurveyCycleIntegration_integrationId_companyId_idx" ON "SurveyCycleIntegration"("integrationId", "companyId");

-- CreateIndex
CREATE INDEX "SurveyCycleIntegration_companyId_cycleId_idx" ON "SurveyCycleIntegration"("companyId", "cycleId");

-- CreateIndex
CREATE UNIQUE INDEX "SurveyCycleIntegration_cycleId_integrationId_companyId_surv_key" ON "SurveyCycleIntegration"("cycleId", "integrationId", "companyId", "surveyId", "revisionId");

-- CreateIndex
CREATE INDEX "IntegrationQuestionMapping_integrationId_companyId_idx" ON "IntegrationQuestionMapping"("integrationId", "companyId");

-- CreateIndex
CREATE INDEX "IntegrationQuestionMapping_revisionId_companyId_surveyId_idx" ON "IntegrationQuestionMapping"("revisionId", "companyId", "surveyId");

-- CreateIndex
CREATE INDEX "IntegrationQuestionMapping_questionId_companyId_surveyId_re_idx" ON "IntegrationQuestionMapping"("questionId", "companyId", "surveyId", "revisionId");

-- CreateIndex
CREATE INDEX "IntegrationQuestionMapping_companyId_integrationId_revision_idx" ON "IntegrationQuestionMapping"("companyId", "integrationId", "revisionId");

-- CreateIndex
CREATE UNIQUE INDEX "IntegrationQuestionMapping_integrationId_revisionId_externa_key" ON "IntegrationQuestionMapping"("integrationId", "revisionId", "externalQuestionId");

-- CreateIndex
CREATE UNIQUE INDEX "IntegrationQuestionMapping_integrationId_questionId_revisio_key" ON "IntegrationQuestionMapping"("integrationId", "questionId", "revisionId");

-- CreateIndex
CREATE INDEX "Response_cycleId_integrationId_companyId_surveyId_revisionI_idx" ON "Response"("cycleId", "integrationId", "companyId", "surveyId", "revisionId");

-- CreateIndex
CREATE INDEX "Response_cycleId_companyId_idx" ON "Response"("cycleId", "companyId");

-- CreateIndex
CREATE INDEX "Response_integrationId_companyId_receivedAt_idx" ON "Response"("integrationId", "companyId", "receivedAt");

-- CreateIndex
CREATE INDEX "Response_companyId_submittedAt_idx" ON "Response"("companyId", "submittedAt");

-- CreateIndex
CREATE UNIQUE INDEX "Response_id_companyId_surveyId_revisionId_cycleId_key" ON "Response"("id", "companyId", "surveyId", "revisionId", "cycleId");

-- CreateIndex
CREATE UNIQUE INDEX "Response_integrationId_externalResponseId_key" ON "Response"("integrationId", "externalResponseId");

-- CreateIndex
CREATE UNIQUE INDEX "Response_integrationId_ingestionKey_key" ON "Response"("integrationId", "ingestionKey");

-- CreateIndex
CREATE INDEX "ResponseAnswer_responseId_companyId_surveyId_revisionId_cyc_idx" ON "ResponseAnswer"("responseId", "companyId", "surveyId", "revisionId", "cycleId");

-- CreateIndex
CREATE INDEX "ResponseAnswer_questionId_companyId_surveyId_revisionId_idx" ON "ResponseAnswer"("questionId", "companyId", "surveyId", "revisionId");

-- CreateIndex
CREATE INDEX "ResponseAnswer_companyId_cycleId_idx" ON "ResponseAnswer"("companyId", "cycleId");

-- CreateIndex
CREATE UNIQUE INDEX "ResponseAnswer_responseId_questionId_key" ON "ResponseAnswer"("responseId", "questionId");

-- CreateIndex
CREATE UNIQUE INDEX "ResponseAnswer_id_companyId_responseId_key" ON "ResponseAnswer"("id", "companyId", "responseId");

-- CreateIndex
CREATE INDEX "ActionPlan_companyId_status_priority_dueAt_idx" ON "ActionPlan"("companyId", "status", "priority", "dueAt");

-- CreateIndex
CREATE INDEX "ActionPlan_responseId_companyId_responseSurveyId_responseRe_idx" ON "ActionPlan"("responseId", "companyId", "responseSurveyId", "responseRevisionId", "responseCycleId");

-- CreateIndex
CREATE INDEX "ActionPlan_responseId_companyId_idx" ON "ActionPlan"("responseId", "companyId");

-- CreateIndex
CREATE INDEX "ActionPlan_feedbackAnswerId_companyId_responseId_idx" ON "ActionPlan"("feedbackAnswerId", "companyId", "responseId");

-- CreateIndex
CREATE INDEX "ActionPlan_assigneeMembershipId_companyId_status_idx" ON "ActionPlan"("assigneeMembershipId", "companyId", "status");

-- CreateIndex
CREATE UNIQUE INDEX "ActionPlan_id_companyId_key" ON "ActionPlan"("id", "companyId");

-- CreateIndex
CREATE INDEX "ActionTask_companyId_idx" ON "ActionTask"("companyId");

-- CreateIndex
CREATE INDEX "ActionTask_actionPlanId_companyId_status_position_idx" ON "ActionTask"("actionPlanId", "companyId", "status", "position");

-- CreateIndex
CREATE INDEX "ActionTask_assigneeMembershipId_companyId_status_idx" ON "ActionTask"("assigneeMembershipId", "companyId", "status");

-- CreateIndex
CREATE UNIQUE INDEX "ActionTask_id_companyId_key" ON "ActionTask"("id", "companyId");

-- CreateIndex
CREATE UNIQUE INDEX "ActionTask_id_companyId_actionPlanId_key" ON "ActionTask"("id", "companyId", "actionPlanId");

-- CreateIndex
CREATE INDEX "ActionEvent_actionPlanId_companyId_createdAt_idx" ON "ActionEvent"("actionPlanId", "companyId", "createdAt");

-- CreateIndex
CREATE INDEX "ActionEvent_actionTaskId_companyId_actionPlanId_idx" ON "ActionEvent"("actionTaskId", "companyId", "actionPlanId");

-- CreateIndex
CREATE INDEX "ActionEvent_actorMembershipId_companyId_idx" ON "ActionEvent"("actorMembershipId", "companyId");

-- CreateIndex
CREATE INDEX "ActionEvent_companyId_createdAt_idx" ON "ActionEvent"("companyId", "createdAt");

-- AddForeignKey
ALTER TABLE "Membership" ADD CONSTRAINT "Membership_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "Company"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Membership" ADD CONSTRAINT "Membership_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Client" ADD CONSTRAINT "Client_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "Company"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Solution" ADD CONSTRAINT "Solution_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "Company"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ClientSolution" ADD CONSTRAINT "ClientSolution_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "Company"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ClientSolution" ADD CONSTRAINT "ClientSolution_clientId_companyId_fkey" FOREIGN KEY ("clientId", "companyId") REFERENCES "Client"("id", "companyId") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ClientSolution" ADD CONSTRAINT "ClientSolution_solutionId_companyId_fkey" FOREIGN KEY ("solutionId", "companyId") REFERENCES "Solution"("id", "companyId") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Survey" ADD CONSTRAINT "Survey_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "Company"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SurveyRevision" ADD CONSTRAINT "SurveyRevision_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "Company"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SurveyRevision" ADD CONSTRAINT "SurveyRevision_surveyId_companyId_fkey" FOREIGN KEY ("surveyId", "companyId") REFERENCES "Survey"("id", "companyId") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SurveyCycle" ADD CONSTRAINT "SurveyCycle_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "Company"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SurveyCycle" ADD CONSTRAINT "SurveyCycle_surveyId_companyId_fkey" FOREIGN KEY ("surveyId", "companyId") REFERENCES "Survey"("id", "companyId") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SurveyCycle" ADD CONSTRAINT "SurveyCycle_revisionId_companyId_surveyId_fkey" FOREIGN KEY ("revisionId", "companyId", "surveyId") REFERENCES "SurveyRevision"("id", "companyId", "surveyId") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SurveyCycle" ADD CONSTRAINT "SurveyCycle_clientId_companyId_fkey" FOREIGN KEY ("clientId", "companyId") REFERENCES "Client"("id", "companyId") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Question" ADD CONSTRAINT "Question_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "Company"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Question" ADD CONSTRAINT "Question_revisionId_companyId_surveyId_fkey" FOREIGN KEY ("revisionId", "companyId", "surveyId") REFERENCES "SurveyRevision"("id", "companyId", "surveyId") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Integration" ADD CONSTRAINT "Integration_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "Company"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SurveyCycleIntegration" ADD CONSTRAINT "SurveyCycleIntegration_cycleId_companyId_surveyId_revision_fkey" FOREIGN KEY ("cycleId", "companyId", "surveyId", "revisionId") REFERENCES "SurveyCycle"("id", "companyId", "surveyId", "revisionId") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SurveyCycleIntegration" ADD CONSTRAINT "SurveyCycleIntegration_integrationId_companyId_fkey" FOREIGN KEY ("integrationId", "companyId") REFERENCES "Integration"("id", "companyId") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "IntegrationQuestionMapping" ADD CONSTRAINT "IntegrationQuestionMapping_integrationId_companyId_fkey" FOREIGN KEY ("integrationId", "companyId") REFERENCES "Integration"("id", "companyId") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "IntegrationQuestionMapping" ADD CONSTRAINT "IntegrationQuestionMapping_revisionId_companyId_surveyId_fkey" FOREIGN KEY ("revisionId", "companyId", "surveyId") REFERENCES "SurveyRevision"("id", "companyId", "surveyId") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "IntegrationQuestionMapping" ADD CONSTRAINT "IntegrationQuestionMapping_questionId_companyId_surveyId_r_fkey" FOREIGN KEY ("questionId", "companyId", "surveyId", "revisionId") REFERENCES "Question"("id", "companyId", "surveyId", "revisionId") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Response" ADD CONSTRAINT "Response_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "Company"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Response" ADD CONSTRAINT "Response_cycleId_integrationId_companyId_surveyId_revision_fkey" FOREIGN KEY ("cycleId", "integrationId", "companyId", "surveyId", "revisionId") REFERENCES "SurveyCycleIntegration"("cycleId", "integrationId", "companyId", "surveyId", "revisionId") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ResponseAnswer" ADD CONSTRAINT "ResponseAnswer_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "Company"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ResponseAnswer" ADD CONSTRAINT "ResponseAnswer_responseId_companyId_surveyId_revisionId_cy_fkey" FOREIGN KEY ("responseId", "companyId", "surveyId", "revisionId", "cycleId") REFERENCES "Response"("id", "companyId", "surveyId", "revisionId", "cycleId") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ResponseAnswer" ADD CONSTRAINT "ResponseAnswer_questionId_companyId_surveyId_revisionId_fkey" FOREIGN KEY ("questionId", "companyId", "surveyId", "revisionId") REFERENCES "Question"("id", "companyId", "surveyId", "revisionId") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ActionPlan" ADD CONSTRAINT "ActionPlan_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "Company"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ActionPlan" ADD CONSTRAINT "ActionPlan_responseId_companyId_responseSurveyId_responseR_fkey" FOREIGN KEY ("responseId", "companyId", "responseSurveyId", "responseRevisionId", "responseCycleId") REFERENCES "Response"("id", "companyId", "surveyId", "revisionId", "cycleId") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ActionPlan" ADD CONSTRAINT "ActionPlan_feedbackAnswerId_companyId_responseId_fkey" FOREIGN KEY ("feedbackAnswerId", "companyId", "responseId") REFERENCES "ResponseAnswer"("id", "companyId", "responseId") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ActionPlan" ADD CONSTRAINT "ActionPlan_assigneeMembershipId_companyId_fkey" FOREIGN KEY ("assigneeMembershipId", "companyId") REFERENCES "Membership"("id", "companyId") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ActionTask" ADD CONSTRAINT "ActionTask_actionPlanId_companyId_fkey" FOREIGN KEY ("actionPlanId", "companyId") REFERENCES "ActionPlan"("id", "companyId") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ActionTask" ADD CONSTRAINT "ActionTask_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "Company"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ActionTask" ADD CONSTRAINT "ActionTask_assigneeMembershipId_companyId_fkey" FOREIGN KEY ("assigneeMembershipId", "companyId") REFERENCES "Membership"("id", "companyId") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ActionEvent" ADD CONSTRAINT "ActionEvent_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "Company"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ActionEvent" ADD CONSTRAINT "ActionEvent_actionPlanId_companyId_fkey" FOREIGN KEY ("actionPlanId", "companyId") REFERENCES "ActionPlan"("id", "companyId") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ActionEvent" ADD CONSTRAINT "ActionEvent_actionTaskId_companyId_actionPlanId_fkey" FOREIGN KEY ("actionTaskId", "companyId", "actionPlanId") REFERENCES "ActionTask"("id", "companyId", "actionPlanId") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ActionEvent" ADD CONSTRAINT "ActionEvent_actorMembershipId_companyId_fkey" FOREIGN KEY ("actorMembershipId", "companyId") REFERENCES "Membership"("id", "companyId") ON DELETE RESTRICT ON UPDATE CASCADE;
