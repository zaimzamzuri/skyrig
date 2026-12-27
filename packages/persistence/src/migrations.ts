/** Never change a step that was released: add a new one. */
export const MIGRATIONS: readonly string[] = [`
CREATE TABLE provider_accounts (
  id TEXT PRIMARY KEY, provider_id TEXT NOT NULL, external_id TEXT NOT NULL, label TEXT NOT NULL,
  credential_ref TEXT, status TEXT NOT NULL, billing_state TEXT NOT NULL DEFAULT 'unknown',
  is_mock INTEGER NOT NULL DEFAULT 0 CHECK (is_mock IN (0,1)),
  created_at TEXT NOT NULL, verified_at TEXT, UNIQUE (provider_id, external_id)) STRICT;
CREATE TABLE projects (
  id TEXT PRIMARY KEY, name TEXT NOT NULL UNIQUE, created_at TEXT NOT NULL, updated_at TEXT NOT NULL) STRICT;
CREATE TABLE blueprints (
  id TEXT PRIMARY KEY, name TEXT NOT NULL UNIQUE, current_version INTEGER NOT NULL,
  is_default INTEGER NOT NULL DEFAULT 0 CHECK (is_default IN (0,1)), created_at TEXT NOT NULL, updated_at TEXT NOT NULL) STRICT;
CREATE UNIQUE INDEX one_default_blueprint ON blueprints (is_default) WHERE is_default = 1;
CREATE TABLE blueprint_versions (
  blueprint_id TEXT NOT NULL REFERENCES blueprints(id), version INTEGER NOT NULL,
  original TEXT NOT NULL, normalized TEXT NOT NULL CHECK (json_valid(normalized)), created_at TEXT NOT NULL,
  PRIMARY KEY (blueprint_id, version)) STRICT;
CREATE TRIGGER blueprint_versions_fixed BEFORE UPDATE ON blueprint_versions
  BEGIN SELECT RAISE(ABORT, 'a saved blueprint version never changes'); END;
CREATE TABLE provider_resources (
  id TEXT PRIMARY KEY, account_id TEXT NOT NULL REFERENCES provider_accounts(id), project_id TEXT REFERENCES projects(id),
  kind TEXT NOT NULL, native_id TEXT NOT NULL, name TEXT NOT NULL, region TEXT,
  created_by_skyrig INTEGER NOT NULL CHECK (created_by_skyrig IN (0,1)),
  metadata TEXT NOT NULL CHECK (json_valid(metadata)), seen_at TEXT NOT NULL, missing_since TEXT,
  UNIQUE (account_id, kind, native_id)) STRICT;
CREATE TABLE plans (
  id TEXT PRIMARY KEY, project_id TEXT NOT NULL REFERENCES projects(id), blueprint_id TEXT NOT NULL, blueprint_version INTEGER NOT NULL,
  hash TEXT NOT NULL, body TEXT NOT NULL CHECK (json_valid(body)), created_at TEXT NOT NULL, expires_at TEXT NOT NULL,
  FOREIGN KEY (blueprint_id, blueprint_version) REFERENCES blueprint_versions(blueprint_id, version)) STRICT;
CREATE TRIGGER plans_fixed BEFORE UPDATE ON plans BEGIN SELECT RAISE(ABORT, 'a plan never changes'); END;
CREATE TABLE approvals (
  id TEXT PRIMARY KEY, plan_id TEXT NOT NULL REFERENCES plans(id), plan_hash TEXT NOT NULL,
  approved_by TEXT NOT NULL, approved_at TEXT NOT NULL, used_at TEXT) STRICT;
CREATE UNIQUE INDEX one_open_approval ON approvals (plan_id) WHERE used_at IS NULL;
CREATE TABLE operations (
  id TEXT PRIMARY KEY, project_id TEXT NOT NULL REFERENCES projects(id), plan_id TEXT NOT NULL REFERENCES plans(id),
  actor TEXT NOT NULL, state TEXT NOT NULL, input_hash TEXT NOT NULL, idempotency_key TEXT NOT NULL UNIQUE,
  current_step TEXT, attempt INTEGER NOT NULL DEFAULT 0, error TEXT CHECK (error IS NULL OR json_valid(error)),
  created_at TEXT NOT NULL, updated_at TEXT NOT NULL) STRICT;
CREATE TABLE operation_steps (
  operation_id TEXT NOT NULL REFERENCES operations(id), step_id TEXT NOT NULL, position INTEGER NOT NULL, state TEXT NOT NULL,
  provider_operation TEXT, result TEXT CHECK (result IS NULL OR json_valid(result)), updated_at TEXT NOT NULL,
  PRIMARY KEY (operation_id, step_id)) STRICT;
CREATE TABLE operation_events (
  seq INTEGER PRIMARY KEY AUTOINCREMENT, operation_id TEXT NOT NULL REFERENCES operations(id),
  at TEXT NOT NULL, kind TEXT NOT NULL, message TEXT NOT NULL) STRICT;
CREATE INDEX events_by_operation ON operation_events (operation_id, seq);
CREATE TABLE deployments (
  id TEXT PRIMARY KEY, project_id TEXT NOT NULL REFERENCES projects(id), operation_id TEXT NOT NULL REFERENCES operations(id),
  environment TEXT NOT NULL, url TEXT, revision TEXT, artifact TEXT, health TEXT NOT NULL, created_at TEXT NOT NULL) STRICT;
CREATE TABLE quota_observations (
  id INTEGER PRIMARY KEY, account_id TEXT NOT NULL REFERENCES provider_accounts(id), service_id TEXT NOT NULL, metric TEXT NOT NULL,
  body TEXT NOT NULL CHECK (json_valid(body)), observed_at TEXT NOT NULL) STRICT;
CREATE INDEX quota_latest ON quota_observations (account_id, service_id, metric, observed_at DESC);
CREATE TABLE quota_reservations (
  id TEXT PRIMARY KEY, operation_id TEXT NOT NULL REFERENCES operations(id), account_id TEXT NOT NULL REFERENCES provider_accounts(id),
  service_id TEXT NOT NULL, metric TEXT NOT NULL, amount REAL NOT NULL CHECK (amount >= 0), created_at TEXT NOT NULL, released_at TEXT) STRICT;
CREATE TABLE api_credentials (
  id TEXT PRIMARY KEY, label TEXT NOT NULL, token_hash TEXT NOT NULL UNIQUE, role TEXT NOT NULL CHECK (role IN ('owner','agent','reader')),
  project_id TEXT REFERENCES projects(id), created_at TEXT NOT NULL, revoked_at TEXT) STRICT;
CREATE TABLE audit_events (
  seq INTEGER PRIMARY KEY AUTOINCREMENT, at TEXT NOT NULL, actor TEXT NOT NULL, action TEXT NOT NULL, project_id TEXT, resource TEXT,
  outcome TEXT NOT NULL, request_id TEXT NOT NULL, details TEXT NOT NULL CHECK (json_valid(details))) STRICT;
CREATE TRIGGER audit_fixed BEFORE UPDATE ON audit_events BEGIN SELECT RAISE(ABORT, 'the audit log never changes'); END;
CREATE TRIGGER audit_kept BEFORE DELETE ON audit_events BEGIN SELECT RAISE(ABORT, 'the audit log never changes'); END;
CREATE TABLE settings (key TEXT PRIMARY KEY, value TEXT NOT NULL CHECK (json_valid(value))) STRICT;
`, `
-- Names only. The values are in the key store of the system.
CREATE TABLE app_settings (
  project_id TEXT NOT NULL REFERENCES projects(id), environment TEXT NOT NULL, version INTEGER NOT NULL,
  names TEXT NOT NULL CHECK (json_valid(names)), credential_ref TEXT NOT NULL, updated_at TEXT NOT NULL,
  PRIMARY KEY (project_id, environment)) STRICT;
`];
