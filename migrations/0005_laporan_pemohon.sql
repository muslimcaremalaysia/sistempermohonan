-- Pilihan B: pemohon hantar laporan penajaan (Borang 13) sendiri melalui pautan khas.
CREATE TABLE IF NOT EXISTS report_tokens (
  token_hash TEXT PRIMARY KEY, application_id TEXT NOT NULL REFERENCES applications(id),
  expires_at TEXT NOT NULL, revoked_at TEXT, created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_report_tokens_app ON report_tokens(application_id);
ALTER TABLE reports ADD COLUMN submitted_at TEXT;
ALTER TABLE reports ADD COLUMN submit_note TEXT;
