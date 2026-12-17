ALTER TYPE "QuestionType" ADD VALUE IF NOT EXISTS 'STAR_RATING';
ALTER TYPE "QuestionType" ADD VALUE IF NOT EXISTS 'YES_NO';
ALTER TYPE "QuestionType" ADD VALUE IF NOT EXISTS 'DATE';
ALTER TYPE "QuestionType" ADD VALUE IF NOT EXISTS 'EMAIL';
ALTER TYPE "QuestionType" ADD VALUE IF NOT EXISTS 'MULTIPLE_CHOICE_GRID';

BEGIN;

CREATE TABLE "SurveySection" (
  "id" TEXT NOT NULL,
  "companyId" TEXT NOT NULL,
  "surveyId" TEXT NOT NULL,
  "revisionId" TEXT NOT NULL,
  "title" TEXT NOT NULL,
  "description" TEXT,
  "position" INTEGER NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "SurveySection_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "SurveySection_id_companyId_surveyId_revisionId_key"
  ON "SurveySection"("id", "companyId", "surveyId", "revisionId");
CREATE UNIQUE INDEX "SurveySection_revisionId_position_key"
  ON "SurveySection"("revisionId", "position");
CREATE INDEX "SurveySection_revisionId_companyId_surveyId_idx"
  ON "SurveySection"("revisionId", "companyId", "surveyId");

ALTER TABLE "SurveySection"
  ADD CONSTRAINT "SurveySection_companyId_fkey"
  FOREIGN KEY ("companyId") REFERENCES "Company"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "SurveySection"
  ADD CONSTRAINT "SurveySection_revisionId_companyId_surveyId_fkey"
  FOREIGN KEY ("revisionId", "companyId", "surveyId")
  REFERENCES "SurveyRevision"("id", "companyId", "surveyId") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "Question"
  ADD COLUMN "sectionId" TEXT,
  ADD COLUMN "instructions" TEXT,
  ADD COLUMN "minSelections" INTEGER,
  ADD COLUMN "maxSelections" INTEGER,
  ADD COLUMN "settings" JSONB;
ALTER TABLE "Question"
  ADD CONSTRAINT "Question_sectionId_companyId_surveyId_revisionId_fkey"
  FOREIGN KEY ("sectionId", "companyId", "surveyId", "revisionId")
  REFERENCES "SurveySection"("id", "companyId", "surveyId", "revisionId")
  ON DELETE RESTRICT ON UPDATE CASCADE;
CREATE INDEX "Question_sectionId_companyId_surveyId_revisionId_idx"
  ON "Question"("sectionId", "companyId", "surveyId", "revisionId");

ALTER TABLE "SurveyForm"
  ALTER COLUMN "cycleId" DROP NOT NULL,
  ADD COLUMN "clientId" TEXT,
  ADD COLUMN "hasCycle" BOOLEAN NOT NULL DEFAULT false;
UPDATE "SurveyForm" SET "hasCycle" = ("cycleId" IS NOT NULL);
ALTER TABLE "SurveyForm"
  ADD CONSTRAINT "SurveyForm_clientId_companyId_fkey"
  FOREIGN KEY ("clientId", "companyId") REFERENCES "Client"("id", "companyId")
  ON DELETE RESTRICT ON UPDATE CASCADE;
CREATE UNIQUE INDEX "SurveyForm_id_companyId_surveyId_revisionId_key"
  ON "SurveyForm"("id", "companyId", "surveyId", "revisionId");
CREATE UNIQUE INDEX "SurveyForm_id_companyId_surveyId_revisionId_hasCycle_key"
  ON "SurveyForm"("id", "companyId", "surveyId", "revisionId", "hasCycle");
CREATE INDEX "SurveyForm_companyId_clientId_status_idx"
  ON "SurveyForm"("companyId", "clientId", "status");
CREATE UNIQUE INDEX "SurveyForm_direct_revision_client_key"
  ON "SurveyForm"("companyId", "surveyId", "revisionId", COALESCE("clientId", ''))
  WHERE "cycleId" IS NULL;

ALTER TABLE "Response"
  ALTER COLUMN "cycleId" DROP NOT NULL,
  ADD COLUMN "hasCycle" BOOLEAN NOT NULL DEFAULT false;
UPDATE "Response" SET "hasCycle" = ("cycleId" IS NOT NULL);
CREATE INDEX "Response_form_scope_idx"
  ON "Response"("formId", "companyId", "surveyId", "revisionId", "hasCycle");
CREATE UNIQUE INDEX "Response_id_companyId_surveyId_revisionId_key"
  ON "Response"("id", "companyId", "surveyId", "revisionId");
CREATE UNIQUE INDEX "Response_id_companyId_surveyId_revisionId_hasCycle_key"
  ON "Response"("id", "companyId", "surveyId", "revisionId", "hasCycle");

ALTER TABLE "ResponseAnswer"
  ALTER COLUMN "cycleId" DROP NOT NULL,
  ADD COLUMN "hasCycle" BOOLEAN NOT NULL DEFAULT false;
UPDATE "ResponseAnswer" SET "hasCycle" = ("cycleId" IS NOT NULL);
CREATE INDEX "ResponseAnswer_response_scope_idx"
  ON "ResponseAnswer"("responseId", "companyId", "surveyId", "revisionId", "hasCycle");

ALTER TABLE "ActionPlan"
  ALTER COLUMN "responseCycleId" DROP NOT NULL,
  ADD COLUMN "hasCycle" BOOLEAN NOT NULL DEFAULT false;
UPDATE "ActionPlan" SET "hasCycle" = ("responseCycleId" IS NOT NULL);
CREATE INDEX "ActionPlan_response_scope_idx"
  ON "ActionPlan"("responseId", "companyId", "responseSurveyId", "responseRevisionId", "hasCycle");

ALTER TABLE "ActionPlanEvidence"
  ALTER COLUMN "responseCycleId" DROP NOT NULL,
  ADD COLUMN "hasCycle" BOOLEAN NOT NULL DEFAULT false;
UPDATE "ActionPlanEvidence" SET "hasCycle" = ("responseCycleId" IS NOT NULL);
CREATE INDEX "ActionPlanEvidence_response_scope_idx"
  ON "ActionPlanEvidence"("responseId", "companyId", "responseSurveyId", "responseRevisionId", "hasCycle");

CREATE FUNCTION "set_has_cycle"() RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  NEW := jsonb_populate_record(
    NEW,
    jsonb_build_object(
      'hasCycle',
      (to_jsonb(NEW) ->> TG_ARGV[0]) IS NOT NULL
    )
  );
  RETURN NEW;
END;
$$;

CREATE TRIGGER "SurveyForm_set_hasCycle"
  BEFORE INSERT OR UPDATE OF "cycleId" ON "SurveyForm"
  FOR EACH ROW EXECUTE FUNCTION "set_has_cycle"('cycleId');
CREATE TRIGGER "Response_set_hasCycle"
  BEFORE INSERT OR UPDATE OF "cycleId" ON "Response"
  FOR EACH ROW EXECUTE FUNCTION "set_has_cycle"('cycleId');
CREATE TRIGGER "ResponseAnswer_set_hasCycle"
  BEFORE INSERT OR UPDATE OF "cycleId" ON "ResponseAnswer"
  FOR EACH ROW EXECUTE FUNCTION "set_has_cycle"('cycleId');
CREATE TRIGGER "ActionPlan_set_hasCycle"
  BEFORE INSERT OR UPDATE OF "responseCycleId" ON "ActionPlan"
  FOR EACH ROW EXECUTE FUNCTION "set_has_cycle"('responseCycleId');
CREATE TRIGGER "ActionPlanEvidence_set_hasCycle"
  BEFORE INSERT OR UPDATE OF "responseCycleId" ON "ActionPlanEvidence"
  FOR EACH ROW EXECUTE FUNCTION "set_has_cycle"('responseCycleId');

ALTER TABLE "SurveyForm"
  ADD CONSTRAINT "SurveyForm_hasCycle_matches_cycleId_check"
  CHECK ("hasCycle" = ("cycleId" IS NOT NULL));
ALTER TABLE "Response"
  ADD CONSTRAINT "Response_hasCycle_matches_cycleId_check"
  CHECK ("hasCycle" = ("cycleId" IS NOT NULL)),
  ADD CONSTRAINT "Response_requires_form_without_cycle_check"
  CHECK ("cycleId" IS NOT NULL OR "formId" IS NOT NULL);
ALTER TABLE "ResponseAnswer"
  ADD CONSTRAINT "ResponseAnswer_hasCycle_matches_cycleId_check"
  CHECK ("hasCycle" = ("cycleId" IS NOT NULL));
ALTER TABLE "ActionPlan"
  ADD CONSTRAINT "ActionPlan_hasCycle_matches_responseCycleId_check"
  CHECK ("hasCycle" = ("responseCycleId" IS NOT NULL));
ALTER TABLE "ActionPlanEvidence"
  ADD CONSTRAINT "ActionPlanEvidence_hasCycle_matches_responseCycleId_check"
  CHECK ("hasCycle" = ("responseCycleId" IS NOT NULL));

ALTER TABLE "Response"
  ADD CONSTRAINT "Response_form_scope_fkey"
  FOREIGN KEY ("formId", "companyId", "surveyId", "revisionId", "hasCycle")
  REFERENCES "SurveyForm"("id", "companyId", "surveyId", "revisionId", "hasCycle")
  ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "ResponseAnswer"
  ADD CONSTRAINT "ResponseAnswer_response_scope_fkey"
  FOREIGN KEY ("responseId", "companyId", "surveyId", "revisionId", "hasCycle")
  REFERENCES "Response"("id", "companyId", "surveyId", "revisionId", "hasCycle")
  ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "ActionPlan"
  ADD CONSTRAINT "ActionPlan_response_scope_fkey"
  FOREIGN KEY ("responseId", "companyId", "responseSurveyId", "responseRevisionId", "hasCycle")
  REFERENCES "Response"("id", "companyId", "surveyId", "revisionId", "hasCycle")
  ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "ActionPlanEvidence"
  ADD CONSTRAINT "ActionPlanEvidence_response_scope_fkey"
  FOREIGN KEY ("responseId", "companyId", "responseSurveyId", "responseRevisionId", "hasCycle")
  REFERENCES "Response"("id", "companyId", "surveyId", "revisionId", "hasCycle")
  ON DELETE RESTRICT ON UPDATE CASCADE;

COMMIT;
