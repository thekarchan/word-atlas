CREATE TABLE sync_profiles (
  id TEXT PRIMARY KEY,
  recovery_hash TEXT UNIQUE NOT NULL,
  created_at INTEGER NOT NULL
);
CREATE TABLE sync_devices (
  id TEXT PRIMARY KEY,
  profile_id TEXT NOT NULL REFERENCES sync_profiles(id) ON DELETE CASCADE,
  secret_hash TEXT UNIQUE NOT NULL,
  label TEXT NOT NULL,
  created_at INTEGER NOT NULL
);
CREATE INDEX sync_devices_profile ON sync_devices(profile_id);
CREATE TABLE sync_codes (
  code_hash TEXT PRIMARY KEY,
  profile_id TEXT NOT NULL REFERENCES sync_profiles(id) ON DELETE CASCADE,
  expires INTEGER NOT NULL
);
CREATE INDEX sync_codes_expiry ON sync_codes(expires);
CREATE TABLE sync_baselines (
  id TEXT PRIMARY KEY,
  profile_id TEXT NOT NULL REFERENCES sync_profiles(id) ON DELETE CASCADE,
  payload TEXT NOT NULL
);
CREATE INDEX sync_baselines_profile ON sync_baselines(profile_id);
CREATE TABLE sync_reviews (
  seq INTEGER PRIMARY KEY AUTOINCREMENT,
  profile_id TEXT NOT NULL REFERENCES sync_profiles(id) ON DELETE CASCADE,
  event_id TEXT NOT NULL,
  payload TEXT NOT NULL,
  UNIQUE(profile_id,event_id)
);
CREATE INDEX sync_reviews_profile_seq ON sync_reviews(profile_id,seq);
CREATE TABLE sync_rate_limits (
  key TEXT NOT NULL,
  bucket INTEGER NOT NULL,
  n INTEGER NOT NULL,
  PRIMARY KEY(key,bucket)
);
CREATE INDEX sync_rate_expiry ON sync_rate_limits(bucket);
