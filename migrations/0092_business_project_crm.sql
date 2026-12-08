-- Business offer catalog and client membership in project-specific funnels.
-- These catalog projects are distinct from operational client projects in the existing projects table.
CREATE TABLE IF NOT EXISTS business_projects (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  direction_id TEXT NOT NULL REFERENCES directions(id) ON DELETE RESTRICT,
  title TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  active INTEGER NOT NULL DEFAULT 1 CHECK(active IN (0,1)),
  sort_order INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  UNIQUE(user_id,id)
);
CREATE INDEX IF NOT EXISTS idx_business_projects_user_direction
  ON business_projects(user_id,direction_id,active,sort_order);

CREATE TABLE IF NOT EXISTS business_project_stages (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  business_project_id TEXT NOT NULL,
  title TEXT NOT NULL,
  sort_order INTEGER NOT NULL DEFAULT 0,
  color TEXT NOT NULL DEFAULT 'blue',
  is_initial INTEGER NOT NULL DEFAULT 0 CHECK(is_initial IN (0,1)),
  is_terminal INTEGER NOT NULL DEFAULT 0 CHECK(is_terminal IN (0,1)),
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  UNIQUE(user_id,id),
  UNIQUE(user_id,business_project_id,title),
  FOREIGN KEY(user_id,business_project_id) REFERENCES business_projects(user_id,id) ON DELETE CASCADE
);
CREATE UNIQUE INDEX IF NOT EXISTS idx_business_project_one_initial_stage
  ON business_project_stages(user_id,business_project_id) WHERE is_initial=1;
CREATE INDEX IF NOT EXISTS idx_business_project_stages_order
  ON business_project_stages(user_id,business_project_id,sort_order);

CREATE TABLE IF NOT EXISTS client_business_projects (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  client_id TEXT NOT NULL REFERENCES clients(id) ON DELETE CASCADE,
  business_project_id TEXT NOT NULL,
  stage_id TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'active' CHECK(status IN ('active','paused','completed','removed')),
  linked_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  UNIQUE(user_id,client_id,business_project_id),
  FOREIGN KEY(user_id,business_project_id) REFERENCES business_projects(user_id,id) ON DELETE RESTRICT,
  FOREIGN KEY(user_id,stage_id) REFERENCES business_project_stages(user_id,id) ON DELETE RESTRICT
);
CREATE INDEX IF NOT EXISTS idx_client_business_projects_client
  ON client_business_projects(user_id,client_id,status);
CREATE INDEX IF NOT EXISTS idx_client_business_projects_project_stage
  ON client_business_projects(user_id,business_project_id,stage_id,status);

CREATE TABLE IF NOT EXISTS client_business_project_events (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  client_business_project_id TEXT NOT NULL REFERENCES client_business_projects(id) ON DELETE CASCADE,
  from_stage_id TEXT,
  to_stage_id TEXT NOT NULL,
  event_type TEXT NOT NULL CHECK(event_type IN ('linked','stage_changed','paused','resumed','completed','removed')),
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_client_business_project_events_history
  ON client_business_project_events(user_id,client_business_project_id,created_at DESC);

-- Keep a direct link from a sales opportunity to the catalog offer without changing
-- existing project, payment, receipt, expense, or task relationships.
ALTER TABLE deals ADD COLUMN business_project_id TEXT REFERENCES business_projects(id) ON DELETE SET NULL;
ALTER TABLE deals ADD COLUMN project_id TEXT REFERENCES projects(id) ON DELETE SET NULL;
ALTER TABLE deals ADD COLUMN won_at TEXT;
UPDATE deals SET won_at=COALESCE(updated_at,created_at) WHERE stage='won' AND won_at IS NULL;
ALTER TABLE deal_events ADD COLUMN business_project_id_snapshot TEXT;
CREATE INDEX IF NOT EXISTS idx_deals_user_business_project
  ON deals(user_id,business_project_id,stage);
