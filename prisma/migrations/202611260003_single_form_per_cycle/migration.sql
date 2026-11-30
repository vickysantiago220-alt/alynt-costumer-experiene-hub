-- Enforce the approved SINGLE form policy at the database boundary.
-- This migration will fail safely if a cycle already has multiple integration links;
-- inspect and resolve those links explicitly before applying it.
CREATE UNIQUE INDEX "SurveyCycleIntegration_cycleId_key"
  ON "SurveyCycleIntegration"("cycleId");
