
import express from 'express';
import cors from 'cors';
import { fileURLToPath } from 'url';
import path from 'path';
import fs from 'fs';
import webpush from 'web-push';
import cron from 'node-cron';
import {
  findOrCreateUser,
  getUserByName,
  verifyPassword,
  listGroceriesByUser,
  addGroceryForUser,
  consumeGrocery,
  discardGrocery,
  deleteGrocery,
  deleteAllGroceriesForUser,
  listHistoryByUser,
  clearHistoryForUser,
  statsForUser,
  addSubscriptionForUser,
  getSubscriptionsByUserName,
  removeSubscriptionByEndpoint,
  getUsersWithExpiringItems
} from './db.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const app = express();
const PORT = process.env.PORT || 3000;

app.use(cors());
app.use(express.json());

// Simple request logger to help debugging frontend requests
app.use((req, res, next) => {
  console.log(`${new Date().toISOString()} -> ${req.method} ${req.url}`);
  next();
});

// Ping
app.get('/api/ping', (req, res) => res.json({ ok: true }));

// VAPID keys: public is intentionally exposed, private must stay local.
const VAPID_FILE = path.join(__dirname, 'vapid.json');
let VAPID_KEYS = null;

if (process.env.VAPID_PUBLIC_KEY && process.env.VAPID_PRIVATE_KEY) {
  VAPID_KEYS = {
    publicKey: process.env.VAPID_PUBLIC_KEY,
    privateKey: process.env.VAPID_PRIVATE_KEY
  };
} else if (fs.existsSync(VAPID_FILE)) {
  try { VAPID_KEYS = JSON.parse(fs.readFileSync(VAPID_FILE, 'utf8')); } catch (e) { VAPID_KEYS = null; }
}

if (!VAPID_KEYS) {
  VAPID_KEYS = webpush.generateVAPIDKeys();
  try { fs.writeFileSync(VAPID_FILE, JSON.stringify(VAPID_KEYS), 'utf8'); } catch (e) { console.warn('Could not write local VAPID file', e); }
}

webpush.setVapidDetails('mailto:admin@example.com', VAPID_KEYS.publicKey, VAPID_KEYS.privateKey);

app.get('/api/vapidPublicKey', (req, res) => {
  res.json({ publicKey: VAPID_KEYS.publicKey });
});

// primeste un attempt de subscription la notificari de la utilizator (expects { username, subscription })
app.post('/api/subscribe', async (req, res) => {
  const { username, subscription } = req.body || {};
  if (!username || !subscription) return res.status(400).json({ error: 'username and subscription required' });
  try {
    const saved = await addSubscriptionForUser(username, subscription);
    if (!saved) throw new Error('save failed');
    res.json({ ok: true });
  } catch (err) {
    console.error('subscribe failed', err);
    res.status(500).json({ error: 'subscribe failed' });
  }
});

// endpoint unsubscribe la  notification alerts: expects { username, endpoint }
app.post('/api/unsubscribe', async (req, res) => {
  const { username, endpoint } = req.body || {};
  if (!endpoint) return res.status(400).json({ error: 'endpoint required' });
  try {
    const removed = await removeSubscriptionByEndpoint(endpoint);
    res.json({ removed });
  } catch (err) {
    console.error('unsubscribe failed', err);
    res.status(500).json({ error: 'unsubscribe failed' });
  }
});

// Login simplu (fara password checks) - creeaza user daca nu exista
app.post('/api/login', async (req, res) => {
  const { username, password } = req.body;
  if (!username || !password) return res.status(400).json({ error: 'username and password required' });
  if (password.length < 8) return res.status(400).json({ error: 'short_password' });
  try {
    const user = await getUserByName(username);
    if (!user) return res.status(404).json({ error: 'user not found' });
    if (!verifyPassword(password, user.password)) return res.status(401).json({ error: 'incorrect_password' });
    res.json({ user: user.name });
  } catch (err) {
    console.error('login failed', err);
    res.status(500).json({ error: 'login failed' });
  }
});

// endpoint GET de alimente pentru un user
app.get('/api/groceries', async (req, res) => {
  const user = req.query.user;
  if (!user) return res.json([]);
  try {
    const items = await listGroceriesByUser(user);
    res.json(items);
  } catch (err) {
    console.error('list groceries failed', err);
    res.status(500).json([]);
    // eroare din partea serverului
  }
});

// Adauga aliment
app.post('/api/groceries', async (req, res) => {
  const item = req.body;
  const holder = item.holder || req.query.user;
  console.log('POST /api/groceries payload:', item, 'holder:', holder);
  if (!holder) return res.status(400).json({ error: 'holder (user) required' });
  if (!item || !item.name) return res.status(400).json({ error: 'invalid item' });
  try {
    const g = await addGroceryForUser(holder, item);
    console.log('Added grocery id:', g && g.id);
    res.json(g);
  } catch (err) {
    console.error('add grocery failed', err);
    res.status(500).json({ error: 'add failed' });
  }
});

// POST pentru daily expiry check pt notificare
app.post('/api/send-daily-check', async (req, res) => {
  try {
    await runDailyExpiryCheck();
    res.json({ ok: true });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'failed' });
  }
});

async function runDailyExpiryCheck() {
  const users = await getUsersWithExpiringItems(3); // care expira in 3 zile sau mai putin
  for (const u of users) {
    try {
      const subs = await getSubscriptionsByUserName(u.name);
      if (!subs || subs.length === 0) continue;
      const title = 'Fridge Alert';
      const body = `You have ${u.count} item${u.count>1?'s':''} expiring or expired.`;
      const payload = JSON.stringify({ title, body });
      for (const s of subs) {
        try {
          const subscription = JSON.parse(s.sub_json);
          await webpush.sendNotification(subscription, payload);
        } catch (err) {
          console.warn('Push send failed, removing subscription:', s.endpoint, err && err.statusCode);
          await removeSubscriptionByEndpoint(s.endpoint);
        }
      }
    } catch (err) {
      console.error('Failed notify user', u.name, err);
    }
  }
}

//! cron job
// CRON SCHEDULE zilnic ptr ora 9:00
cron.schedule('*/2 * * * *', () => {
  console.log('Running daily expiry check');
  runDailyExpiryCheck().catch(err => console.error('Daily check error', err));
});

// Consuma un aliment
app.put('/api/groceries/:id/consume', async (req, res) => {
  const id = Number(req.params.id);
  try {
    const g = await consumeGrocery(id);
    if (!g) return res.status(404).json({ error: 'not found' });
    res.json(g);
  } catch (err) {
    console.error('consume failed', err);
    res.status(500).json({ error: 'failed' });
  }
});

// Discard aliment -> seteaza cantitatea la 0
app.put('/api/groceries/:id/discard', async (req, res) => {
  const id = Number(req.params.id);
  try {
    const g = await discardGrocery(id);
    if (!g) return res.status(404).json({ error: 'not found' });
    res.json(g);
  } catch (err) {
    console.error('discard failed', err);
    res.status(500).json({ error: 'failed' });
  }
});

// Sterge un singur aliment
app.delete('/api/groceries/:id', async (req, res) => {
  const id = Number(req.params.id);
  try {
    const g = await deleteGrocery(id);
    if (!g) return res.status(404).json({ deleted: 0 });
    res.json({ deleted: 1 });
  } catch (err) {
    console.error('delete failed', err);
    res.status(500).json({ error: 'failed' });
  }
});

// DELETE ALL GROCERIES for a user din meniul de setari
app.delete('/api/groceries', async (req, res) => {
  const user = req.query.user;
  if (!user) return res.status(400).json({ error: 'user required' });
  try {
    const deleted = await deleteAllGroceriesForUser(user);
    res.json({ deleted });
  } catch (err) {
    console.error('delete all failed', err);
    res.status(500).json({ error: 'failed' });
  }
});

// get history ptr user
app.get('/api/history', async (req, res) => {
  const user = req.query.user;
  if (!user) return res.json([]);
  try {
    const hist = await listHistoryByUser(user);
    res.json(hist);
  } catch (err) {
    console.error('list history failed', err);
    res.status(500).json([]);
  }
});

// clear history
app.delete('/api/history', async (req, res) => {
  const user = req.query.user;
  if (!user) return res.status(400).json({ error: 'user required' });
  try {
    const deleted = await clearHistoryForUser(user);
    res.json({ deleted });
  } catch (err) {
    console.error('clear history failed', err);
    res.status(500).json({ error: 'failed' });
  }
});

// simple stats for the fridge
app.get('/api/stats', async (req, res) => {
  const user = req.query.user;
  if (!user) return res.json({ saved: 0, wasted: 0 });
  try {
    const stats = await statsForUser(user);
    res.json(stats);
  } catch (err) {
    console.error('stats failed', err);
    res.status(500).json({ saved: 0, wasted: 0 });
  }
});



app.listen(PORT, () => {
  console.log(`Server listening on http://localhost:${PORT}`);
});
