ALTER TABLE runs DROP CONSTRAINT runs_state_check;
ALTER TABLE runs ADD CHECK(state IN ('queued','running','awaiting_approval','succeeded','failed','canceled'));
ALTER TABLE runs ADD COLUMN started_at timestamptz;
