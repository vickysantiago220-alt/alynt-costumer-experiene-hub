BEGIN;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_type t
    JOIN pg_namespace n ON n.oid = t.typnamespace
    WHERE t.typname = 'SurveyAudience'
      AND n.nspname = current_schema()
  ) THEN
    EXECUTE 'CREATE TYPE "SurveyAudience" AS ENUM (''CONSULTORIA'', ''CLIENTE'', ''BOTH'')';
  ELSE
    EXECUTE 'ALTER TYPE "SurveyAudience" ADD VALUE IF NOT EXISTS ''CONSULTORIA''';
    EXECUTE 'ALTER TYPE "SurveyAudience" ADD VALUE IF NOT EXISTS ''CLIENTE''';
    EXECUTE 'ALTER TYPE "SurveyAudience" ADD VALUE IF NOT EXISTS ''BOTH''';
  END IF;
END;
$$;

COMMIT;
