BEGIN;

ALTER TABLE "SurveyRevision"
  ADD COLUMN IF NOT EXISTS "targetAudience" "SurveyAudience";

ALTER TABLE "Question"
  ADD COLUMN IF NOT EXISTS "audience" "SurveyAudience" NOT NULL DEFAULT 'BOTH';

ALTER TABLE "Response"
  ADD COLUMN IF NOT EXISTS "respondentAudience" "SurveyAudience";

CREATE INDEX IF NOT EXISTS "Response_companyId_surveyId_respondentAudience_submittedAt_idx"
  ON "Response"("companyId", "surveyId", "respondentAudience", "submittedAt");

COMMIT;
