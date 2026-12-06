ALTER TABLE settings ADD COLUMN daily_planning_buffer_percent INTEGER NOT NULL DEFAULT 10 CHECK(daily_planning_buffer_percent BETWEEN 0 AND 25);
