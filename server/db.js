import path from 'path';
import { fileURLToPath } from 'url';
import { Sequelize, DataTypes, QueryTypes } from 'sequelize';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const DB_PATH = path.join(__dirname, 'data.db');

export const sequelize = new Sequelize({
  dialect: 'sqlite',
  storage: DB_PATH,
  logging: false,
});

const User = sequelize.define('User', {
  id: { type: DataTypes.INTEGER, primaryKey: true, autoIncrement: true },
  name: { type: DataTypes.STRING, allowNull: false, unique: true },
  password: { type: DataTypes.STRING, allowNull: false, defaultValue: '' }
}, { tableName: 'users', timestamps: false });

const Grocery = sequelize.define('Grocery', {
  id: { type: DataTypes.INTEGER, primaryKey: true, autoIncrement: true },
  user_id: { type: DataTypes.INTEGER, allowNull: false },
  name: { type: DataTypes.STRING, allowNull: false },
  description: { type: DataTypes.TEXT, allowNull: true },
  qty: { type: DataTypes.INTEGER, allowNull: false, defaultValue: 1 },
  initial_qty: { type: DataTypes.INTEGER, allowNull: false, defaultValue: 1 },
  exp: { type: DataTypes.STRING, allowNull: true },
  created_at: { type: DataTypes.STRING, allowNull: false, defaultValue: sequelize.literal("datetime('now')") }
}, { tableName: 'groceries', timestamps: false });

const History = sequelize.define('History', {
  id: { type: DataTypes.INTEGER, primaryKey: true, autoIncrement: true },
  user_id: { type: DataTypes.INTEGER, allowNull: false },
  action: { type: DataTypes.STRING, allowNull: false },
  name: { type: DataTypes.STRING, allowNull: true },
  qty: { type: DataTypes.INTEGER, allowNull: true },
  date: { type: DataTypes.STRING, allowNull: false, defaultValue: sequelize.literal("date('now')") },
  created_at: { type: DataTypes.STRING, allowNull: false, defaultValue: sequelize.literal("datetime('now')") }
}, { tableName: 'history', timestamps: false });

const Subscription = sequelize.define('Subscription', {
  id: { type: DataTypes.INTEGER, primaryKey: true, autoIncrement: true },
  user_id: { type: DataTypes.INTEGER, allowNull: false },
  endpoint: { type: DataTypes.TEXT, allowNull: false, unique: true },
  p256dh: { type: DataTypes.TEXT },
  auth: { type: DataTypes.TEXT },
  sub_json: { type: DataTypes.TEXT, allowNull: false },
  created_at: { type: DataTypes.STRING, allowNull: false, defaultValue: sequelize.literal("datetime('now')") }
}, { tableName: 'subscriptions', timestamps: false });

User.hasMany(Grocery, { foreignKey: 'user_id' });
Grocery.belongsTo(User, { foreignKey: 'user_id' });
User.hasMany(History, { foreignKey: 'user_id' });
History.belongsTo(User, { foreignKey: 'user_id' });
User.hasMany(Subscription, { foreignKey: 'user_id' });
Subscription.belongsTo(User, { foreignKey: 'user_id' });

//daca lipseste parola in tabela users, o adaugam
//pentru ca restrictia de unicitate asupra parolei am adaugat o mai tarziu
const userTableInfo = await sequelize.query("PRAGMA table_info(users)", { type: QueryTypes.SELECT });
const hasPassword = Array.isArray(userTableInfo) && userTableInfo.some(col => col.name === 'password');
if (!hasPassword) {
  await sequelize.query("ALTER TABLE users ADD COLUMN password TEXT DEFAULT '';");
}
await sequelize.sync();

// findOrCreate pe 2 useri default si setare parola hardcoded
const [andreea, createdA] = await User.findOrCreate({ where: { name: 'andreea' }, defaults: { password: 'REDACTED' } });
if (!createdA && andreea.password !== 'REDACTED') {
  andreea.password = 'REDACTED';
  await andreea.save();
}
const [isabelle, createdI] = await User.findOrCreate({ where: { name: 'isabelle' }, defaults: { password: 'REDACTED' } });
if (!createdI && isabelle.password !== 'REDACTED') {
  isabelle.password = 'REDACTED';
  await isabelle.save();
}

//daca userul exista, ii da fetch la informatiile salvate,
//daca nu, il creeaza
export async function findOrCreateUser(name) {
  const [user] = await User.findOrCreate({ where: { name } });
  return { id: user.id, name: user.name };
}

export async function getUserByName(name) {
  const user = await User.findOne({ where: { name } });
  if (!user) return null;
  return { id: user.id, name: user.name, password: user.password };
}

export async function listGroceriesByUser(userName) {
  const user = await User.findOne({ where: { name: userName } });
  if (!user) return [];
  const rows = await Grocery.findAll({ where: { user_id: user.id }, order: [['created_at', 'DESC']], include: [{ model: User, attributes: ['name'] }] });
  return rows.map(r => ({ id: r.id, name: r.name, description: r.description, qty: r.qty, initialQty: r.initial_qty, exp: r.exp, created_at: r.created_at, user_id: r.user_id, holder: r.User ? r.User.name : userName }));
}

export async function addGroceryForUser(userName, item) {
  const [user] = await User.findOrCreate({ where: { name: userName } });
  const g = await Grocery.create({ user_id: user.id, name: item.name, description: item.description || '', qty: item.qty || 1, initial_qty: item.initialQty || item.qty || 1, exp: item.exp || null });
  await History.create({ user_id: user.id, action: 'add', name: g.name, qty: g.qty, date: new Date().toLocaleDateString('en-GB') });
  const fresh = await Grocery.findByPk(g.id, { include: [{ model: User, attributes: ['name'] }] });
  return { id: fresh.id, name: fresh.name, description: fresh.description, qty: fresh.qty, initialQty: fresh.initial_qty, exp: fresh.exp, created_at: fresh.created_at, user_id: fresh.user_id, holder: fresh.User ? fresh.User.name : userName };
}

//logheaza si istoricul de consum!
export async function consumeGrocery(id) {
  const g = await Grocery.findByPk(id);
  if (!g) return null;
  if (g.qty > 0) { g.qty = g.qty - 1; await g.save(); }
  await History.create({ user_id: g.user_id, action: 'consumed', name: g.name, qty: 1, date: new Date().toLocaleDateString('en-GB') });
  const fresh = await Grocery.findByPk(id, { include: [{ model: User, attributes: ['name'] }] });
  return { id: fresh.id, name: fresh.name, description: fresh.description, qty: fresh.qty, initialQty: fresh.initial_qty, exp: fresh.exp, created_at: fresh.created_at, user_id: fresh.user_id, holder: fresh.User ? fresh.User.name : null };
}

export async function discardGrocery(id) {
  const g = await Grocery.findByPk(id);
  if (!g) return null;
  const discarded = g.qty || 0;
  g.qty = 0; await g.save();
  await History.create({ user_id: g.user_id, action: 'wasted', name: g.name, qty: discarded, date: new Date().toLocaleDateString('en-GB') });
  const fresh = await Grocery.findByPk(id, { include: [{ model: User, attributes: ['name'] }] });
  return { id: fresh.id, name: fresh.name, description: fresh.description, qty: fresh.qty, initialQty: fresh.initial_qty, exp: fresh.exp, created_at: fresh.created_at, user_id: fresh.user_id, holder: fresh.User ? fresh.User.name : null };
}

export async function deleteGrocery(id) {
  const g = await Grocery.findByPk(id);
  if (!g) return null;
  await g.destroy();
  await History.create({ user_id: g.user_id, action: 'delete', name: g.name, qty: g.qty, date: new Date().toLocaleDateString('en-GB') });
  return { id: g.id, name: g.name, description: g.description, qty: g.qty, initialQty: g.initial_qty, exp: g.exp, created_at: g.created_at, user_id: g.user_id };
}

export async function deleteAllGroceriesForUser(userName) {
  const user = await User.findOne({ where: { name: userName } });
  if (!user) return 0;
  const before = await Grocery.count({ where: { user_id: user.id } });
  await Grocery.destroy({ where: { user_id: user.id } });
  return before;
}

export async function listHistoryByUser(userName) {
  const user = await User.findOne({ where: { name: userName } });
  if (!user) return [];
  const rows = await History.findAll({ where: { user_id: user.id }, order: [['created_at', 'DESC']], include: [{ model: User, attributes: ['name'] }] });
  return rows.map(r => ({ id: r.id, action: r.action, name: r.name, qty: r.qty, date: r.date, created_at: r.created_at, holder: r.User ? r.User.name : userName }));
}

export async function clearHistoryForUser(userName) {
  const user = await User.findOne({ where: { name: userName } });
  if (!user) return 0;
  const before = await History.count({ where: { user_id: user.id } });
  await History.destroy({ where: { user_id: user.id } });
  return before;
}

export async function statsForUser(userName) {
  const user = await User.findOne({ where: { name: userName } });
  if (!user) return { saved: 0, wasted: 0 };
  const saved = await History.count({ where: { user_id: user.id, action: 'consumed' } });
  // insumeaza direct din baza de date cantitatea irosita
  const wastedRow = await History.findOne({ where: { user_id: user.id, action: 'wasted' }, attributes: [[sequelize.fn('SUM', sequelize.col('qty')), 's']] });
  const wasted = (wastedRow && wastedRow.get('s')) || 0;
  return { saved, wasted };
}

export async function addSubscriptionForUser(userName, subscription) {
  const [user] = await User.findOrCreate({ where: { name: userName } });
  const endpoint = subscription.endpoint;
  const p256dh = subscription.keys && subscription.keys.p256dh;
  const auth = subscription.keys && subscription.keys.auth;
  const subJson = JSON.stringify(subscription);
  try {
    const [sub, created] = await Subscription.upsert({ user_id: user.id, endpoint, p256dh, auth, sub_json: subJson }, { returning: true });
    return { id: sub.id, endpoint };
  } catch (err) {
    console.error('Failed to save subscription', err);
    return null;
  }
}

export async function getSubscriptionsByUserName(userName) {
  const user = await User.findOne({ where: { name: userName } });
  if (!user) return [];
  const rows = await Subscription.findAll({ where: { user_id: user.id } });
  return rows.map(r => ({ id: r.id, endpoint: r.endpoint, p256dh: r.p256dh, auth: r.auth, sub_json: r.sub_json }));
}

export async function removeSubscriptionByEndpoint(endpoint) {
  const info = await Subscription.destroy({ where: { endpoint } });
  return info;
}

//raw SQL pentru a gasi userii care au alimente ce expira in 3 zile
export async function getUsersWithExpiringItems(days = 3) {
  const sql = `SELECT u.id as user_id, u.name as name, COUNT(*) as count
    FROM groceries g JOIN users u ON g.user_id = u.id
    WHERE g.qty > 0 AND (julianday(g.exp) - julianday(date('now'))) <= :days
    GROUP BY u.id HAVING count > 0`;
  const rows = await sequelize.query(sql, { replacements: { days }, type: QueryTypes.SELECT });
  return rows;
}
