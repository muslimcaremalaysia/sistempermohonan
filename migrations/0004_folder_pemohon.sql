-- Satu folder Drive bagi setiap pemohon (dikenal pasti melalui hash IC / no. daftar).
CREATE TABLE IF NOT EXISTS applicant_folders (
  key_hash TEXT PRIMARY KEY,
  drive_folder_id TEXT NOT NULL,
  created_at TEXT NOT NULL
);
-- Lajur "No. K/P" dalam jadual tanggungan (2.01) jadi jenis ic supaya format 000000-00-0000 dan dimask seperti medan IC lain.
UPDATE form_versions SET schema_json = replace(schema_json, '{"k":"ic","l":"No. K/P","t":"text"}', '{"k":"ic","l":"No. K/P","t":"ic"}');
