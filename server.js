'use strict';
const express = require('express');
const crypto = require('crypto');
const path = require('path');
const { Pool } = require('pg');

const PORT = process.env.PORT || 8080;
const DB_URL = process.env.DATABASE_URL;
if (!DB_URL) { console.error('DATABASE_URL is required'); }
const pool = new Pool({
  connectionString: DB_URL,
  ssl: DB_URL && /neon\.tech|sslmode=require/.test(DB_URL) ? { rejectUnauthorized: false } : undefined,
  max: 4, idleTimeoutMillis: 30000
});

/* ---------------------------------------------------------------- goods */
const GOODS = {
  wheat:      { ar: 'قمح',    base: 6,  kind: 'crop' },
  vegetables: { ar: 'خضار',   base: 7,  kind: 'crop' },
  fruit:      { ar: 'فاكهة',  base: 9,  kind: 'crop' },
  milk:       { ar: 'لبن',    base: 8,  kind: 'livestock' },
  eggs:       { ar: 'بيض',    base: 6,  kind: 'livestock' },
  cattle:     { ar: 'مواشي',  base: 26, kind: 'livestock' },
  wool:       { ar: 'صوف',    base: 12, kind: 'livestock' },
  flour:      { ar: 'طحين',   base: 9,  kind: 'processed' },
  bread:      { ar: 'خبز',    base: 8,  kind: 'processed' },
  meat:       { ar: 'لحم',    base: 22, kind: 'processed' },
  fertilizer: { ar: 'سماد',   base: 12, kind: 'imported' },
  feed:       { ar: 'علف',    base: 13, kind: 'imported' },
  clothes:    { ar: 'ملابس',  base: 46, kind: 'imported' },
  tools:      { ar: 'أدوات',  base: 34, kind: 'imported' }
};

/* ------------------------------------------------------------ buildings */
// cycle: seconds of server time per production run
// in:    goods consumed per run
// cost:  coins paid per run (wages, water, upkeep)
// out:   goods produced per run
const BUILDINGS = {
  farm_wheat: { ar: 'مزرعة القمح',   kind: 'farm',     cycle: 45, cost: 3, in: { fertilizer: 1 }, out: { wheat: 6 },  price: 380, enter: true },
  farm_veg:   { ar: 'مزرعة الخضار',  kind: 'farm',     cycle: 45, cost: 3, in: { fertilizer: 1 }, out: { vegetables: 5 }, price: 380, enter: false },
  farm_fruit: { ar: 'بستان الفاكهة', kind: 'farm',     cycle: 55, cost: 4, in: { fertilizer: 1 }, out: { fruit: 4 }, price: 420, enter: false },
  livestock:  { ar: 'مزرعة المواشي', kind: 'farm',     cycle: 60, cost: 5, in: { feed: 2 },       out: { milk: 5, eggs: 8, cattle: 1, wool: 1 }, price: 460, enter: false },
  mill:       { ar: 'الطاحونة',      kind: 'mill',     cycle: 30, cost: 1, in: { wheat: 4 },      out: { flour: 5 },  price: 320, enter: true },
  bakery:     { ar: 'المخبز',        kind: 'bakery',   cycle: 30, cost: 3, in: { flour: 4 },      out: { bread: 8 },  price: 360, enter: true },
  butcher:    { ar: 'الجزارة',       kind: 'butcher',  cycle: 40, cost: 2, in: { cattle: 1 },     out: { meat: 6 },   price: 280, enter: false },
  shop:       { ar: 'الدكان',        kind: 'shop',     cycle: 0,  cost: 0, in: {},                out: {},            price: 550, enter: true }
};

const IMPORTABLE = ['fertilizer', 'feed', 'clothes', 'tools'];
const IMPORT_MARKUP = 1.45;      // palace sells imports above market
const IMPORT_LEAD_SEC = 90;      // caravan travel time

// villager appetite per game hour (units)
const APPETITE = { bread: 26, vegetables: 16, fruit: 10, milk: 12, eggs: 14, meat: 7, clothes: 1.6, tools: 0.6 };
const RETAIL = 1.18, WHOLESALE = 0.86;
const CLOCK_MIN_PER_SEC = 2;     // 1 real second = 2 game minutes (a day = 12 real minutes)
const TICK_MS = 3000;

/* --------------------------------------------------------------- state */
const S = {
  clock: { day: 1, minute: 7 * 60 },
  buildings: {},   // key -> { ownerId, active, stock, progress }
  market: {},      // good -> { price, demand, supply }
  purse: 800,      // village purse (bounded external income)
  lastTick: Date.now(),
  players: new Map() // id -> {id,name,coins,x,z}
};

function freshStock(key) {
  const b = BUILDINGS[key];
  const s = {};
  const seed = {
    farm_wheat: { wheat: 30 }, farm_veg: { vegetables: 24 }, farm_fruit: { fruit: 18 },
    livestock: { milk: 12, eggs: 18, cattle: 4, wool: 6 },
    mill: { wheat: 16, flour: 18 }, bakery: { flour: 16, bread: 26 }, butcher: { cattle: 3, meat: 10 },
    shop: { bread: 22, vegetables: 14, fruit: 8, milk: 10, eggs: 16, meat: 8, clothes: 3, tools: 2 }
  };
  Object.assign(s, seed[key] || {});
  for (const g of Object.keys(b.in)) if (!(g in s)) s[g] = 6;
  return s;
}

async function initDb() {
  await pool.query(`
    CREATE TABLE IF NOT EXISTS players (
      id serial PRIMARY KEY, name text UNIQUE NOT NULL, token text NOT NULL,
      coins numeric(14,2) NOT NULL DEFAULT 600, x real DEFAULT 0, z real DEFAULT 8,
      created_at timestamptz DEFAULT now(), last_seen timestamptz DEFAULT now());
    CREATE TABLE IF NOT EXISTS inventory (
      player_id int REFERENCES players(id) ON DELETE CASCADE, good text, qty numeric(14,2) NOT NULL DEFAULT 0,
      PRIMARY KEY (player_id, good));
    CREATE TABLE IF NOT EXISTS buildings (
      key text PRIMARY KEY, owner_id int, active boolean NOT NULL DEFAULT false,
      stock jsonb NOT NULL DEFAULT '{}', progress real NOT NULL DEFAULT 0);
    CREATE TABLE IF NOT EXISTS market (
      good text PRIMARY KEY, price numeric(14,3) NOT NULL, demand real NOT NULL DEFAULT 0, supply real NOT NULL DEFAULT 0);
    CREATE TABLE IF NOT EXISTS orders (
      id serial PRIMARY KEY, building text, good text, qty numeric, price numeric, status text DEFAULT 'open',
      created_at timestamptz DEFAULT now(), filled_at timestamptz);
    CREATE TABLE IF NOT EXISTS shipments (
      id serial PRIMARY KEY, player_id int, good text, qty numeric, cost numeric,
      ordered_at timestamptz DEFAULT now(), arrives_at timestamptz, status text DEFAULT 'transit');
    CREATE TABLE IF NOT EXISTS ledger (
      id serial PRIMARY KEY, player_id int, kind text, good text, qty numeric, amount numeric, note text, ts timestamptz DEFAULT now());
    CREATE TABLE IF NOT EXISTS world (
      id int PRIMARY KEY, day int NOT NULL DEFAULT 1, minute int NOT NULL DEFAULT 420,
      purse numeric(14,2) NOT NULL DEFAULT 800, last_tick timestamptz DEFAULT now());
  `);
  for (const g of Object.keys(GOODS)) {
    await pool.query('INSERT INTO market(good,price) VALUES($1,$2) ON CONFLICT (good) DO NOTHING', [g, GOODS[g].base]);
  }
  for (const k of Object.keys(BUILDINGS)) {
    await pool.query('INSERT INTO buildings(key,stock) VALUES($1,$2) ON CONFLICT (key) DO NOTHING', [k, JSON.stringify(freshStock(k))]);
  }
  await pool.query('INSERT INTO world(id) VALUES(1) ON CONFLICT (id) DO NOTHING');
  // load
  const m = await pool.query('SELECT * FROM market');
  for (const r of m.rows) S.market[r.good] = { price: +r.price, demand: +r.demand, supply: +r.supply };
  const b = await pool.query('SELECT * FROM buildings');
  for (const r of b.rows) S.buildings[r.key] = { ownerId: r.owner_id, active: r.active, stock: r.stock || {}, progress: +r.progress };
  const w = await pool.query('SELECT * FROM world WHERE id=1');
  if (w.rows[0]) { S.clock.day = w.rows[0].day; S.clock.minute = w.rows[0].minute; S.purse = +w.rows[0].purse; S.lastTick = new Date(w.rows[0].last_tick).getTime(); }
  const p = await pool.query('SELECT * FROM players');
  for (const r of p.rows) S.players.set(r.id, { id: r.id, name: r.name, coins: +r.coins, x: r.x, z: r.z });
}

/* ------------------------------------------------------------ economy */
function price(g) { return (S.market[g] && S.market[g].price) || GOODS[g].base; }
function ask(g) { return +(price(g) * RETAIL).toFixed(2); }
function bid(g) { return +(price(g) * WHOLESALE).toFixed(2); }
function clamp(v, a, b) { return Math.max(a, Math.min(b, v)); }

function addStock(key, good, qty) {
  const b = S.buildings[key]; if (!b) return;
  b.stock[good] = +((b.stock[good] || 0) + qty).toFixed(2);
  if (b.stock[good] < 0) b.stock[good] = 0;
}

async function payVillage(coins) { S.purse += coins; }
function takeVillage(coins) { if (S.purse < coins) return false; S.purse -= coins; return true; }

async function logLedger(playerId, kind, good, qty, amount, note) {
  await pool.query('INSERT INTO ledger(player_id,kind,good,qty,amount,note) VALUES($1,$2,$3,$4,$5,$6)', [playerId, kind, good, qty, amount, note || null]);
}

// production for one building over `dt` seconds
function produce(key, dt) {
  const b = S.buildings[key], def = BUILDINGS[key];
  if (!def.cycle || !b.active) return;
  b.progress += dt;
  let runs = 0;
  while (b.progress >= def.cycle && runs < 12) {
    // inputs must exist in this building's stock
    let ok = true;
    for (const [g, q] of Object.entries(def.in)) if ((b.stock[g] || 0) < q) ok = false;
    // owner must be able to pay the run cost
    const owner = b.ownerId ? S.players.get(b.ownerId) : null;
    if (owner && owner.coins < def.cost) ok = false;
    if (!ok) { b.progress = def.cycle; break; } // stalled: keep progress at the gate
    for (const [g, q] of Object.entries(def.in)) addStock(key, g, -q);
    if (owner) owner.coins = +(owner.coins - def.cost).toFixed(2);
    for (const [g, q] of Object.entries(def.out)) addStock(key, g, q);
    if (S.market[Object.keys(def.out)[0]]) S.market[Object.keys(def.out)[0]].supply += 1;
    b.progress -= def.cycle;
    runs++;
  }
}

// villagers place orders at the shop; filled from stock at retail
function villagerDemand(dtHours) {
  const shop = S.buildings.shop;
  for (const [g, rate] of Object.entries(APPETITE)) {
    S.market[g].demand = S.market[g].demand * 0.98 + rate * dtHours * 0.9;
    if (Math.random() > rate * dtHours * 0.9) continue;
    const qty = 1 + Math.floor(Math.random() * 3);
    const p = ask(g);
    if ((shop.stock[g] || 0) >= qty) {
      addStock('shop', g, -qty);
      const owner = shop.ownerId ? S.players.get(shop.ownerId) : null;
      if (owner) owner.coins = +(owner.coins + p * qty).toFixed(2); // villagers bring outside money in
      pool.query('INSERT INTO orders(building,good,qty,price,status,filled_at) VALUES($1,$2,$3,$4,$5,now())',
        ['shop', g, qty, p, 'filled']).catch(() => {});
    } else {
      pool.query('INSERT INTO orders(building,good,qty,price,status) VALUES($1,$2,$3,$4,$5)',
        ['shop', g, qty, p, 'open']).catch(() => {});
    }
  }
}

// the village keeps its own supply chain running while nobody plays:
// shops restock from producers, mills and bakeries buy their inputs, and a caravan
// brings the imported inputs (fertiliser, feed) that the city cannot make itself.
const CHAIN = [
  ['shop', 'bread', 'bakery', 12], ['shop', 'vegetables', 'farm_veg', 8], ['shop', 'fruit', 'farm_fruit', 6],
  ['shop', 'milk', 'livestock', 6], ['shop', 'eggs', 'livestock', 8], ['shop', 'meat', 'butcher', 4],
  ['bakery', 'flour', 'mill', 10], ['mill', 'wheat', 'farm_wheat', 10], ['butcher', 'cattle', 'livestock', 2]
];
function villageTrade(dtHours) {
  const scale = Math.min(3, Math.max(0.4, dtHours * 8));
  for (const [buyerKey, good, sellerKey, target] of CHAIN) {
    const b = S.buildings[buyerKey], sel = S.buildings[sellerKey];
    const have = b.stock[good] || 0;
    if (have >= target) continue;
    const qty = Math.floor(Math.min(target - have, 8 * scale, sel.stock[good] || 0));
    if (qty < 1) continue;
    const total = bid(good) * qty;
    const sellerOwner = sel.ownerId ? S.players.get(sel.ownerId) : null;
    if (sellerOwner) {
      if (S.purse < total) continue;
      S.purse -= total;
      sellerOwner.coins = +(sellerOwner.coins + total).toFixed(2);
    }
    addStock(sellerKey, good, -qty);
    addStock(buyerKey, good, qty);
    S.market[good].demand += qty * 0.25;
  }
  // village caravan for imported farm inputs
  if (Math.random() < dtHours * 4) {
    for (const [g, keys] of [['fertilizer', ['farm_wheat', 'farm_veg', 'farm_fruit']], ['feed', ['livestock']]]) {
      const cost = price(g) * IMPORT_MARKUP * 3;
      if (S.purse > cost * 3) {
        S.purse -= cost;
        for (const k of keys) addStock(k, g, 3);
      }
    }
  }
}

function repricing(dtHours) {
  for (const g of Object.keys(GOODS)) {
    const m = S.market[g];
    const d = Math.max(m.demand, 0.05);
    const s = Math.max(m.supply, 0.05);
    const target = GOODS[g].base * clamp(Math.pow(d / s, 0.55), 0.55, 2.1);
    m.price = +(m.price + (target - m.price) * clamp(dtHours * 1.2, 0, 0.5)).toFixed(3);
    m.demand *= 0.995; m.supply *= 0.99;
  }
}

async function tick() {
  const now = Date.now();
  let dt = (now - S.lastTick) / 1000;
  S.lastTick = now;
  if (dt < 0) dt = 0;
  const capped = Math.min(dt, 3600); // catch up at most 1h of sim after sleep
  S.clock.minute += capped * CLOCK_MIN_PER_SEC / 60;
  while (S.clock.minute >= 1440) { S.clock.minute -= 1440; S.clock.day++; }
  const dtHours = capped * CLOCK_MIN_PER_SEC / 3600;
  for (const k of Object.keys(BUILDINGS)) produce(k, capped);
  villagerDemand(dtHours);
  villageTrade(dtHours);
  repricing(dtHours);
  // village income (the outside world pays wages) - bounded faucet
  S.purse = Math.min(S.purse + 7 * (capped / 60), 2200);
  // shipments
  const arrived = await pool.query("UPDATE shipments SET status='delivered' WHERE status='transit' AND arrives_at <= now() RETURNING *");
  for (const r of arrived.rows) {
    const p = S.players.get(r.player_id);
    if (p) await pool.query('INSERT INTO inventory(player_id,good,qty) VALUES($1,$2,$3) ON CONFLICT (player_id,good) DO UPDATE SET qty = inventory.qty + $3', [r.player_id, r.good, r.qty]);
  }
  await flush();
}

async function flush() {
  try {
    await pool.query('UPDATE world SET day=$1,minute=$2,purse=$3,last_tick=now() WHERE id=1', [S.clock.day, Math.floor(S.clock.minute), S.purse.toFixed(2)]);
    for (const [k, b] of Object.entries(S.buildings)) {
      await pool.query('UPDATE buildings SET owner_id=$2,active=$3,stock=$4,progress=$5 WHERE key=$1',
        [k, b.ownerId, b.active, JSON.stringify(b.stock), b.progress]);
    }
    for (const [g, m] of Object.entries(S.market)) {
      await pool.query('UPDATE market SET price=$2,demand=$3,supply=$4 WHERE good=$1', [g, m.price, m.demand, m.supply]);
    }
    for (const p of S.players.values()) {
      await pool.query('UPDATE players SET coins=$2,x=$3,z=$4,last_seen=now() WHERE id=$1', [p.id, p.coins, p.x, p.z]);
    }
  } catch (e) { console.error('flush failed', e.message); }
}

/* ---------------------------------------------------------------- http */
const app = express();
app.use(express.json({ limit: '64kb' }));
app.use(express.static(path.join(__dirname, 'public'), { maxAge: 0, etag: false, lastModified: false, setHeaders: (res) => res.setHeader('Cache-Control', 'no-store') }));

const TOKENS = new Map(); // token -> player id
function auth(req, res, next) {
  const t = (req.body && req.body.token) || req.query.token;
  if (!t) return res.status(401).json({ error: 'no token' });
  const id = TOKENS.get(t);
  const p = id && S.players.get(id);
  if (!p) return res.status(401).json({ error: 'bad token' });
  req.player = p; next();
}

app.post('/api/login', async (req, res) => {
  const name = String((req.body && req.body.name) || '').trim().slice(0, 20);
  if (name.length < 2) return res.status(400).json({ error: 'الاسم قصير' });
  let r = await pool.query('SELECT * FROM players WHERE lower(name)=lower($1)', [name]);
  let row;
  if (r.rows.length) {
    row = r.rows[0];
    if (!S.players.has(row.id)) S.players.set(row.id, { id: row.id, name: row.name, coins: +row.coins, x: row.x, z: row.z });
  } else {
    r = await pool.query('INSERT INTO players(name,token) VALUES($1,$2) RETURNING *', [name, crypto.randomBytes(16).toString('hex')]);
    row = r.rows[0];
    S.players.set(row.id, { id: row.id, name: row.name, coins: +row.coins, x: row.x, z: row.z });
  }
  TOKENS.set(row.token, row.id);
  res.json({ token: row.token, player: { id: row.id, name: row.name, coins: +row.coins } });
});

app.get('/api/state', auth, async (req, res) => {
  const p = req.player;
  const inv = await pool.query('SELECT good,qty FROM inventory WHERE player_id=$1 AND qty > 0', [p.id]);
  const orders = await pool.query("SELECT id,building,good,qty,price,status,created_at FROM orders WHERE status='open' ORDER BY id DESC LIMIT 20");
  const ship = await pool.query("SELECT id,good,qty,cost,arrives_at,status FROM shipments WHERE player_id=$1 AND status='transit' ORDER BY id", [p.id]);
  res.json({
    player: { id: p.id, name: p.name, coins: p.coins, x: p.x, z: p.z },
    inventory: Object.fromEntries(inv.rows.map(r => [r.good, +r.qty])),
    buildings: S.buildings, market: S.market, clock: { day: S.clock.day, minute: S.clock.minute },
    purse: Math.round(S.purse), orders: orders.rows, shipments: ship.rows, now: Date.now(),
    goods: GOODS, buildingDefs: BUILDINGS, appetite: APPETITE
  });
});

app.post('/api/pos', auth, (req, res) => {
  const { x, z } = req.body;
  if (typeof x === 'number' && typeof z === 'number') { req.player.x = x; req.player.z = z; }
  res.json({ ok: true });
});

app.post('/api/buy', auth, async (req, res) => {
  const p = req.player, { building, good } = req.body;
  const qty = Math.max(1, Math.min(50, Math.floor(+req.body.qty || 0)));
  if (!BUILDINGS[building] || !GOODS[good]) return res.status(400).json({ error: 'bad request' });
  const b = S.buildings[building];
  const have = b.stock[good] || 0;
  if (have < qty) return res.status(400).json({ error: 'المخزون مش كفاية', have });
  const total = +(ask(good) * qty).toFixed(2);
  if (p.coins < total) return res.status(400).json({ error: 'فلوسك مش كفاية' });
  const owner = b.ownerId ? S.players.get(b.ownerId) : null;
  p.coins = +(p.coins - total).toFixed(2);
  if (owner && owner.id !== p.id) owner.coins = +(owner.coins + total).toFixed(2);
  else if (!owner) await payVillage(total);
  addStock(building, good, -qty);
  await pool.query('INSERT INTO inventory(player_id,good,qty) VALUES($1,$2,$3) ON CONFLICT (player_id,good) DO UPDATE SET qty = inventory.qty + $3', [p.id, good, qty]);
  await logLedger(p.id, 'buy', good, qty, -total, building);
  res.json({ ok: true, coins: p.coins, spent: total });
});

app.post('/api/sell', auth, async (req, res) => {
  const p = req.player, { building, good } = req.body;
  const qty = Math.max(1, Math.min(50, Math.floor(+req.body.qty || 0)));
  if (!BUILDINGS[building] || !GOODS[good]) return res.status(400).json({ error: 'bad request' });
  const inv = await pool.query('SELECT qty FROM inventory WHERE player_id=$1 AND good=$2', [p.id, good]);
  const have = inv.rows.length ? +inv.rows[0].qty : 0;
  if (have < qty) return res.status(400).json({ error: 'مش معاك الكمية دي' });
  const total = +(bid(good) * qty).toFixed(2);
  const b = S.buildings[building];
  const owner = b.ownerId ? S.players.get(b.ownerId) : null;
  let paid = total;
  if (!owner) { if (!takeVillage(total)) return res.status(400).json({ error: 'صندوق المدينة مش قادر يدفع' }); }
  else if (owner.id === p.id) { paid = 0; }
  else if (owner.coins < total) return res.status(400).json({ error: 'صاحب المكان مش قادر يدفع' });
  else owner.coins = +(owner.coins - total).toFixed(2);
  p.coins = +(p.coins + paid).toFixed(2);
  await pool.query('UPDATE inventory SET qty = qty - $3 WHERE player_id=$1 AND good=$2', [p.id, good, qty]);
  addStock(building, good, qty);
  await logLedger(p.id, 'sell', good, qty, paid, building);
  res.json({ ok: true, coins: p.coins, earned: paid });
});

app.post('/api/own', auth, async (req, res) => {
  const p = req.player, { building } = req.body;
  const def = BUILDINGS[building]; if (!def) return res.status(400).json({ error: 'bad request' });
  const b = S.buildings[building];
  if (b.ownerId) return res.status(400).json({ error: 'المكان مش للبيع' });
  if (p.coins < def.price) return res.status(400).json({ error: 'فلوسك مش كفاية' });
  p.coins = +(p.coins - def.price).toFixed(2);
  await payVillage(def.price);
  b.ownerId = p.id; b.active = true;
  await logLedger(p.id, 'own', null, 0, -def.price, building);
  res.json({ ok: true, coins: p.coins });
});

app.post('/api/toggle', auth, (req, res) => {
  const p = req.player, { building } = req.body;
  const b = S.buildings[building];
  if (!b || b.ownerId !== p.id) return res.status(403).json({ error: 'مش مكانك' });
  b.active = !b.active;
  res.json({ ok: true, active: b.active });
});

app.post('/api/import', auth, async (req, res) => {
  const p = req.player, { good } = req.body;
  const qty = Math.max(1, Math.min(20, Math.floor(+req.body.qty || 0)));
  if (!IMPORTABLE.includes(good)) return res.status(400).json({ error: 'السلعة دي مش بتستورد' });
  const unit = +(price(good) * IMPORT_MARKUP).toFixed(2);
  const customs = +(unit * qty * 0.08).toFixed(2);
  const total = +(unit * qty + customs).toFixed(2);
  if (p.coins < total) return res.status(400).json({ error: 'فلوسك مش كفاية' });
  p.coins = +(p.coins - total).toFixed(2);
  await payVillage(total);
  const r = await pool.query("INSERT INTO shipments(player_id,good,qty,cost,arrives_at) VALUES($1,$2,$3,$4, now() + ($5 || ' seconds')::interval) RETURNING id, arrives_at",
    [p.id, good, qty, total, IMPORT_LEAD_SEC]);
  await logLedger(p.id, 'import', good, qty, -total, 'caravan');
  res.json({ ok: true, coins: p.coins, shipment: r.rows[0], total });
});

app.get('/api/health', (req, res) => res.json({ ok: true, day: S.clock.day, minute: Math.floor(S.clock.minute), purse: Math.round(S.purse) }));

/* ---------------------------------------------------------------- boot */
initDb().then(() => {
  app.listen(PORT, () => console.log('small-city on ' + PORT));
  setInterval(() => { tick().catch(e => console.error('tick', e.message)); }, TICK_MS);
}).catch(e => { console.error('db init failed', e); process.exit(1); });
