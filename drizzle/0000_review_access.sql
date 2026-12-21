CREATE TABLE review_attempts (
  owner_key TEXT PRIMARY KEY,
  attempts INTEGER NOT NULL,
  reset_at INTEGER NOT NULL
);
--> statement-breakpoint
CREATE TABLE review_grants (
  token_digest TEXT PRIMARY KEY,
  expires_at INTEGER NOT NULL
);
