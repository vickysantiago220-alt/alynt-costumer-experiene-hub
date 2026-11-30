CREATE TYPE "CycleEnvironment" AS ENUM ('TEST', 'PRODUCTION');

ALTER TABLE "SurveyCycle"
ADD COLUMN "environment" "CycleEnvironment";
