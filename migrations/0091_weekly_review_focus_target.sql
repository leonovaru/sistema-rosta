ALTER TABLE weekly_planning_reviews ADD COLUMN focus_type TEXT CHECK(focus_type IS NULL OR focus_type IN ('direction','project','life_area'));
ALTER TABLE weekly_planning_reviews ADD COLUMN focus_id TEXT;
