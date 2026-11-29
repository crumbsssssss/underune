/**
 * Database schema history.
 *
 * Each entry upgrades the schema by exactly one version. Migrations are only
 * ever APPENDED - an existing migration must never be edited once released,
 * otherwise users who already ran it would end up with a different schema.
 */
export interface Migration {
  version: number;
  description: string;
  sql: string;
}

export const MIGRATIONS: Migration[] = [
  {
    version: 1,
    description: 'Initial schema',
    sql: `
      CREATE TABLE IF NOT EXISTS meta (key TEXT PRIMARY KEY, value TEXT NOT NULL);

      CREATE TABLE settings (
        key TEXT PRIMARY KEY,
        value TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );

      CREATE TABLE game_installs (
        game_id TEXT PRIMARY KEY,
        status TEXT NOT NULL,
        path TEXT,
        source TEXT,
        steam_library TEXT,
        executable TEXT,
        version_json TEXT NOT NULL,
        chapters_json TEXT NOT NULL,
        problems_json TEXT NOT NULL,
        detected_at TEXT,
        verified_at TEXT
      );

      CREATE TABLE steam_libraries (
        path TEXT PRIMARY KEY,
        label TEXT NOT NULL,
        app_ids_json TEXT NOT NULL,
        exists_flag INTEGER NOT NULL,
        scanned_at TEXT NOT NULL
      );

      CREATE TABLE scan_reports (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        report_json TEXT NOT NULL,
        created_at TEXT NOT NULL
      );

      CREATE TABLE instances (
        id TEXT PRIMARY KEY,
        name TEXT NOT NULL,
        game_id TEXT NOT NULL,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL,
        last_played_at TEXT,
        is_default INTEGER NOT NULL DEFAULT 0,
        selected_chapter INTEGER,
        save_mode TEXT NOT NULL,
        status TEXT NOT NULL,
        source_path TEXT NOT NULL,
        source_build_id TEXT,
        size_bytes INTEGER NOT NULL DEFAULT 0,
        notes TEXT NOT NULL DEFAULT '',
        modpack_json TEXT
      );

      CREATE TABLE installed_mods (
        id TEXT PRIMARY KEY,
        instance_id TEXT NOT NULL REFERENCES instances(id) ON DELETE CASCADE,
        game_id TEXT NOT NULL,
        source TEXT NOT NULL,
        source_mod_id TEXT NOT NULL,
        source_file_id TEXT,
        name TEXT NOT NULL,
        version TEXT,
        author TEXT,
        enabled INTEGER NOT NULL,
        load_order INTEGER NOT NULL,
        installed_at TEXT NOT NULL,
        updated_at TEXT NOT NULL,
        page_url TEXT,
        thumbnail_url TEXT,
        archive_name TEXT NOT NULL,
        archive_sha256 TEXT NOT NULL,
        remote_updated_at TEXT,
        files_json TEXT NOT NULL,
        warnings_json TEXT NOT NULL,
        modpack_install_id TEXT
      );
      CREATE INDEX idx_installed_mods_instance ON installed_mods(instance_id, load_order);

      CREATE TABLE mod_history (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        instance_id TEXT NOT NULL,
        instance_name TEXT NOT NULL,
        mod_name TEXT NOT NULL,
        action TEXT NOT NULL,
        at TEXT NOT NULL,
        details TEXT NOT NULL
      );

      CREATE TABLE installed_modpacks (
        id TEXT PRIMARY KEY,
        instance_id TEXT NOT NULL REFERENCES instances(id) ON DELETE CASCADE,
        source TEXT NOT NULL,
        source_id TEXT NOT NULL,
        name TEXT NOT NULL,
        version TEXT NOT NULL,
        installed_at TEXT NOT NULL,
        manifest_json TEXT NOT NULL
      );

      CREATE TABLE downloads (
        id TEXT PRIMARY KEY,
        url TEXT NOT NULL,
        label TEXT NOT NULL,
        file_name TEXT NOT NULL,
        dest_path TEXT NOT NULL,
        state TEXT NOT NULL,
        total_bytes INTEGER,
        received_bytes INTEGER NOT NULL,
        checksum_json TEXT,
        verified INTEGER NOT NULL DEFAULT 0,
        error TEXT,
        attempts INTEGER NOT NULL DEFAULT 0,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL,
        completed_at TEXT,
        source TEXT NOT NULL
      );

      CREATE TABLE backups (
        id TEXT PRIMARY KEY,
        instance_id TEXT NOT NULL,
        kind TEXT NOT NULL,
        label TEXT NOT NULL,
        created_at TEXT NOT NULL,
        size_bytes INTEGER NOT NULL,
        file_count INTEGER NOT NULL,
        mod_count INTEGER NOT NULL,
        state_json TEXT NOT NULL
      );

      CREATE TABLE launches (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        game_id TEXT NOT NULL,
        instance_id TEXT NOT NULL,
        instance_name TEXT NOT NULL,
        chapter INTEGER,
        launched_at TEXT NOT NULL,
        exited_at TEXT,
        exit_code INTEGER
      );

      CREATE TABLE notifications (
        id TEXT PRIMARY KEY,
        level TEXT NOT NULL,
        title TEXT NOT NULL,
        message TEXT NOT NULL,
        created_at TEXT NOT NULL,
        read INTEGER NOT NULL DEFAULT 0
      );

      CREATE TABLE secrets (
        key TEXT PRIMARY KEY,
        value TEXT NOT NULL
      );
    `
  }
];

export const LATEST_SCHEMA_VERSION = MIGRATIONS[MIGRATIONS.length - 1].version;
/* Made by Crumbs + 21kid */
