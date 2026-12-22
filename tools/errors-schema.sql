-- D1 databases tilemoth-errors (production) and tilemoth-errors-preview, bound as ERRORS.
CREATE TABLE IF NOT EXISTS errors (
  day TEXT NOT NULL,
  hash TEXT NOT NULL,
  message TEXT NOT NULL,
  stack TEXT NOT NULL,
  version TEXT NOT NULL,
  browser TEXT NOT NULL,
  count INTEGER NOT NULL DEFAULT 1,
  first_at INTEGER NOT NULL,
  last_at INTEGER NOT NULL,
  PRIMARY KEY (day, hash)
);
CREATE INDEX IF NOT EXISTS errors_last ON errors (last_at);
