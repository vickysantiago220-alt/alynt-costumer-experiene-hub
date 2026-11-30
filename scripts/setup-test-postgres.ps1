[CmdletBinding()]
param()

Set-StrictMode -Version Latest
$ErrorActionPreference = 'Stop'

# This helper is intentionally independent of .env and DATABASE_URL. All scenarios
# use the exact isolated target database; A, B, and D have isolated schemas, while C/tests
# use public. An existing target is reused only after identity and pristine-state checks;
# the script never deletes or cleans up a database.
$testDatabaseName = 'cxhub_test_survey_forms_retry2'
$scenarioSchemas = @('cxhub_scenario_a', 'cxhub_scenario_b', 'cxhub_scenario_d')
$projectRoot = Split-Path -Parent $PSScriptRoot
$migrationRoot = Join-Path $projectRoot 'prisma/migrations'
$migration001 = Join-Path $migrationRoot '202611260001_init_customer_experience_hub/migration.sql'
$migration002 = Join-Path $migrationRoot '202611260002_survey_management_phase1/migration.sql'
$migration003 = Join-Path $migrationRoot '202611260003_single_form_per_cycle/migration.sql'
$migration004 = Join-Path $migrationRoot '202611260004_logical_forms_and_response_identity/migration.sql'
$postgresSecret = $null
$postgresPlain = $null
$encodedPassword = $null
$testOutput = $null
$plainBstr = [IntPtr]::Zero
$tempFiles = [System.Collections.Generic.List[string]]::new()
$script:psqlExe = $null
$script:pgPassword = $null
$hadPreviousPgPassword = Test-Path Env:PGPASSWORD
$previousPgPassword = if ($hadPreviousPgPassword) { $env:PGPASSWORD } else { $null }
$hadPreviousTestUrl = Test-Path Env:CXHUB_TEST_DATABASE_URL
$previousTestUrl = if ($hadPreviousTestUrl) { $env:CXHUB_TEST_DATABASE_URL } else { $null }
$safeFailureToReport = $null

function Assert-TestDatabaseName([string]$databaseName) {
    if ($databaseName -notmatch '^cxhub_test_[a-z0-9_]+$' -or $databaseName -eq 'customer_experience_hub') {
        throw 'SAFE_TARGET_REJECTED'
    }
    if ($databaseName -eq 'customer_experience_hub') {
        throw 'SAFE_TARGET_REJECTED'
    }
}

function Assert-TestSchemaName([string]$schemaName) {
    if ($schemaName -cnotin @('cxhub_scenario_a', 'cxhub_scenario_b', 'cxhub_scenario_d', 'public')) { throw 'SAFE_SCHEMA_REJECTED' }
}

function Invoke-Psql([string]$schemaName, [string[]]$arguments, [switch]$AllowFailure) {
    Assert-TestDatabaseName $testDatabaseName
    Assert-TestSchemaName $schemaName
    $allArgs = @('--no-psqlrc', '--quiet', '--host=localhost', '--port=5432', '--username=postgres', "--dbname=$testDatabaseName", '--no-password', '--set=ON_ERROR_STOP=1', '--command', "SET search_path TO `"$schemaName`", public;") + $arguments
    $output = & $script:psqlExe @allArgs 2>&1
    $exitCode = $LASTEXITCODE
    if ($exitCode -ne 0 -and -not $AllowFailure) {
        Write-Host "DIAGNOSTICO PSQL - banco: $testDatabaseName; schema: $schemaName; exit: $exitCode"
        Write-Host ($output -join [Environment]::NewLine)
        throw "PSQL_FAILED:$testDatabaseName/$schemaName (exit $exitCode)"
    }
    return [pscustomobject]@{ ExitCode = $exitCode; Output = ($output -join [Environment]::NewLine) }
}

function Invoke-MaintenancePsql([string[]]$arguments) {
    # Fixed maintenance database; this function accepts no database argument.
    $allArgs = @('--no-psqlrc', '--host=localhost', '--port=5432', '--username=postgres', '--dbname=postgres', '--no-password', '--set=ON_ERROR_STOP=1') + $arguments
    $output = & $script:psqlExe @allArgs 2>&1
    if ($LASTEXITCODE -ne 0) { throw 'MAINTENANCE_QUERY_FAILED' }
    return [pscustomobject]@{ ExitCode = 0; Output = ($output -join [Environment]::NewLine) }
}

function Invoke-SqlFile([string]$schemaName, [string]$filePath, [switch]$AllowFailure) {
    if (-not (Test-Path -LiteralPath $filePath -PathType Leaf)) { throw 'MIGRATION_FILE_MISSING' }
    Invoke-Psql $schemaName @('--file', $filePath) -AllowFailure:$AllowFailure
}

function Invoke-SqlText([string]$schemaName, [string]$sql, [switch]$AllowFailure) {
    $filePath = Join-Path ([IO.Path]::GetTempPath()) ("cxhub-test-" + [guid]::NewGuid().ToString('N') + '.sql')
    [IO.File]::WriteAllText($filePath, $sql, [Text.UTF8Encoding]::new($false))
    $tempFiles.Add($filePath)
    Invoke-SqlFile $schemaName $filePath -AllowFailure:$AllowFailure
}

function Assert-Scalar([string]$schemaName, [string]$sql, [string]$expected, [string]$label) {
    $result = Invoke-Psql $schemaName @('--tuples-only', '--no-align', '--command', $sql)
    if ($result.Output.Trim() -ne $expected) { throw "ASSERTION_FAILED:$label" }
    Write-Host "OK: $label"
}

function Get-ScenarioStructureFingerprint([string]$schemaName) {
    $sql = @'
SELECT md5(
  COALESCE((SELECT string_agg(c.relname || ':' || c.relkind::text || ':' || c.relpersistence::text, E'\n' ORDER BY c.relname)
    FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname=current_schema()), '') || E'\n#REL#\n' ||
  COALESCE((SELECT string_agg(c.relname || ':' || a.attnum || ':' || a.attname || ':' || format_type(a.atttypid,a.atttypmod) || ':' || a.attnotnull::text || ':' || a.attidentity::text || ':' || a.attgenerated::text || ':' || COALESCE(pg_get_expr(d.adbin,d.adrelid),''), E'\n' ORDER BY c.relname,a.attnum)
    FROM pg_attribute a JOIN pg_class c ON c.oid=a.attrelid JOIN pg_namespace n ON n.oid=c.relnamespace LEFT JOIN pg_attrdef d ON d.adrelid=a.attrelid AND d.adnum=a.attnum WHERE n.nspname=current_schema() AND a.attnum>0 AND NOT a.attisdropped), '') || E'\n#CON#\n' ||
  COALESCE((SELECT string_agg(c.relname || ':' || k.conname || ':' || k.contype::text || ':' || pg_get_constraintdef(k.oid,true) || ':' || k.condeferrable::text || ':' || k.condeferred::text, E'\n' ORDER BY c.relname,k.conname)
    FROM pg_constraint k JOIN pg_class c ON c.oid=k.conrelid WHERE k.connamespace=current_schema()::regnamespace), '') || E'\n#IDX#\n' ||
  COALESCE((SELECT string_agg(indexname || ':' || indexdef, E'\n' ORDER BY indexname) FROM pg_indexes WHERE schemaname=current_schema()), '') || E'\n#TYPE#\n' ||
  COALESCE((SELECT string_agg(t.typname || ':' || t.typtype || ':' || COALESCE((SELECT string_agg(e.enumlabel, ',' ORDER BY e.enumsortorder) FROM pg_enum e WHERE e.enumtypid=t.oid),''), E'\n' ORDER BY t.typname)
    FROM pg_type t JOIN pg_namespace n ON n.oid=t.typnamespace WHERE n.nspname=current_schema()), '') || E'\n#FUNC#\n' ||
  COALESCE((SELECT string_agg(p.proname || ':' || pg_get_functiondef(p.oid), E'\n' ORDER BY p.proname,pg_get_function_identity_arguments(p.oid))
    FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace WHERE n.nspname=current_schema()), '') || E'\n#TRG#\n' ||
  COALESCE((SELECT string_agg(t.tgname || ':' || pg_get_triggerdef(t.oid,true), E'\n' ORDER BY t.tgname)
    FROM pg_trigger t JOIN pg_class c ON c.oid=t.tgrelid JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname=current_schema() AND NOT t.tgisinternal), '')
);
'@
    $result = Invoke-Psql $schemaName @('--tuples-only', '--no-align', '--command', $sql)
    return $result.Output.Trim()
}

function Get-ScenarioDataFingerprint([string]$schemaName) {
    $sql = @'
SELECT md5(
  COALESCE((SELECT string_agg(to_jsonb(x)::text,E'\n' ORDER BY x."id") FROM "Company" x),'') || E'\n#SURVEY#\n' ||
  COALESCE((SELECT string_agg(to_jsonb(x)::text,E'\n' ORDER BY x."id") FROM "Survey" x),'') || E'\n#REVISION#\n' ||
  COALESCE((SELECT string_agg(to_jsonb(x)::text,E'\n' ORDER BY x."id") FROM "SurveyRevision" x),'') || E'\n#CYCLE#\n' ||
  COALESCE((SELECT string_agg(to_jsonb(x)::text,E'\n' ORDER BY x."id") FROM "SurveyCycle" x),'') || E'\n#INTEGRATION#\n' ||
  COALESCE((SELECT string_agg(to_jsonb(x)::text,E'\n' ORDER BY x."id") FROM "Integration" x),'') || E'\n#CYCLEINTEGRATION#\n' ||
  COALESCE((SELECT string_agg(to_jsonb(x)::text,E'\n' ORDER BY x."cycleId",x."integrationId") FROM "SurveyCycleIntegration" x),'') || E'\n#QUESTION#\n' ||
  COALESCE((SELECT string_agg(to_jsonb(x)::text,E'\n' ORDER BY x."id") FROM "Question" x),'') || E'\n#RESPONSE#\n' ||
  COALESCE((SELECT string_agg(to_jsonb(x)::text,E'\n' ORDER BY x."id") FROM "Response" x),'') || E'\n#ANSWER#\n' ||
  COALESCE((SELECT string_agg(to_jsonb(x)::text,E'\n' ORDER BY x."id") FROM "ResponseAnswer" x),'')
);
'@
    $result = Invoke-Psql $schemaName @('--tuples-only', '--no-align', '--command', $sql)
    return $result.Output.Trim()
}

function Assert-NoMigration004Objects([string]$schemaName) {
    # Expected inventory: 5 tables; 18 pg_type rows (4 enums, their arrays,
    # 5 composite row types and their arrays); 25 indexes (including PK indexes);
    # 26 named constraints; 3 Response columns; one function and one trigger.
    $sql = @'
WITH expected(kind,name) AS (
  VALUES
  ('TABLE','SurveyForm'),('TABLE','SurveyFormSource'),('TABLE','SurveyFormSourceBackfillReview'),('TABLE','ResponseSourceIdentity'),('TABLE','ResponseReconciliation'),
  ('TYPE','SurveyFormStatus'),('TYPE','SurveyFormSourceRole'),('TYPE','ResponseReconciliationStatus'),('TYPE','FormSourceReviewStatus'),
  ('TYPE','_SurveyFormStatus'),('TYPE','_SurveyFormSourceRole'),('TYPE','_ResponseReconciliationStatus'),('TYPE','_FormSourceReviewStatus'),
  ('TYPE','SurveyForm'),('TYPE','SurveyFormSource'),('TYPE','SurveyFormSourceBackfillReview'),('TYPE','ResponseSourceIdentity'),('TYPE','ResponseReconciliation'),
  ('TYPE','_SurveyForm'),('TYPE','_SurveyFormSource'),('TYPE','_SurveyFormSourceBackfillReview'),('TYPE','_ResponseSourceIdentity'),('TYPE','_ResponseReconciliation'),
  ('INDEX','SurveyForm_pkey'),('INDEX','SurveyForm_cycleId_key'),('INDEX','SurveyForm_id_companyId_key'),('INDEX','SurveyForm_id_companyId_surveyId_revisionId_cycleId_key'),('INDEX','SurveyForm_cycleId_companyId_surveyId_revisionId_key'),('INDEX','SurveyForm_companyId_surveyId_status_idx'),
  ('INDEX','Integration_id_companyId_provider_key'),
  ('INDEX','SurveyFormSource_pkey'),('INDEX','SurveyFormSource_id_companyId_formId_integrationId_key'),('INDEX','SurveyFormSource_id_companyId_formId_key'),('INDEX','SurveyFormSource_formId_sourceRole_key'),('INDEX','SurveyFormSource_companyId_sourceType_externalResourceId_key'),('INDEX','SurveyFormSource_companyId_formId_status_idx'),
  ('INDEX','SurveyFormSourceBackfillReview_pkey'),('INDEX','SurveyFormSourceBackfillReview_cycleId_integrationId_key'),('INDEX','SurveyFormSourceBackfillReview_companyId_status_createdAt_idx'),
  ('INDEX','Response_id_companyId_formId_key'),('INDEX','Response_formId_canonicalExternalResponseId_key'),
  ('INDEX','ResponseSourceIdentity_pkey'),('INDEX','ResponseSourceIdentity_formSourceId_externalResponseId_key'),('INDEX','ResponseSourceIdentity_id_companyId_formId_key'),('INDEX','ResponseSourceIdentity_companyId_formId_responseId_idx'),
  ('INDEX','ResponseReconciliation_pkey'),('INDEX','ResponseReconciliation_formSourceId_externalResponseId_key'),('INDEX','ResponseReconciliation_companyId_formId_status_createdAt_idx'),
  ('CONSTRAINT','SurveyForm_pkey'),('CONSTRAINT','SurveyForm_companyId_fkey'),('CONSTRAINT','SurveyForm_surveyId_companyId_fkey'),('CONSTRAINT','SurveyForm_revisionId_companyId_surveyId_fkey'),('CONSTRAINT','SurveyForm_cycleId_companyId_surveyId_revisionId_fkey'),
  ('CONSTRAINT','SurveyFormSource_pkey'),('CONSTRAINT','SurveyFormSource_companyId_fkey'),('CONSTRAINT','SurveyFormSource_formId_companyId_fkey'),('CONSTRAINT','SurveyFormSource_integrationId_companyId_sourceType_fkey'),('CONSTRAINT','SurveyFormSource_role_provider_check'),
  ('CONSTRAINT','SurveyFormSourceBackfillReview_pkey'),('CONSTRAINT','SurveyFormSourceBackfillReview_companyId_fkey'),('CONSTRAINT','SurveyFormSourceBackfillReview_formId_companyId_fkey'),('CONSTRAINT','SurveyFormSourceBackfillReview_cycle_integration_company_survey_revision_fkey'),
  ('CONSTRAINT','Response_formId_companyId_surveyId_revisionId_cycleId_fkey'),('CONSTRAINT','Response_formSourceId_companyId_formId_integrationId_fkey'),
  ('CONSTRAINT','ResponseSourceIdentity_pkey'),('CONSTRAINT','ResponseSourceIdentity_companyId_fkey'),('CONSTRAINT','ResponseSourceIdentity_formId_companyId_fkey'),('CONSTRAINT','ResponseSourceIdentity_formSourceId_companyId_formId_fkey'),('CONSTRAINT','ResponseSourceIdentity_responseId_companyId_formId_fkey'),
  ('CONSTRAINT','ResponseReconciliation_pkey'),('CONSTRAINT','ResponseReconciliation_companyId_fkey'),('CONSTRAINT','ResponseReconciliation_formId_companyId_fkey'),('CONSTRAINT','ResponseReconciliation_formSourceId_companyId_formId_fkey'),('CONSTRAINT','ResponseReconciliation_responseId_companyId_formId_fkey'),
  ('COLUMN','Response.formId'),('COLUMN','Response.formSourceId'),('COLUMN','Response.canonicalExternalResponseId'),
  ('FUNCTION','check_survey_form_complementary_source'),
  ('TRIGGER','SurveyFormSource_complement_requires_primary')
), actual(kind,name) AS (
  SELECT 'TABLE',c.relname FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname=current_schema() AND c.relkind IN ('r','p')
  UNION ALL SELECT 'TYPE',t.typname FROM pg_type t JOIN pg_namespace n ON n.oid=t.typnamespace WHERE n.nspname=current_schema()
  UNION ALL SELECT 'INDEX',c.relname FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname=current_schema() AND c.relkind IN ('i','I')
  UNION ALL SELECT 'CONSTRAINT',k.conname FROM pg_constraint k WHERE k.connamespace=current_schema()::regnamespace
  UNION ALL SELECT 'COLUMN',c.relname || '.' || a.attname FROM pg_attribute a JOIN pg_class c ON c.oid=a.attrelid JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname=current_schema() AND a.attnum>0 AND NOT a.attisdropped
  UNION ALL SELECT 'FUNCTION',p.proname FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace WHERE n.nspname=current_schema()
  UNION ALL SELECT 'TRIGGER',t.tgname FROM pg_trigger t JOIN pg_class c ON c.oid=t.tgrelid JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname=current_schema() AND NOT t.tgisinternal
)
SELECT (SELECT count(*) FROM expected) || '|' || (SELECT count(*) FROM expected e JOIN actual a USING(kind,name));
'@
    Assert-Scalar $schemaName $sql '79|0' 'catálogo compara os 79 objetos nomeados de 004 e não encontra nenhum'
}

function New-TestDatabase {
    Assert-TestDatabaseName $testDatabaseName
    $presentSql = "SELECT count(*) FROM pg_database WHERE datname = '$testDatabaseName';"
    $present = Invoke-MaintenancePsql @('--tuples-only', '--no-align', '--command', $presentSql)
    if ($present.Output.Trim() -eq '1') {
        # Reuse is allowed only for the exact target after strict connection
        # identity validation; the clean-state check below rejects partial work.
        Assert-TargetIdentity 'public'
        Assert-CleanNewDatabase -ForResume
        Write-Host "Retomada segura: banco vazio validado: $testDatabaseName"
        return
    }
    if ($present.Output.Trim() -ne '0') { throw 'TARGET_DATABASE_RESUME_UNSAFE' }
    $confirmation = Read-Host "Para criar somente $testDatabaseName a partir do template vazio, digite exatamente CREATE $testDatabaseName"
    if ($confirmation -cne "CREATE $testDatabaseName") { throw 'OPERATOR_CANCELLED' }
    Invoke-MaintenancePsql @('--command', "CREATE DATABASE `"$testDatabaseName`" TEMPLATE template0;") | Out-Null
    Write-Host "Banco de teste criado em template vazio: $testDatabaseName"
}

function Assert-CleanNewDatabase([switch]$ForResume) {
    Assert-TargetIdentity 'public'
    $publicObjects = Invoke-Psql 'public' @('--tuples-only', '--no-align', '--command', "SELECT (SELECT count(*) FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname NOT IN ('pg_catalog','information_schema') AND c.relkind IN ('r','p','v','m','S','f')) + (SELECT count(*) FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace WHERE n.nspname NOT IN ('pg_catalog','information_schema')) + (SELECT count(*) FROM pg_type t JOIN pg_namespace n ON n.oid=t.typnamespace WHERE n.nspname NOT IN ('pg_catalog','information_schema')) + (SELECT count(*) FROM pg_extension WHERE extname <> 'plpgsql');")
    $unexpectedSchemas = Invoke-Psql 'public' @('--tuples-only', '--no-align', '--command', "SELECT count(*) FROM pg_namespace WHERE nspname NOT IN ('pg_catalog','information_schema','public') AND nspname NOT LIKE 'pg_toast%';")
    if ($publicObjects.Output.Trim() -ne '0' -or $unexpectedSchemas.Output.Trim() -ne '0') {
        if ($ForResume) { throw 'TARGET_DATABASE_RESUME_UNSAFE' }
        throw 'TARGET_DATABASE_INITIAL_STATE_UNEXPECTED'
    }
}

function Assert-TargetIdentity([string]$schemaName) {
    Assert-TestDatabaseName $testDatabaseName
    Assert-TestSchemaName $schemaName
    $identitySql = "SELECT current_database() || '|' || current_user || '|' || coalesce(inet_server_addr()::text,'') || '|' || inet_server_port()::text;"
    $identity = Invoke-Psql $schemaName @('--tuples-only', '--no-align', '--command', $identitySql)
    if ($identity.Output.Trim() -notmatch "^$([regex]::Escape($testDatabaseName))\|postgres\|(127\.0\.0\.1|::1(?:/128)?)\|5432$") {
        throw 'CONNECTION_IDENTITY_REJECTED'
    }
}

function New-FixtureSql([ValidateSet('A','B','C','D')][string]$scenario) {
    $company = "test-company-$scenario"
    $survey = "test-survey-$scenario"
    $revision = "test-revision-$scenario"
    $base = @"
INSERT INTO "Company" ("id","name","slug","updatedAt") VALUES ('$company','Synthetic test fixture','$company',CURRENT_TIMESTAMP);
INSERT INTO "Survey" ("id","companyId","name","updatedAt") VALUES ('$survey','$company','Synthetic survey',CURRENT_TIMESTAMP);
INSERT INTO "SurveyRevision" ("id","companyId","surveyId","version","title","snapshot","type","status") VALUES ('$revision','$company','$survey',1,'Synthetic revision','{"questions":[]}'::jsonb,'NPS','PUBLISHED');
"@
    if ($scenario -eq 'A') {
        return $base + @"
INSERT INTO "SurveyCycle" ("id","companyId","surveyId","revisionId","year","name","status","updatedAt") VALUES
 ('a-safe','$company','$survey','$revision',2026,'safe','OPEN',CURRENT_TIMESTAMP),
 ('a-archived','$company','$survey','$revision',2026,'archived','OPEN',CURRENT_TIMESTAMP),
 ('a-sheets','$company','$survey','$revision',2026,'sheets only','OPEN',CURRENT_TIMESTAMP),
 ('a-webhook','$company','$survey','$revision',2026,'webhook','OPEN',CURRENT_TIMESTAMP),
 ('a-multiple','$company','$survey','$revision',2026,'multiple','OPEN',CURRENT_TIMESTAMP),
 ('a-reused','$company','$survey','$revision',2026,'reused','OPEN',CURRENT_TIMESTAMP),
 ('a-reused-2','$company','$survey','$revision',2026,'reused second','OPEN',CURRENT_TIMESTAMP);
INSERT INTO "Integration" ("id","companyId","provider","name","externalFormId","status","updatedAt","archivedAt") VALUES
 ('a-i-safe','$company','GOOGLE_FORMS','safe','a-safe-ext','ACTIVE',CURRENT_TIMESTAMP,NULL),
 ('a-i-archived','$company','GOOGLE_FORMS','archived','a-arch-ext','ACTIVE',CURRENT_TIMESTAMP,CURRENT_TIMESTAMP),
 ('a-i-sheets','$company','GOOGLE_SHEETS','sheets','a-sheets-ext','ACTIVE',CURRENT_TIMESTAMP,NULL),
 ('a-i-hook','$company','WEBHOOK','hook','a-hook-ext','ACTIVE',CURRENT_TIMESTAMP,NULL),
 ('a-i-multi-1','$company','GOOGLE_FORMS','multi forms','a-multi-ext','ACTIVE',CURRENT_TIMESTAMP,NULL),
 ('a-i-multi-2','$company','GOOGLE_SHEETS','multi sheets','a-multi-sheet-ext','ACTIVE',CURRENT_TIMESTAMP,NULL),
 ('a-i-reused','$company','GOOGLE_FORMS','reused','a-reused-ext','ACTIVE',CURRENT_TIMESTAMP,NULL);
INSERT INTO "SurveyCycleIntegration" ("companyId","cycleId","surveyId","revisionId","integrationId") VALUES
 ('$company','a-safe','$survey','$revision','a-i-safe'),
 ('$company','a-archived','$survey','$revision','a-i-archived'),
 ('$company','a-sheets','$survey','$revision','a-i-sheets'),
 ('$company','a-webhook','$survey','$revision','a-i-hook'),
 ('$company','a-multiple','$survey','$revision','a-i-multi-1'),
 ('$company','a-multiple','$survey','$revision','a-i-multi-2'),
 ('$company','a-reused','$survey','$revision','a-i-reused'),
 ('$company','a-reused-2','$survey','$revision','a-i-reused');
INSERT INTO "Question" ("id","companyId","surveyId","revisionId","text","type","position") VALUES ('a-question','$company','$survey','$revision','Synthetic question','NPS',1);
INSERT INTO "Response" ("id","companyId","surveyId","revisionId","cycleId","integrationId","externalResponseId","ingestionKey") VALUES ('a-response','$company','$survey','$revision','a-safe','a-i-safe','legacy-external-response','legacy-ingestion-key');
INSERT INTO "ResponseAnswer" ("id","companyId","surveyId","revisionId","cycleId","responseId","questionId","value") VALUES ('a-answer','$company','$survey','$revision','a-safe','a-response','a-question','10'::jsonb);
"@
    }
    $cycle = "test-cycle-$scenario"
    $formsIntegration = "test-forms-$scenario"
    $sheetsIntegration = "test-sheets-$scenario"
    $links = if ($scenario -eq 'B') { "('$company','$cycle','$survey','$revision','$formsIntegration'),('$company','$cycle','$survey','$revision','$sheetsIntegration')" } else { "('$company','$cycle','$survey','$revision','$formsIntegration')" }
    if ($scenario -eq 'D') {
        return $base + @"
INSERT INTO "SurveyCycle" ("id","companyId","surveyId","revisionId","year","name","status","updatedAt") VALUES
 ('d-valid-cycle','$company','$survey','$revision',2026,'preflight valid','OPEN',CURRENT_TIMESTAMP),
 ('d-invalid-cycle','$company','$survey','missing-revision-D',2026,'preflight invalid','OPEN',CURRENT_TIMESTAMP);
INSERT INTO "Integration" ("id","companyId","provider","name","externalFormId","status","updatedAt") VALUES ('d-forms','$company','GOOGLE_FORMS','Synthetic Forms D','d-forms-ext','ACTIVE',CURRENT_TIMESTAMP);
INSERT INTO "SurveyCycleIntegration" ("companyId","cycleId","surveyId","revisionId","integrationId") VALUES ('$company','d-valid-cycle','$survey','$revision','d-forms');
INSERT INTO "Question" ("id","companyId","surveyId","revisionId","text","type","position") VALUES ('d-question','$company','$survey','$revision','Synthetic question D','NPS',1);
INSERT INTO "Response" ("id","companyId","surveyId","revisionId","cycleId","integrationId","externalResponseId","ingestionKey") VALUES ('d-response','$company','$survey','$revision','d-valid-cycle','d-forms','d-external-response','d-ingestion-key');
INSERT INTO "ResponseAnswer" ("id","companyId","surveyId","revisionId","cycleId","responseId","questionId","value") VALUES ('d-answer','$company','$survey','$revision','d-valid-cycle','d-response','d-question','9'::jsonb);
"@
    }
    return $base + @"
INSERT INTO "SurveyCycle" ("id","companyId","surveyId","revisionId","year","name","status","updatedAt") VALUES ('$cycle','$company','$survey','$revision',2026,'scenario $scenario','OPEN',CURRENT_TIMESTAMP);
INSERT INTO "Integration" ("id","companyId","provider","name","externalFormId","status","updatedAt") VALUES
 ('$formsIntegration','$company','GOOGLE_FORMS','Synthetic Forms','$scenario-forms-ext','ACTIVE',CURRENT_TIMESTAMP),
 ('$sheetsIntegration','$company','GOOGLE_SHEETS','Synthetic Sheets','$scenario-sheets-ext','ACTIVE',CURRENT_TIMESTAMP);
INSERT INTO "SurveyCycleIntegration" ("companyId","cycleId","surveyId","revisionId","integrationId") VALUES $links;
"@
}

try {
    if (-not (Test-Path -LiteralPath $projectRoot -PathType Container) -or -not (Test-Path -LiteralPath $migration004 -PathType Leaf)) {
        throw 'PROJECT_ROOT_OR_MIGRATION_MISSING'
    }
    Assert-TestDatabaseName $testDatabaseName
    foreach ($schemaName in $scenarioSchemas) { Assert-TestSchemaName $schemaName }

    $service = Get-Service -Name 'postgresql-x64-18' -ErrorAction SilentlyContinue
    if (-not $service) { throw 'LOCAL_POSTGRES_SERVICE_NOT_FOUND' }
    if ($service.Status -ne 'Running') { throw 'LOCAL_POSTGRES_SERVICE_NOT_RUNNING' }
    $command = Get-Command psql.exe -ErrorAction SilentlyContinue
    if ($command) { $script:psqlExe = $command.Source }
    else {
        $standardPsql = 'C:\Program Files\PostgreSQL\18\bin\psql.exe'
        if (Test-Path -LiteralPath $standardPsql -PathType Leaf) { $script:psqlExe = $standardPsql }
        else { throw 'PSQL_EXECUTABLE_NOT_FOUND' }
    }

    $postgresSecret = Read-Host 'Senha PostgreSQL do usuário postgres (entrada oculta)' -AsSecureString
    $plainBstr = [Runtime.InteropServices.Marshal]::SecureStringToBSTR($postgresSecret)
    $postgresPlain = [Runtime.InteropServices.Marshal]::PtrToStringBSTR($plainBstr)
    $script:pgPassword = $postgresPlain
    $env:PGPASSWORD = $script:pgPassword

    # Only this maintenance connection is used for identity verification and CREATE DATABASE.
    # No schema/data commands run against it, and customer_experience_hub is never contacted.
    $maintenanceIdentity = & $script:psqlExe --no-psqlrc --host=localhost --port=5432 --username=postgres --dbname=postgres --no-password --set=ON_ERROR_STOP=1 --tuples-only --no-align --command "SELECT current_database() || '|' || current_user || '|' || coalesce(inet_server_addr()::text,'') || '|' || inet_server_port()::text;" 2>&1
    if ($LASTEXITCODE -ne 0 -or (($maintenanceIdentity -join '').Trim() -notmatch '^postgres\|postgres\|(127\.0\.0\.1|::1(?:/128)?)\|5432$')) {
        throw 'LOCAL_POSTGRES_AUTH_OR_IDENTITY_FAILED'
    }
    Write-Host 'Conexão local validada: localhost:5432, usuário postgres.'
    Write-Host 'A conexão administrativa ao banco postgres será usada somente para conferir o destino e criar cxhub_test_survey_forms.'

    $firstConfirmation = Read-Host 'Para continuar, digite exatamente PREPARAR CXHUB TESTES LOCAIS'
    if ($firstConfirmation -cne 'PREPARAR CXHUB TESTES LOCAIS') { throw 'OPERATOR_CANCELLED' }
    $secondConfirmation = Read-Host 'Confirme a execução dos cenários A, B, C e D digitando exatamente EXECUTAR CENÁRIOS A B C D'
    if ($secondConfirmation -cne 'EXECUTAR CENÁRIOS A B C D') { throw 'OPERATOR_CANCELLED' }

    # An existing target is reused only after identity and pristine-state checks.
    # Any partial schemas/objects require manual inspection; no cleanup is done.
    New-TestDatabase
    Assert-CleanNewDatabase
    $existingScenarioSchemas = Invoke-Psql 'public' @('--tuples-only', '--no-align', '--command', "SELECT count(*) FROM pg_namespace WHERE nspname IN ('cxhub_scenario_a','cxhub_scenario_b','cxhub_scenario_d');")
    if ($existingScenarioSchemas.Output.Trim() -ne '0') { throw 'SCENARIO_SCHEMA_ALREADY_EXISTS' }
    foreach ($schemaName in $scenarioSchemas) {
        Invoke-Psql 'public' @('--command', "CREATE SCHEMA `"$schemaName`";") | Out-Null
    }

    Write-Host 'Cenário A: migrations 001/002, fixtures sintéticas e migration 004 direta.'
    Assert-TargetIdentity $scenarioSchemas[0]
    Invoke-SqlFile $scenarioSchemas[0] $migration001 | Out-Null
    Invoke-SqlFile $scenarioSchemas[0] $migration002 | Out-Null
    Invoke-SqlText $scenarioSchemas[0] (New-FixtureSql 'A') | Out-Null
    $before = Invoke-Psql $scenarioSchemas[0] @('--tuples-only', '--no-align', '--command', 'SELECT (SELECT count(*) FROM "Response") || ''|'' || (SELECT count(*) FROM "ResponseAnswer") || ''|'' || (SELECT "externalResponseId" FROM "Response" WHERE "id"=''a-response'') || ''|'' || (SELECT "ingestionKey" FROM "Response" WHERE "id"=''a-response'');')
    Invoke-SqlFile $scenarioSchemas[0] $migration004 | Out-Null
    Assert-Scalar $scenarioSchemas[0] 'SELECT count(*) FROM "SurveyForm";' '7' 'backfill cria formulário para cada ciclo inequívoco'
    Assert-Scalar $scenarioSchemas[0] 'SELECT count(*) FROM "SurveyFormSource";' '1' 'backfill associa somente Forms seguro e não reutilizado'
    Assert-Scalar $scenarioSchemas[0] 'SELECT count(*) FROM "SurveyFormSourceBackfillReview";' '7' 'vínculos ambíguos permanecem em revisão'
    Write-Host "Contagens antes do backfill (Response|ResponseAnswer|externalResponseId|ingestionKey): $($before.Output.Trim())"
    Assert-Scalar $scenarioSchemas[0] 'SELECT (SELECT count(*) FROM "Response") || ''|'' || (SELECT count(*) FROM "ResponseAnswer") || ''|'' || (SELECT "externalResponseId" FROM "Response" WHERE "id"=''a-response'') || ''|'' || (SELECT "ingestionKey" FROM "Response" WHERE "id"=''a-response'') || ''|'' || (SELECT count(*) FROM "Response" WHERE "canonicalExternalResponseId" IS NULL);' ($before.Output.Trim() + '|1') 'respostas, answers e identificadores históricos preservados'
    Assert-Scalar $scenarioSchemas[0] 'SELECT count(*) FROM "Response" WHERE "formId" IS NOT NULL AND "formSourceId" IS NULL;' '0' 'resposta histórica vinculada à fonte segura'

    Write-Host 'Cenário B: migration 003 deve falhar por dois vínculos legados; o schema é isolado.'
    Assert-TargetIdentity $scenarioSchemas[1]
    Invoke-SqlFile $scenarioSchemas[1] $migration001 | Out-Null
    Invoke-SqlFile $scenarioSchemas[1] $migration002 | Out-Null
    Invoke-SqlText $scenarioSchemas[1] (New-FixtureSql 'B') | Out-Null
    $expectedFailure = Invoke-SqlFile $scenarioSchemas[1] $migration003 -AllowFailure
    if ($expectedFailure.ExitCode -eq 0) { throw 'SCENARIO_B_EXPECTED_MIGRATION_FAILURE_DID_NOT_OCCUR' }
    if ($expectedFailure.Output -notmatch '(?i)duplicate key|could not create unique index|duplicad|chave.*já existe') {
        throw 'SCENARIO_B_FAILED_FOR_UNEXPECTED_REASON'
    }
    Assert-Scalar $scenarioSchemas[1] 'SELECT count(*) FROM "SurveyCycleIntegration" WHERE "cycleId"=''test-cycle-B'';' '2' 'cenário B conserva os dois vínculos legados após falha esperada'
    Assert-Scalar $scenarioSchemas[1] "SELECT count(*) FROM pg_indexes WHERE schemaname=current_schema() AND indexname='SurveyCycleIntegration_cycleId_key';" '0' 'cenário B não deixou índice parcial da migration 003'
    Write-Host 'OK: cenário B falhou como esperado; detalhe técnico: índice único não pode ser criado por causa de duplicidade.'

    Write-Host 'Cenário D: falha controlada do preflight de 004 e verificação de rollback.'
    Assert-TargetIdentity $scenarioSchemas[2]
    Invoke-SqlFile $scenarioSchemas[2] $migration001 | Out-Null
    Invoke-SqlFile $scenarioSchemas[2] $migration002 | Out-Null
    # Drop this FK only in the disposable D schema to create the deliberately
    # inconsistent synthetic cycle required by migration 004 preflight.
    Invoke-Psql $scenarioSchemas[2] @('--command', 'ALTER TABLE "SurveyCycle" DROP CONSTRAINT IF EXISTS "SurveyCycle_revisionId_companyId_surveyId_fkey";') | Out-Null
    Invoke-SqlText $scenarioSchemas[2] (New-FixtureSql 'D') | Out-Null
    $beforeD = Invoke-Psql $scenarioSchemas[2] @('--tuples-only', '--no-align', '--command', 'SELECT (SELECT count(*) FROM "Company") || ''|'' || (SELECT count(*) FROM "Survey") || ''|'' || (SELECT count(*) FROM "SurveyRevision") || ''|'' || (SELECT count(*) FROM "SurveyCycle") || ''|'' || (SELECT count(*) FROM "SurveyCycleIntegration") || ''|'' || (SELECT count(*) FROM "Question") || ''|'' || (SELECT count(*) FROM "Response") || ''|'' || (SELECT count(*) FROM "ResponseAnswer") || ''|'' || (SELECT "externalResponseId" FROM "Response" WHERE "id"=''d-response'') || ''|'' || (SELECT "ingestionKey" FROM "Response" WHERE "id"=''d-response'');')
    $structureBeforeD = Get-ScenarioStructureFingerprint $scenarioSchemas[2]
    $dataBeforeD = Get-ScenarioDataFingerprint $scenarioSchemas[2]
    $preflightFailure = Invoke-SqlFile $scenarioSchemas[2] $migration004 -AllowFailure
    if ($preflightFailure.ExitCode -eq 0 -or $preflightFailure.Output -notmatch 'SurveyForm backfill blocked: a cycle has no matching survey revision') {
        throw 'SCENARIO_D_EXPECTED_PREFLIGHT_FAILURE_NOT_CONFIRMED'
    }
    Assert-Scalar $scenarioSchemas[2] 'SELECT (SELECT count(*) FROM "Company") || ''|'' || (SELECT count(*) FROM "Survey") || ''|'' || (SELECT count(*) FROM "SurveyRevision") || ''|'' || (SELECT count(*) FROM "SurveyCycle") || ''|'' || (SELECT count(*) FROM "SurveyCycleIntegration") || ''|'' || (SELECT count(*) FROM "Question") || ''|'' || (SELECT count(*) FROM "Response") || ''|'' || (SELECT count(*) FROM "ResponseAnswer") || ''|'' || (SELECT "externalResponseId" FROM "Response" WHERE "id"=''d-response'') || ''|'' || (SELECT "ingestionKey" FROM "Response" WHERE "id"=''d-response'');' $beforeD.Output.Trim() 'cenário D preserva contagens e identificadores anteriores'
    $structureAfterD = Get-ScenarioStructureFingerprint $scenarioSchemas[2]
    if ($structureAfterD -cne $structureBeforeD) { throw 'SCENARIO_D_PREEXISTING_STRUCTURE_CHANGED' }
    Write-Host 'OK: fingerprint de relações, colunas, defaults, constraints, índices, tipos, funções e triggers preservado.'
    $dataAfterD = Get-ScenarioDataFingerprint $scenarioSchemas[2]
    if ($dataAfterD -cne $dataBeforeD) { throw 'SCENARIO_D_PREEXISTING_DATA_CHANGED' }
    Write-Host 'OK: fingerprint de todos os registros sintéticos e respectivos IDs/valores preservado.'
    Assert-NoMigration004Objects $scenarioSchemas[2]
    Assert-Scalar $scenarioSchemas[2] "SELECT count(*) FROM pg_constraint WHERE connamespace=current_schema()::regnamespace AND conname='SurveyCycle_revisionId_companyId_surveyId_fkey';" '0' 'cenário D preserva o estado pré-migration da FK removida para fixture'
    Write-Host 'OK: falha controlada no preflight; o schema permaneceu no estado exato anterior à tentativa de 004.'

    Write-Host 'Cenário C: migrations 001/002/003/004 em banco compatível.'
    Assert-TargetIdentity 'public'
    Invoke-SqlFile 'public' $migration001 | Out-Null
    Invoke-SqlFile 'public' $migration002 | Out-Null
    Invoke-SqlText 'public' (New-FixtureSql 'C') | Out-Null
    Invoke-SqlFile 'public' $migration003 | Out-Null
    Invoke-SqlFile 'public' $migration004 | Out-Null
    Assert-Scalar 'public' 'SELECT count(*) FROM "SurveyForm";' '1' 'cenário C backfill cria um formulário lógico'
    Assert-Scalar 'public' 'SELECT count(*) FROM "SurveyFormSource";' '1' 'cenário C cria uma fonte Forms principal'
    Assert-Scalar 'public' "SELECT count(*) FROM pg_indexes WHERE schemaname=current_schema() AND indexname='SurveyCycleIntegration_cycleId_key';" '0' 'migration 004 remove índice legado de integração por ciclo'

    Write-Host 'Executando os nove testes PostgreSQL sobre o banco isolado C.'
    Assert-TargetIdentity 'public'
    $encodedPassword = [Uri]::EscapeDataString($postgresPlain)
    $env:CXHUB_TEST_DATABASE_URL = "postgresql://postgres:$encodedPassword@localhost:5432/$testDatabaseName?schema=public"
    # The integration suite passes this URL as the Prisma datasource override;
    # DATABASE_URL is never read or used by this script.
    Push-Location $projectRoot
    try {
        $testOutput = & npm.cmd test -- tests/postgres-survey-form-trigger.test.ts 2>&1
        $testExitCode = $LASTEXITCODE
        foreach ($outputLine in $testOutput) {
            $safeLine = [string]$outputLine
            if ($postgresPlain) { $safeLine = $safeLine.Replace($postgresPlain, '[REDACTED]') }
            if ($encodedPassword) { $safeLine = $safeLine.Replace($encodedPassword, '[REDACTED]') }
            $safeLine = [regex]::Replace($safeLine, '(?i)postgres(?:ql)?://[^\s"'']+', '[REDACTED_DATABASE_URL]')
            Write-Host $safeLine
        }
        if ($testExitCode -ne 0) { throw 'POSTGRES_TEST_SUITE_FAILED' }
    } finally { Pop-Location }
    Write-Host 'OK: suíte PostgreSQL concluída; o arquivo contém nove testes.'
    Write-Host 'O banco de teste e seus schemas foram mantidos para inspeção manual. Nada será apagado automaticamente.'
}
catch {
    $message = $_.Exception.Message
    $safeFailure = switch -Regex ($message) {
        '^SAFE_TARGET_REJECTED$' { 'SAFE_TARGET_REJECTED'; break }
        '^LOCAL_POSTGRES_SERVICE_NOT_FOUND$' { 'LOCAL_POSTGRES_SERVICE_NOT_FOUND'; break }
        '^LOCAL_POSTGRES_SERVICE_NOT_RUNNING$' { 'LOCAL_POSTGRES_SERVICE_NOT_RUNNING'; break }
        '^PSQL_EXECUTABLE_NOT_FOUND$' { 'PSQL_EXECUTABLE_NOT_FOUND'; break }
        '^LOCAL_POSTGRES_AUTH_OR_IDENTITY_FAILED$' { 'LOCAL_POSTGRES_AUTH_OR_IDENTITY_FAILED'; break }
        '^CONNECTION_IDENTITY_REJECTED$' { 'CONNECTION_IDENTITY_REJECTED'; break }
        '^OPERATOR_CANCELLED$' { 'OPERATOR_CANCELLED'; break }
        '^TARGET_DATABASE_INITIAL_STATE_UNEXPECTED$' { 'TARGET_DATABASE_INITIAL_STATE_UNEXPECTED: inspect the target with psql; no cleanup was attempted'; break }
        '^TARGET_DATABASE_RESUME_UNSAFE$' { 'TARGET_DATABASE_RESUME_UNSAFE: existing target is not in the verified empty state; inspect cxhub_test_survey_forms manually; no changes were made'; break }
        '^SCENARIO_SCHEMA_ALREADY_EXISTS$' { 'SCENARIO_SCHEMA_ALREADY_EXISTS: inspect schemas with psql and \dn+; no cleanup was attempted'; break }
        '^SCENARIO_B_EXPECTED_MIGRATION_FAILURE_DID_NOT_OCCUR$' { 'SCENARIO_B_EXPECTED_MIGRATION_FAILURE_DID_NOT_OCCUR'; break }
        '^SCENARIO_D_EXPECTED_PREFLIGHT_FAILURE_NOT_CONFIRMED$' { 'SCENARIO_D_EXPECTED_PREFLIGHT_FAILURE_NOT_CONFIRMED'; break }
        '^SCENARIO_D_PREEXISTING_STRUCTURE_CHANGED$' { 'SCENARIO_D_PREEXISTING_STRUCTURE_CHANGED'; break }
        '^SCENARIO_D_PREEXISTING_DATA_CHANGED$' { 'SCENARIO_D_PREEXISTING_DATA_CHANGED'; break }
        '^ASSERTION_FAILED:' { 'ASSERTION_FAILED: inspect isolated test target manually'; break }
        '^PSQL_FAILED:' { 'PSQL_FAILED: inspect isolated test target manually'; break }
        '^MAINTENANCE_QUERY_FAILED$' { 'MAINTENANCE_QUERY_FAILED'; break }
        '^MIGRATION_FILE_MISSING$' { 'MIGRATION_FILE_MISSING'; break }
        '^PROJECT_ROOT_OR_MIGRATION_MISSING$' { 'PROJECT_ROOT_OR_MIGRATION_MISSING'; break }
        '^POSTGRES_TEST_SUITE_FAILED$' { 'POSTGRES_TEST_SUITE_FAILED: inspect sanitized test output'; break }
        default { 'SETUP_FAILED: inspect the isolated target manually; no database was automatically deleted' }
    }
    $safeFailureToReport = $safeFailure
    [Console]::Error.WriteLine($safeFailure)
}
finally {
    if ($hadPreviousPgPassword) { $env:PGPASSWORD = $previousPgPassword } else { Remove-Item Env:PGPASSWORD -ErrorAction SilentlyContinue }
    if ($hadPreviousTestUrl) { $env:CXHUB_TEST_DATABASE_URL = $previousTestUrl } else { Remove-Item Env:CXHUB_TEST_DATABASE_URL -ErrorAction SilentlyContinue }
    if ($plainBstr -ne [IntPtr]::Zero) { [Runtime.InteropServices.Marshal]::ZeroFreeBSTR($plainBstr) }
    if ($postgresSecret) { $postgresSecret.Dispose() }
    $postgresPlain = $null
    $encodedPassword = $null
    $testOutput = $null
    $script:pgPassword = $null
    $previousPgPassword = $null
    $previousTestUrl = $null
    foreach ($tempFile in $tempFiles) { Remove-Item -LiteralPath $tempFile -Force -ErrorAction SilentlyContinue }
}

if ($safeFailureToReport) { exit 1 }







