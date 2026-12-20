import Database from 'better-sqlite3';

export type Db = Database.Database;

export interface User {
  id: number;
  email: string;
  display_name: string | null;
  profile: string | null;
  created_at: string;
  /** Set for the account made in setup (built-in sign-in); null for Access users. */
  password_hash?: string | null;
}

const MIGRATIONS: string[] = [
  `
  CREATE TABLE users (id INTEGER PRIMARY KEY, email TEXT NOT NULL UNIQUE, display_name TEXT, profile TEXT,
    created_at TEXT NOT NULL DEFAULT (datetime('now')));
  CREATE TABLE exercises (id INTEGER PRIMARY KEY, user_id INTEGER NOT NULL REFERENCES users(id), name_en TEXT NOT NULL,
    name_he TEXT, aliases TEXT NOT NULL DEFAULT '[]', muscles TEXT NOT NULL DEFAULT '[]', equipment TEXT,
    kind TEXT NOT NULL DEFAULT 'weight' CHECK (kind IN ('weight','bodyweight','timed')), image_path TEXT,
    image_source TEXT NOT NULL DEFAULT 'none' CHECK (image_source IN ('library','generated','photo','none')),
    library_id TEXT, created_at TEXT NOT NULL DEFAULT (datetime('now')));
  CREATE TABLE sessions (id INTEGER PRIMARY KEY, user_id INTEGER NOT NULL REFERENCES users(id), date TEXT NOT NULL,
    notes TEXT, created_at TEXT NOT NULL DEFAULT (datetime('now')), UNIQUE (user_id, date));
  CREATE TABLE messages (id INTEGER PRIMARY KEY, user_id INTEGER NOT NULL REFERENCES users(id),
    role TEXT NOT NULL CHECK (role IN ('user','assistant')), channel TEXT NOT NULL CHECK (channel IN ('log','coach')),
    text TEXT NOT NULL, image_path TEXT, parsed TEXT,
    status TEXT NOT NULL DEFAULT 'done' CHECK (status IN ('pending','done','failed','undone')), for_date TEXT,
    created_at TEXT NOT NULL DEFAULT (datetime('now')));
  CREATE TABLE sets (id INTEGER PRIMARY KEY, session_id INTEGER NOT NULL REFERENCES sessions(id) ON DELETE CASCADE,
    exercise_id INTEGER NOT NULL REFERENCES exercises(id), position INTEGER NOT NULL, reps INTEGER, weight_kg REAL,
    duration_s INTEGER, added_weight_kg REAL, rpe REAL, message_id INTEGER REFERENCES messages(id),
    created_at TEXT NOT NULL DEFAULT (datetime('now')));
  CREATE TABLE programs (id INTEGER PRIMARY KEY, user_id INTEGER NOT NULL REFERENCES users(id), split TEXT NOT NULL,
    block_start TEXT NOT NULL, block_weeks INTEGER NOT NULL, weeks TEXT NOT NULL, status TEXT NOT NULL DEFAULT 'active',
    created_at TEXT NOT NULL DEFAULT (datetime('now')));
  CREATE TABLE coach_reports (id INTEGER PRIMARY KEY, user_id INTEGER NOT NULL REFERENCES users(id), date TEXT NOT NULL,
    kind TEXT NOT NULL CHECK (kind IN ('daily','weekly')), content TEXT NOT NULL, sources TEXT NOT NULL DEFAULT '[]',
    model TEXT, cost_usd REAL, created_at TEXT NOT NULL DEFAULT (datetime('now')), UNIQUE (user_id, date, kind));
  CREATE TABLE research_notes (id INTEGER PRIMARY KEY, topic TEXT NOT NULL UNIQUE, summary TEXT NOT NULL,
    sources TEXT NOT NULL DEFAULT '[]', fetched_at TEXT NOT NULL DEFAULT (datetime('now')));
  CREATE TABLE claude_calls (id INTEGER PRIMARY KEY, purpose TEXT NOT NULL, ms INTEGER, cost_usd REAL, ok INTEGER NOT NULL,
    error TEXT, created_at TEXT NOT NULL DEFAULT (datetime('now')));
  CREATE INDEX sets_session ON sets(session_id);
  CREATE INDEX sets_exercise ON sets(exercise_id);
  CREATE INDEX messages_user ON messages(user_id, channel, id);
  `,
  `ALTER TABLE exercises ADD COLUMN image_frames TEXT NOT NULL DEFAULT '[]';`,
  `ALTER TABLE messages ADD COLUMN client_id TEXT;
   CREATE UNIQUE INDEX messages_client ON messages(user_id, client_id) WHERE client_id IS NOT NULL;`,
  `CREATE TABLE seeds (id TEXT PRIMARY KEY, applied_at TEXT NOT NULL DEFAULT (datetime('now')));`,
  `CREATE TABLE coach_report_history (id INTEGER PRIMARY KEY, user_id INTEGER NOT NULL, date TEXT NOT NULL, kind TEXT NOT NULL,
     content TEXT NOT NULL, sources TEXT NOT NULL DEFAULT '[]', created_at TEXT NOT NULL);`,
  `CREATE TABLE physique (id INTEGER PRIMARY KEY, user_id INTEGER NOT NULL REFERENCES users(id), date TEXT NOT NULL, note TEXT,
     photos TEXT NOT NULL DEFAULT '[]', analysis TEXT, status TEXT NOT NULL DEFAULT 'pending',
     created_at TEXT NOT NULL DEFAULT (datetime('now')));`,
  `CREATE TABLE bodyweight (id INTEGER PRIMARY KEY, user_id INTEGER NOT NULL REFERENCES users(id), date TEXT NOT NULL, kg REAL NOT NULL,
     UNIQUE (user_id, date));`,
  `CREATE TABLE coach_reviews (id INTEGER PRIMARY KEY, user_id INTEGER NOT NULL REFERENCES users(id), date TEXT NOT NULL,
     content TEXT NOT NULL, created_at TEXT NOT NULL DEFAULT (datetime('now')), UNIQUE (user_id, date));`,
  `CREATE TABLE meals (id INTEGER PRIMARY KEY, user_id INTEGER NOT NULL REFERENCES users(id), date TEXT NOT NULL, meal TEXT, note TEXT,
     photo_path TEXT, message_id INTEGER, created_at TEXT NOT NULL DEFAULT (datetime('now')));
   CREATE TABLE food_items (id INTEGER PRIMARY KEY, meal_id INTEGER NOT NULL REFERENCES meals(id) ON DELETE CASCADE, name TEXT NOT NULL,
     name_he TEXT, amount TEXT, kcal REAL NOT NULL DEFAULT 0, protein_g REAL NOT NULL DEFAULT 0, carbs_g REAL NOT NULL DEFAULT 0,
     fat_g REAL NOT NULL DEFAULT 0, fiber_g REAL NOT NULL DEFAULT 0, micros TEXT NOT NULL DEFAULT '{}');
   CREATE INDEX meals_day ON meals(user_id, date);`,
  `CREATE TABLE picture_cache (name TEXT PRIMARY KEY, image_path TEXT NOT NULL, image_frames TEXT NOT NULL DEFAULT '[]',
     image_source TEXT NOT NULL, created_at TEXT NOT NULL DEFAULT (datetime('now')));`,
  `CREATE TABLE athlete_memory (id INTEGER PRIMARY KEY, user_id INTEGER NOT NULL REFERENCES users(id), kind TEXT NOT NULL,
     text TEXT NOT NULL, evidence TEXT, source TEXT NOT NULL, active INTEGER NOT NULL DEFAULT 1,
     created_at TEXT NOT NULL DEFAULT (datetime('now')), updated_at TEXT NOT NULL DEFAULT (datetime('now')));`,
  `CREATE TABLE plan_days (user_id INTEGER NOT NULL REFERENCES users(id), date TEXT NOT NULL, plan TEXT NOT NULL,
     created_at TEXT NOT NULL DEFAULT (datetime('now')), PRIMARY KEY (user_id, date));`,
  `CREATE TABLE settings (key TEXT PRIMARY KEY, value TEXT NOT NULL, updated_at TEXT NOT NULL DEFAULT (datetime('now')));
   CREATE TABLE auth_sessions (token_hash TEXT PRIMARY KEY, user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
     expires_at INTEGER NOT NULL, created_at TEXT NOT NULL DEFAULT (datetime('now')));
   ALTER TABLE users ADD COLUMN password_hash TEXT;`,
  `CREATE TABLE muscle_targets (user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE, muscle TEXT NOT NULL,
     min REAL NOT NULL, max REAL NOT NULL, reps TEXT, why TEXT, updated_at TEXT NOT NULL DEFAULT (datetime('now')),
     PRIMARY KEY (user_id, muscle));`,
  `ALTER TABLE exercises ADD COLUMN parts_checked INTEGER NOT NULL DEFAULT 0;`,
];

export function openDb(file: string): Db {
  const db = new Database(file);
  db.pragma('journal_mode = WAL');
  db.pragma('foreign_keys = ON');
  db.exec('CREATE TABLE IF NOT EXISTS schema_version (version INTEGER NOT NULL)');
  const row = db.prepare('SELECT version FROM schema_version').get() as { version: number } | undefined;
  let version = row?.version ?? 0;
  if (!row) db.prepare('INSERT INTO schema_version (version) VALUES (0)').run();
  for (; version < MIGRATIONS.length; version++) {
    db.transaction(() => {
      db.exec(MIGRATIONS[version]!);
      db.prepare('UPDATE schema_version SET version = ?').run(version + 1);
    })();
  }
  return db;
}

export function userFor(db: Db, email: string): User {
  const e = email.trim().toLowerCase();
  db.prepare('INSERT OR IGNORE INTO users (email) VALUES (?)').run(e);
  return db.prepare('SELECT * FROM users WHERE email = ?').get(e) as User;
}

export const json = {
  parse<T>(s: string | null | undefined, fallback: T): T {
    if (!s) return fallback;
    try {
      return JSON.parse(s) as T;
    } catch {
      return fallback;
    }
  },
};
