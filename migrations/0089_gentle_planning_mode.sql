ALTER TABLE settings ADD COLUMN planning_mode TEXT NOT NULL DEFAULT 'standard' CHECK(planning_mode IN ('standard','gentle'));
