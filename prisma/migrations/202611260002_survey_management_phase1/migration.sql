CREATE TYPE "SurveyType" AS ENUM ('NPS', 'CSAT', 'CES', 'CUSTOM');

CREATE TYPE "SurveyRevisionStatus" AS ENUM ('DRAFT', 'PUBLISHED');

ALTER TYPE "QuestionType" ADD VALUE 'TEXT_SHORT' BEFORE 'SINGLE_CHOICE';
ALTER TYPE "QuestionType" ADD VALUE 'TEXT_LONG' BEFORE 'SINGLE_CHOICE';

ALTER TABLE "SurveyRevision"
  ADD COLUMN "type" "SurveyType" NOT NULL DEFAULT 'CUSTOM',
  ADD COLUMN "status" "SurveyRevisionStatus" NOT NULL DEFAULT 'PUBLISHED';

ALTER TABLE "SurveyRevision"
  ALTER COLUMN "publishedAt" DROP NOT NULL,
  ALTER COLUMN "publishedAt" DROP DEFAULT;

CREATE INDEX "SurveyRevision_companyId_status_publishedAt_idx"
  ON "SurveyRevision"("companyId", "status", "publishedAt");
