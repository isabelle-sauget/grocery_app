import Database from 'better-sqlite3';
import path from 'path';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const dbPath = path.join(__dirname, 'data.db');

const db = new Database(dbPath);
try {
  const tables = db.prepare("SELECT name, sql FROM sqlite_master WHERE type='table'").all();
  console.log(JSON.stringify({ tables }, null, 2));
  console.log('---groceries---');
  const groceries = db.prepare('SELECT * FROM groceries').all();
  console.log(JSON.stringify(groceries, null, 2));
  console.log('---history---');
  const history = db.prepare('SELECT * FROM history').all();
  console.log(JSON.stringify(history, null, 2));
} finally {
  db.close();
}


// rulez pentru inspectarea bazei de date cu node server/inspect.js
