-- Logical forms, provider sources, and cross-source response identity.
-- Requires migrations 001 and 002. Migration 003 may be applied; its cycle-only
-- unique index is removed below because one logical form can have two sources.
-- All DDL/backfill is transactional. Existing response rows and source bindings
-- are preserved; ambiguous source bindings are recorded for manual review.
BEGIN;

-- Fail closed if legacy scope cannot be proven. The transaction ensures no DDL or data
-- changes survive this preflight failure; an operator must inspect the offending rows.
DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM "SurveyCycle" c
    LEFT JOIN "SurveyRevision" r
      ON r."id" = c."revisionId" AND r."companyId" = c."companyId" AND r."surveyId" = c."surveyId"
    WHERE r."id" IS NULL
  ) THEN
    RAISE EXCEPTION 'SurveyForm backfill blocked: a cycle has no matching survey revision.'
      USING ERRCODE = '23503';
  END IF;

  IF EXISTS (
    SELECT 1 FROM "Response" r
    LEFT JOIN "SurveyCycle" c
      ON c."id" = r."cycleId" AND c."companyId" = r."companyId"
      AND c."surveyId" = r."surveyId" AND c."revisionId" = r."revisionId"
    WHERE c."id" IS NULL
  ) THEN
    RAISE EXCEPTION 'SurveyForm backfill blocked: a response has no matching cycle scope.'
      USING ERRCODE = '23503';
  END IF;
END;
$$;

CREATE TYPE "SurveyFormStatus" AS ENUM ('DRAFT', 'ACTIVE', 'PAUSED', 'ARCHIVED');
CREATE TYPE "SurveyFormSourceRole" AS ENUM ('PRIMARY', 'COMPLEMENTARY');
CREATE TYPE "ResponseReconciliationStatus" AS ENUM ('PENDING', 'MATCHED', 'PROMOTED', 'REJECTED');
CREATE TYPE "FormSourceReviewStatus" AS ENUM ('OPEN', 'RESOLVED');

CREATE TABLE "SurveyForm" (
  "id" TEXT NOT NULL,
  "companyId" TEXT NOT NULL,
  "surveyId" TEXT NOT NULL,
  "revisionId" TEXT NOT NULL,
  "cycleId" TEXT NOT NULL,
  "name" TEXT NOT NULL,
  "status" "SurveyFormStatus" NOT NULL DEFAULT 'DRAFT',
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "SurveyForm_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "SurveyForm_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "Company"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "SurveyForm_surveyId_companyId_fkey" FOREIGN KEY ("surveyId", "companyId") REFERENCES "Survey"("id", "companyId") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "SurveyForm_revisionId_companyId_surveyId_fkey" FOREIGN KEY ("revisionId", "companyId", "surveyId") REFERENCES "SurveyRevision"("id", "companyId", "surveyId") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "SurveyForm_cycleId_companyId_surveyId_revisionId_fkey" FOREIGN KEY ("cycleId", "companyId", "surveyId", "revisionId") REFERENCES "SurveyCycle"("id", "companyId", "surveyId", "revisionId") ON DELETE RESTRICT ON UPDATE CASCADE
);
CREATE UNIQUE INDEX "SurveyForm_cycleId_key" ON "SurveyForm"("cycleId");
CREATE UNIQUE INDEX "SurveyForm_id_companyId_key" ON "SurveyForm"("id", "companyId");
CREATE UNIQUE INDEX "SurveyForm_id_companyId_surveyId_revisionId_cycleId_key" ON "SurveyForm"("id", "companyId", "surveyId", "revisionId", "cycleId");
CREATE UNIQUE INDEX "SurveyForm_cycleId_companyId_surveyId_revisionId_key" ON "SurveyForm"("cycleId", "companyId", "surveyId", "revisionId");
CREATE INDEX "SurveyForm_companyId_surveyId_status_idx" ON "SurveyForm"("companyId", "surveyId", "status");

-- Safe backfill: each cycle already contains explicit, FK-protected survey/revision IDs.
-- The revision title is reused as the form name; no association is inferred from answers.
INSERT INTO "SurveyForm" ("id", "companyId", "surveyId", "revisionId", "cycleId", "name", "status", "updatedAt")
SELECT 'legacy-form-' || c."id", c."companyId", c."surveyId", c."revisionId", c."id", r."title", 'DRAFT', CURRENT_TIMESTAMP
FROM "SurveyCycle" c
JOIN "SurveyRevision" r
  ON r."id" = c."revisionId" AND r."companyId" = c."companyId" AND r."surveyId" = c."surveyId";

-- Integration.provider must match SurveyFormSource.sourceType.
CREATE UNIQUE INDEX "Integration_id_companyId_provider_key" ON "Integration"("id", "companyId", "provider");

CREATE TABLE "SurveyFormSource" (
  "id" TEXT NOT NULL,
  "companyId" TEXT NOT NULL,
  "formId" TEXT NOT NULL,
  "integrationId" TEXT NOT NULL,
  "sourceType" "IntegrationProvider" NOT NULL,
  "sourceRole" "SurveyFormSourceRole" NOT NULL,
  "externalResourceId" TEXT,
  "configuration" JSONB,
  "status" "IntegrationStatus" NOT NULL DEFAULT 'INACTIVE',
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "SurveyFormSource_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "SurveyFormSource_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "Company"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "SurveyFormSource_formId_companyId_fkey" FOREIGN KEY ("formId", "companyId") REFERENCES "SurveyForm"("id", "companyId") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "SurveyFormSource_integrationId_companyId_sourceType_fkey" FOREIGN KEY ("integrationId", "companyId", "sourceType") REFERENCES "Integration"("id", "companyId", "provider") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "SurveyFormSource_role_provider_check" CHECK (
    ("sourceRole" = 'PRIMARY' AND "sourceType" = 'GOOGLE_FORMS') OR
    ("sourceRole" = 'COMPLEMENTARY' AND "sourceType" = 'GOOGLE_SHEETS')
  )
);
CREATE UNIQUE INDEX "SurveyFormSource_id_companyId_formId_integrationId_key" ON "SurveyFormSource"("id", "companyId", "formId", "integrationId");
CREATE UNIQUE INDEX "SurveyFormSource_id_companyId_formId_key" ON "SurveyFormSource"("id", "companyId", "formId");
CREATE UNIQUE INDEX "SurveyFormSource_formId_sourceRole_key" ON "SurveyFormSource"("formId", "sourceRole");
CREATE UNIQUE INDEX "SurveyFormSource_companyId_sourceType_externalResourceId_key" ON "SurveyFormSource"("companyId", "sourceType", "externalResourceId");
CREATE INDEX "SurveyFormSource_companyId_formId_status_idx" ON "SurveyFormSource"("companyId", "formId", "status");

-- Backfill only an isolated, single Google Forms binding. Other legacy links remain untouched
-- and are recorded below because provider IDs alone cannot prove a Forms/Sheets pairing.
WITH per_cycle AS (
  SELECT s."cycleId", count(*) AS source_count
  FROM "SurveyCycleIntegration" s
  GROUP BY s."cycleId"
), safe_primary AS (
  SELECT f."id" AS "formId", f."companyId", s."cycleId", s."integrationId", i."provider", i."externalFormId", i."status"
  FROM per_cycle pc
  JOIN "SurveyCycleIntegration" s ON s."cycleId" = pc."cycleId"
  JOIN "Integration" i ON i."id" = s."integrationId" AND i."companyId" = s."companyId"
  JOIN "SurveyForm" f ON f."cycleId" = s."cycleId" AND f."companyId" = s."companyId"
    AND f."surveyId" = s."surveyId" AND f."revisionId" = s."revisionId"
  WHERE pc.source_count = 1 AND i."provider" = 'GOOGLE_FORMS' AND i."archivedAt" IS NULL
    AND (SELECT count(*) FROM "SurveyCycleIntegration" reused WHERE reused."integrationId" = s."integrationId") = 1
)
INSERT INTO "SurveyFormSource" (
  "id", "companyId", "formId", "integrationId", "sourceType", "sourceRole", "externalResourceId", "status", "updatedAt"
)
SELECT 'legacy-source-' || p."cycleId" || '-' || p."integrationId", p."companyId", p."formId",
  p."integrationId", p."provider", 'PRIMARY', p."externalFormId", p."status", CURRENT_TIMESTAMP
FROM safe_primary p;

CREATE TABLE "SurveyFormSourceBackfillReview" (
  "id" TEXT NOT NULL,
  "companyId" TEXT NOT NULL,
  "formId" TEXT NOT NULL,
  "cycleId" TEXT NOT NULL,
  "surveyId" TEXT NOT NULL,
  "revisionId" TEXT NOT NULL,
  "integrationId" TEXT NOT NULL,
  "reason" TEXT NOT NULL,
  "status" "FormSourceReviewStatus" NOT NULL DEFAULT 'OPEN',
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "SurveyFormSourceBackfillReview_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "SurveyFormSourceBackfillReview_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "Company"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "SurveyFormSourceBackfillReview_formId_companyId_fkey" FOREIGN KEY ("formId", "companyId") REFERENCES "SurveyForm"("id", "companyId") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "SurveyFormSourceBackfillReview_cycle_integration_company_survey_revision_fkey" FOREIGN KEY ("cycleId", "integrationId", "companyId", "surveyId", "revisionId") REFERENCES "SurveyCycleIntegration"("cycleId", "integrationId", "companyId", "surveyId", "revisionId") ON DELETE RESTRICT ON UPDATE CASCADE
);
CREATE UNIQUE INDEX "SurveyFormSourceBackfillReview_cycleId_integrationId_key" ON "SurveyFormSourceBackfillReview"("cycleId", "integrationId");
CREATE INDEX "SurveyFormSourceBackfillReview_companyId_status_createdAt_idx" ON "SurveyFormSourceBackfillReview"("companyId", "status", "createdAt");

INSERT INTO "SurveyFormSourceBackfillReview" (
  "id", "companyId", "formId", "cycleId", "surveyId", "revisionId", "integrationId", "reason", "updatedAt"
)
SELECT 'legacy-review-' || s."cycleId" || '-' || s."integrationId", s."companyId", f."id", s."cycleId", s."surveyId", s."revisionId", s."integrationId",
  CASE
    WHEN pc.source_count > 1 THEN 'MULTIPLE_LEGACY_SOURCES_CANNOT_BE_PAIRED_SAFELY'
    WHEN (SELECT count(*) FROM "SurveyCycleIntegration" reused WHERE reused."integrationId" = s."integrationId") > 1 THEN 'INTEGRATION_REUSED_ACROSS_CYCLES'
    WHEN i."archivedAt" IS NOT NULL THEN 'INTEGRATION_ARCHIVED_REQUIRES_REVIEW'
    WHEN i."provider" = 'GOOGLE_SHEETS' THEN 'SHEETS_LINKED_FORM_CANNOT_BE_VERIFIED_WITHOUT_FORMS_METADATA'
    ELSE 'LEGACY_PROVIDER_OR_ROLE_REQUIRES_REVIEW'
  END,
  CURRENT_TIMESTAMP
FROM "SurveyCycleIntegration" s
JOIN "Integration" i ON i."id" = s."integrationId" AND i."companyId" = s."companyId"
JOIN "SurveyForm" f ON f."cycleId" = s."cycleId" AND f."companyId" = s."companyId"
  AND f."surveyId" = s."surveyId" AND f."revisionId" = s."revisionId"
JOIN (SELECT "cycleId", count(*) AS source_count FROM "SurveyCycleIntegration" GROUP BY "cycleId") pc ON pc."cycleId" = s."cycleId"
LEFT JOIN "SurveyFormSource" fs ON fs."formId" = f."id" AND fs."integrationId" = s."integrationId"
WHERE fs."id" IS NULL;

-- Existing response scope is derivable from its FK-protected cycle. Preserve both source-specific
-- identifiers as-is; they are not assumed to be canonical Google Forms response IDs.
ALTER TABLE "Response"
  ADD COLUMN "formId" TEXT,
  ADD COLUMN "formSourceId" TEXT,
  ADD COLUMN "canonicalExternalResponseId" TEXT;
UPDATE "Response" r SET "formId" = f."id"
FROM "SurveyForm" f
WHERE f."cycleId" = r."cycleId" AND f."companyId" = r."companyId"
  AND f."surveyId" = r."surveyId" AND f."revisionId" = r."revisionId";
UPDATE "Response" r SET "formSourceId" = fs."id"
FROM "SurveyFormSource" fs
WHERE fs."formId" = r."formId" AND fs."companyId" = r."companyId" AND fs."integrationId" = r."integrationId";
ALTER TABLE "Response"
  ADD CONSTRAINT "Response_formId_companyId_surveyId_revisionId_cycleId_fkey"
    FOREIGN KEY ("formId", "companyId", "surveyId", "revisionId", "cycleId") REFERENCES "SurveyForm"("id", "companyId", "surveyId", "revisionId", "cycleId") ON DELETE RESTRICT ON UPDATE CASCADE,
  ADD CONSTRAINT "Response_formSourceId_companyId_formId_integrationId_fkey"
    FOREIGN KEY ("formSourceId", "companyId", "formId", "integrationId") REFERENCES "SurveyFormSource"("id", "companyId", "formId", "integrationId") ON DELETE RESTRICT ON UPDATE CASCADE;
CREATE UNIQUE INDEX "Response_id_companyId_formId_key" ON "Response"("id", "companyId", "formId");
CREATE UNIQUE INDEX "Response_formId_canonicalExternalResponseId_key" ON "Response"("formId", "canonicalExternalResponseId");

CREATE TABLE "ResponseSourceIdentity" (
  "id" TEXT NOT NULL,
  "companyId" TEXT NOT NULL,
  "formId" TEXT NOT NULL,
  "formSourceId" TEXT NOT NULL,
  "responseId" TEXT NOT NULL,
  "externalResponseId" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "ResponseSourceIdentity_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "ResponseSourceIdentity_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "Company"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "ResponseSourceIdentity_formId_companyId_fkey" FOREIGN KEY ("formId", "companyId") REFERENCES "SurveyForm"("id", "companyId") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "ResponseSourceIdentity_formSourceId_companyId_formId_fkey" FOREIGN KEY ("formSourceId", "companyId", "formId") REFERENCES "SurveyFormSource"("id", "companyId", "formId") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "ResponseSourceIdentity_responseId_companyId_formId_fkey" FOREIGN KEY ("responseId", "companyId", "formId") REFERENCES "Response"("id", "companyId", "formId") ON DELETE RESTRICT ON UPDATE CASCADE
);
CREATE UNIQUE INDEX "ResponseSourceIdentity_formSourceId_externalResponseId_key" ON "ResponseSourceIdentity"("formSourceId", "externalResponseId");
CREATE UNIQUE INDEX "ResponseSourceIdentity_id_companyId_formId_key" ON "ResponseSourceIdentity"("id", "companyId", "formId");
CREATE INDEX "ResponseSourceIdentity_companyId_formId_responseId_idx" ON "ResponseSourceIdentity"("companyId", "formId", "responseId");

CREATE TABLE "ResponseReconciliation" (
  "id" TEXT NOT NULL,
  "companyId" TEXT NOT NULL,
  "formId" TEXT NOT NULL,
  "formSourceId" TEXT NOT NULL,
  "externalResponseId" TEXT NOT NULL,
  "payload" JSONB NOT NULL,
  "status" "ResponseReconciliationStatus" NOT NULL DEFAULT 'PENDING',
  "responseId" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "ResponseReconciliation_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "ResponseReconciliation_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "Company"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "ResponseReconciliation_formId_companyId_fkey" FOREIGN KEY ("formId", "companyId") REFERENCES "SurveyForm"("id", "companyId") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "ResponseReconciliation_formSourceId_companyId_formId_fkey" FOREIGN KEY ("formSourceId", "companyId", "formId") REFERENCES "SurveyFormSource"("id", "companyId", "formId") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "ResponseReconciliation_responseId_companyId_formId_fkey" FOREIGN KEY ("responseId", "companyId", "formId") REFERENCES "Response"("id", "companyId", "formId") ON DELETE RESTRICT ON UPDATE CASCADE
);
CREATE UNIQUE INDEX "ResponseReconciliation_formSourceId_externalResponseId_key" ON "ResponseReconciliation"("formSourceId", "externalResponseId");
CREATE INDEX "ResponseReconciliation_companyId_formId_status_createdAt_idx" ON "ResponseReconciliation"("companyId", "formId", "status", "createdAt");

-- Enforce PRIMARY=Forms and COMPLEMENTARY=Sheets, with at most one of each role.
CREATE OR REPLACE FUNCTION "check_survey_form_complementary_source"() RETURNS trigger AS $$
DECLARE
  affected_form_ids TEXT[];
  affected_form_id TEXT;
BEGIN
  IF TG_OP = 'INSERT' THEN
    affected_form_ids := ARRAY[NEW."formId"];
  ELSIF TG_OP = 'DELETE' THEN
    affected_form_ids := ARRAY[OLD."formId"];
  ELSE
    -- Check both sides of a move. Sorting and deduplicating gives every transaction
    -- the same parent-lock order when a source moves between forms.
    SELECT array_agg(DISTINCT u.form_id ORDER BY u.form_id)
      INTO affected_form_ids
      FROM unnest(ARRAY[OLD."formId", NEW."formId"]) AS u(form_id)
      WHERE u.form_id IS NOT NULL;
  END IF;

  IF TG_OP <> 'DELETE' AND NOT (
    (NEW."sourceRole" = 'PRIMARY' AND NEW."sourceType" = 'GOOGLE_FORMS') OR
    (NEW."sourceRole" = 'COMPLEMENTARY' AND NEW."sourceType" = 'GOOGLE_SHEETS')
  ) THEN
    RAISE EXCEPTION 'Survey form source role is incompatible with its provider.'
      USING ERRCODE = '23514', CONSTRAINT = 'SurveyFormSource_role_provider_check';
  END IF;

  FOREACH affected_form_id IN ARRAY affected_form_ids LOOP
    -- Updating the parent version makes competing writers serialize (or receive
    -- 40001), including writers that bypass application transactions. Stable lock
    -- ordering prevents deadlocks when a source moves between two forms.
    UPDATE "SurveyForm"
      SET "updatedAt" = clock_timestamp()::timestamp(3)
      WHERE "id" = affected_form_id;

    IF EXISTS (
      SELECT 1 FROM "SurveyFormSource"
      WHERE "formId" = affected_form_id AND "sourceRole" = 'COMPLEMENTARY'
    ) AND NOT EXISTS (
      SELECT 1 FROM "SurveyFormSource"
      WHERE "formId" = affected_form_id AND "sourceRole" = 'PRIMARY'
    ) THEN
      RAISE EXCEPTION 'A complementary Google Sheets source requires a primary Google Forms source.'
        USING ERRCODE = '23514', CONSTRAINT = 'SurveyFormSource_complement_requires_primary';
    END IF;
  END LOOP;
  RETURN NULL;
END;
$$ LANGUAGE plpgsql;
CREATE CONSTRAINT TRIGGER "SurveyFormSource_complement_requires_primary"
AFTER INSERT OR UPDATE OR DELETE ON "SurveyFormSource"
DEFERRABLE INITIALLY DEFERRED
FOR EACH ROW EXECUTE FUNCTION "check_survey_form_complementary_source"();

-- Migration 003 imposed one integration row per cycle. The logical form now carries that rule,
-- while Forms and its linked Sheets must be allowed as two source rows.
DROP INDEX IF EXISTS "SurveyCycleIntegration_cycleId_key";

COMMIT;
