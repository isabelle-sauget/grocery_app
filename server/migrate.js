import Database from 'better-sqlite3';
import path from 'path';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const DB_PATH = path.join(__dirname, 'data.db');

const db = new Database(DB_PATH);
db.pragma('journal_mode = WAL');

db.exec(`
CREATE TABLE IF NOT EXISTS users (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL UNIQUE
);

CREATE TABLE IF NOT EXISTS groceries (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL,
  name TEXT NOT NULL,
  description TEXT,
  qty INTEGER NOT NULL DEFAULT 1,
  initial_qty INTEGER NOT NULL DEFAULT 1,
  exp TEXT,
  created_at TEXT DEFAULT (datetime('now')),
  FOREIGN KEY(user_id) REFERENCES users(id)
);

CREATE TABLE IF NOT EXISTS history (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL,
  action TEXT NOT NULL,
  name TEXT,
  qty INTEGER,
  date TEXT DEFAULT (date('now')),
  created_at TEXT DEFAULT (datetime('now')),
  FOREIGN KEY(user_id) REFERENCES users(id)
);
`);

// script de inceput pentru popularea bazei de date cu un user si cateva alimente default
const row = db.prepare('SELECT COUNT(*) as c FROM users').get();
if (row.c === 0) {
  const info = db.prepare('INSERT INTO users(name) VALUES(?)').run('andreea');
  const userId = info.lastInsertRowid;
  db.prepare('INSERT INTO groceries(user_id, name, description, qty, initial_qty, exp) VALUES(?,?,?,?,?,?)')
    .run(userId, 'Milk', '3.5% Fat', 2, 2, '2025-05-01');
  db.prepare('INSERT INTO groceries(user_id, name, description, qty, initial_qty, exp) VALUES(?,?,?,?,?,?)')
    .run(userId, 'Old Eggs', 'Free range', 5, 10, '2023-01-01');
  const tomorrow = new Date(Date.now()+24*3600*1000).toISOString().split('T')[0];
  db.prepare('INSERT INTO groceries(user_id, name, description, qty, initial_qty, exp) VALUES(?,?,?,?,?,?)')
    .run(userId, 'Yogurt', '', 1, 1, tomorrow);
  console.log('Seeded default user and groceries');
} else {
  console.log('Users already exist, skipping seed');
}

db.close();
console.log('Migration complete:', DB_PATH);
