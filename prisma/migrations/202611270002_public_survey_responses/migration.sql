BEGIN;

ALTER TABLE "SurveyForm"
  ADD COLUMN "publicTokenHash" TEXT,
  ADD COLUMN "publicPublishedAt" TIMESTAMP(3),
  ADD COLUMN "publicRevokedAt" TIMESTAMP(3);

CREATE UNIQUE INDEX "SurveyForm_publicTokenHash_key"
  ON "SurveyForm"("publicTokenHash");

ALTER TABLE "Response"
  ALTER COLUMN "integrationId" DROP NOT NULL,
  ADD COLUMN "publicSubmissionKey" TEXT;

CREATE UNIQUE INDEX "Response_publicSubmissionKey_key"
  ON "Response"("publicSubmissionKey");

ALTER TABLE "Response"
  ADD CONSTRAINT "Response_origin_check"
  CHECK (
    ("integrationId" IS NOT NULL AND "publicSubmissionKey" IS NULL)
    OR
    ("integrationId" IS NULL AND "publicSubmissionKey" IS NOT NULL)
  );

COMMIT;
