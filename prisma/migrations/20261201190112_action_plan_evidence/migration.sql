-- CreateTable
CREATE TABLE "ActionPlanEvidence" (
    "id" TEXT NOT NULL,
    "companyId" TEXT NOT NULL,
    "actionPlanId" TEXT NOT NULL,
    "responseId" TEXT NOT NULL,
    "responseSurveyId" TEXT NOT NULL,
    "responseRevisionId" TEXT NOT NULL,
    "responseCycleId" TEXT NOT NULL,
    "responseAnswerId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ActionPlanEvidence_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "ActionPlanEvidence_companyId_actionPlanId_idx" ON "ActionPlanEvidence"("companyId", "actionPlanId");

-- CreateIndex
CREATE INDEX "ActionPlanEvidence_responseId_companyId_idx" ON "ActionPlanEvidence"("responseId", "companyId");

-- CreateIndex
CREATE INDEX "ActionPlanEvidence_responseAnswerId_companyId_responseId_idx" ON "ActionPlanEvidence"("responseAnswerId", "companyId", "responseId");

-- CreateIndex
CREATE UNIQUE INDEX "ActionPlanEvidence_actionPlanId_responseAnswerId_key" ON "ActionPlanEvidence"("actionPlanId", "responseAnswerId");

-- RenameForeignKey
ALTER TABLE "SurveyFormSourceBackfillReview" RENAME CONSTRAINT "SurveyFormSourceBackfillReview_cycle_integration_company_survey" TO "SurveyFormSourceBackfillReview_cycleId_integrationId_compa_fkey";

-- AddForeignKey
ALTER TABLE "ActionPlanEvidence" ADD CONSTRAINT "ActionPlanEvidence_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "Company"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ActionPlanEvidence" ADD CONSTRAINT "ActionPlanEvidence_actionPlanId_companyId_fkey" FOREIGN KEY ("actionPlanId", "companyId") REFERENCES "ActionPlan"("id", "companyId") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ActionPlanEvidence" ADD CONSTRAINT "ActionPlanEvidence_responseId_companyId_responseSurveyId_r_fkey" FOREIGN KEY ("responseId", "companyId", "responseSurveyId", "responseRevisionId", "responseCycleId") REFERENCES "Response"("id", "companyId", "surveyId", "revisionId", "cycleId") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ActionPlanEvidence" ADD CONSTRAINT "ActionPlanEvidence_responseAnswerId_companyId_responseId_fkey" FOREIGN KEY ("responseAnswerId", "companyId", "responseId") REFERENCES "ResponseAnswer"("id", "companyId", "responseId") ON DELETE RESTRICT ON UPDATE CASCADE;
