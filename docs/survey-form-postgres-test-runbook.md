# PostgreSQL isolated tests for SurveyForm

The Vitest integration suite in `tests/postgres-survey-form-trigger.test.ts` runs only when `CXHUB_TEST_DATABASE_URL` is explicitly supplied. It requires a localhost URL and a database name beginning with `cxhub_test_`, then checks that migration 004's trigger exists. The setup script uses the exact database `cxhub_test_survey_forms`; it does not read `.env` or use `DATABASE_URL`.

## One disposable database, isolated schemas

Run `scripts/setup-test-postgres.ps1` manually from PowerShell at the project root. It prompts for the local `postgres` password with hidden input and never drops a database. An existing `cxhub_test_survey_forms` is reused only after the script validates the connected database, user, loopback address, and port, then confirms that the database is empty and has no non-`public` user schemas. Any partial or unexpected state is rejected without cleanup and requires manual inspection.

The script uses only the exact isolated database `cxhub_test_survey_forms`. When absent, it creates it from `template0`; when present, it proceeds only from the verified empty state:

| Scope | Contents |
| --- | --- |
| `cxhub_scenario_a` | Migrations 001/002, synthetic legacy cases and direct 004 backfill |
| `cxhub_scenario_b` | Migrations 001/002, two legacy cycle links and expected 003 unique-index failure |
| `cxhub_scenario_d` | Migrations 001/002, synthetic inconsistent cycle and controlled 004 preflight rollback |
| `public` | Compatible 001/002/003/004 sequence and the nine PostgreSQL integration tests |

Each `psql` schema operation sets `search_path` to its scenario schema followed by `public`. The script verifies database, user, loopback address and port at the start of each scenario. The administrative connection to database `postgres` is limited to local authentication/identity validation, checking `pg_database`, and creating the exact test database. Migrations, fixtures and test queries execute only in `cxhub_test_survey_forms`.

## Migration scenarios

- **A:** apply 001/002 in `cxhub_scenario_a`; insert synthetic safe Forms, archived Forms, Sheets-only, webhook, reused integration and multiple-link cases; preserve a synthetic response and answer; apply 004 directly. Compare prior response counts and source identifiers, then verify the expected backfill and review counts.
- **B:** apply 001/002 in `cxhub_scenario_b`; create two legacy links on one cycle; run 003 and require its unique-index creation to fail. Confirm both links remain and the index is absent. The failure is confined to this schema.
- **C:** in `public`, apply 001/002, create one compatible synthetic cycle, apply 003 and 004, and verify the backfill and removal of the legacy cycle-only index. Then run only `tests/postgres-survey-form-trigger.test.ts` with `CXHUB_TEST_DATABASE_URL` explicitly set to the exact test database. That suite checks its own database identity and trigger, creates synthetic records, and deletes its test fixtures in dependency order.
- **D:** apply 001/002 in `cxhub_scenario_d`; remove only the revision foreign key inside that disposable schema and add a synthetic cycle referencing a missing revision. Apply 004 and require the preflight error. Verify that the transaction leaves no 004 tables, types, indexes, function, trigger or Response columns, and that the preexisting synthetic records and identifiers remain unchanged. The intentionally removed FK remains absent because that was the fixture state before 004.

Scenario D exercises the preflight abort: because migration 004 checks consistency before its DDL, it confirms the transaction's preflight failure leaves the schema unchanged by 004. It does not simulate a failure after 004 has already executed DDL.

## Interruption and recovery

The script can resume only when the existing target is still empty. If it stops after creating schemas, applying migrations, or inserting fixtures, a later invocation rejects that partial state with `TARGET_DATABASE_RESUME_UNSAFE`; it does not continue on partially applied scenarios and does not remove databases, schemas, structures, or data automatically. Inspect the target manually before deciding how to recover; do not point the script at another database or remove objects without reviewing the state. The script restores the caller's prior `PGPASSWORD` and `CXHUB_TEST_DATABASE_URL` values in `finally`, and clears any values it introduced when those variables were previously unset. Temporary fixture SQL files contain no credentials and are removed in `finally`.

Do not run these tests on production, staging, or a developer database containing real data. The script does not execute `prisma migrate`, `prisma db push`, bootstrap, or any application-data migration outside the named disposable database.
