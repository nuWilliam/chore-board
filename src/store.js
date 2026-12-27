// Everything the house saves lives in one D1 database. The tables are created on first use, so
// a new deployment needs no migration step.

const SCHEMA = [
  'CREATE TABLE IF NOT EXISTS config (id INTEGER PRIMARY KEY CHECK (id = 1), json TEXT NOT NULL, updated_at TEXT NOT NULL)',
  // One row per job that is not open. `slot` is the person the schedule gave the job to, `day` the
  // house date it was marked on. state: done (adults), waiting or star (the boys).
  'CREATE TABLE IF NOT EXISTS checks (period TEXT NOT NULL, chore_id TEXT NOT NULL, slot TEXT NOT NULL, state TEXT NOT NULL, day TEXT NOT NULL, at TEXT NOT NULL, PRIMARY KEY (period, chore_id, slot))',
  // moves: JSON list of { id, slot, period, to }. credits: what the asker owes the other adult
  // once accepted (negative when the other adult owes the asker).
  'CREATE TABLE IF NOT EXISTS trades (id INTEGER PRIMARY KEY AUTOINCREMENT, kind TEXT NOT NULL, asker TEXT NOT NULL, other TEXT NOT NULL, week TEXT NOT NULL, moves TEXT NOT NULL, credits INTEGER NOT NULL, note TEXT NOT NULL, state TEXT NOT NULL, created_at TEXT NOT NULL)',
  'CREATE TABLE IF NOT EXISTS ledger (id INTEGER PRIMARY KEY AUTOINCREMENT, at TEXT NOT NULL, debtor TEXT NOT NULL, creditor TEXT NOT NULL, credits INTEGER NOT NULL, note TEXT NOT NULL, trade_id INTEGER)',
  'CREATE TABLE IF NOT EXISTS kv (key TEXT PRIMARY KEY, value TEXT NOT NULL)',
  // One row per phone that asked for alerts.
  'CREATE TABLE IF NOT EXISTS push_subs (endpoint TEXT PRIMARY KEY, person TEXT NOT NULL, p256dh TEXT NOT NULL, auth TEXT NOT NULL, created_at TEXT NOT NULL)',
  'CREATE TABLE IF NOT EXISTS probes (id INTEGER PRIMARY KEY AUTOINCREMENT, at TEXT NOT NULL, ua TEXT NOT NULL, json TEXT NOT NULL)'
];

let schemaReady = null;

export function ready(db) {
  if (!schemaReady) {
    schemaReady = db.batch(SCHEMA.map((sql) => db.prepare(sql))).catch((error) => {
      schemaReady = null;
      throw error;
    });
  }
  return schemaReady;
}

async function all(statement) {
  return (await statement.all()).results;
}

// The chore file that ships with the board is the starting point. Until someone saves Settings,
// the board follows that file, so an update to it shows up by itself. After a save, Settings is
// the source of truth and the file is only used again if a grown-up resets to it.
export async function loadConfig(db, seed) {
  const row = await db.prepare('SELECT json FROM config WHERE id = 1').first();
  const fresh = JSON.stringify(seed);
  if (row && row.json === fresh) return seed;
  if (row && (await getValue(db, 'config_source', 'settings')) !== 'file') return JSON.parse(row.json);
  await followFile(db, seed, new Date().toISOString());
  return seed;
}

export async function followFile(db, seed, at) {
  await writeConfig(db, seed, at);
  await setValue(db, 'config_source', 'file');
}

export async function saveConfig(db, config, at) {
  await writeConfig(db, config, at);
  await setValue(db, 'config_source', 'settings');
}

function writeConfig(db, config, at) {
  return db.prepare('INSERT INTO config (id, json, updated_at) VALUES (1, ?1, ?2) ON CONFLICT (id) DO UPDATE SET json = ?1, updated_at = ?2')
    .bind(JSON.stringify(config), at).run();
}

export function checksBetween(db, from, to) {
  return all(db.prepare('SELECT period, chore_id, slot, state, day FROM checks WHERE period >= ?1 AND period <= ?2').bind(from, to));
}

// items: [{ id, slot, period, state }]. 'open' removes the row.
export function setChecks(db, items, day, at) {
  return db.batch(items.map((item) => (item.state === 'open'
    ? db.prepare('DELETE FROM checks WHERE period = ?1 AND chore_id = ?2 AND slot = ?3').bind(item.period, item.id, item.slot)
    : db.prepare('INSERT INTO checks (period, chore_id, slot, state, day, at) VALUES (?1, ?2, ?3, ?4, ?5, ?6) ON CONFLICT (period, chore_id, slot) DO UPDATE SET state = ?4, day = ?5, at = ?6')
      .bind(item.period, item.id, item.slot, item.state, day, at))));
}

// The last day each of the given chores was done, as { choreId: date }.
export async function lastDone(db, ids) {
  if (!ids.length) return {};
  const marks = ids.map((_, n) => '?' + (n + 1)).join(', ');
  const rows = await all(db.prepare('SELECT chore_id, MAX(period) AS last FROM checks WHERE state = \'done\' AND chore_id IN (' + marks + ') GROUP BY chore_id').bind(...ids));
  const last = {};
  rows.forEach((row) => { last[row.chore_id] = row.last; });
  return last;
}

export async function getValue(db, key, fallback) {
  const row = await db.prepare('SELECT value FROM kv WHERE key = ?1').bind(key).first();
  return row ? JSON.parse(row.value) : fallback;
}

export function setValue(db, key, value) {
  return db.prepare('INSERT INTO kv (key, value) VALUES (?1, ?2) ON CONFLICT (key) DO UPDATE SET value = ?2').bind(key, JSON.stringify(value)).run();
}

export async function starsSince(db, at) {
  const row = await db.prepare('SELECT COUNT(*) AS n FROM checks WHERE state = \'star\' AND at > ?1').bind(at).first();
  return row.n;
}

function readTrade(row) {
  return Object.assign({}, row, { moves: JSON.parse(row.moves) });
}

export async function tradesInWeek(db, week) {
  const rows = await all(db.prepare('SELECT * FROM trades WHERE week = ?1 AND state IN (\'pending\', \'accepted\') ORDER BY id').bind(week));
  return rows.map(readTrade);
}

export async function getTrade(db, id) {
  const row = await db.prepare('SELECT * FROM trades WHERE id = ?1').bind(id).first();
  return row ? readTrade(row) : null;
}

export function addTrade(db, trade, at) {
  return db.prepare('INSERT INTO trades (kind, asker, other, week, moves, credits, note, state, created_at) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, \'pending\', ?8)')
    .bind(trade.kind, trade.asker, trade.other, trade.week, JSON.stringify(trade.moves), trade.credits, trade.note, at).run();
}

// Accepting a trade and writing its ledger line happen together, as do undoing and erasing it.
export function settleTrade(db, trade, state, entry, at) {
  const steps = [db.prepare('UPDATE trades SET state = ?2 WHERE id = ?1').bind(trade.id, state)];
  if (entry) {
    steps.push(db.prepare('INSERT INTO ledger (at, debtor, creditor, credits, note, trade_id) VALUES (?1, ?2, ?3, ?4, ?5, ?6)')
      .bind(at, entry.debtor, entry.creditor, entry.credits, trade.note, trade.id));
  } else if (state === 'undone') {
    steps.push(db.prepare('DELETE FROM ledger WHERE trade_id = ?1').bind(trade.id));
  }
  return db.batch(steps);
}

export function ledgerEntries(db) {
  return all(db.prepare('SELECT at, debtor, creditor, credits, note FROM ledger ORDER BY id DESC LIMIT 30'));
}

// Total credits per direction, as [{ debtor, creditor, credits }].
export function ledgerTotals(db) {
  return all(db.prepare('SELECT debtor, creditor, SUM(credits) AS credits FROM ledger GROUP BY debtor, creditor'));
}

export function addLedgerEntry(db, entry, at) {
  return db.prepare('INSERT INTO ledger (at, debtor, creditor, credits, note, trade_id) VALUES (?1, ?2, ?3, ?4, ?5, NULL)')
    .bind(at, entry.debtor, entry.creditor, entry.credits, entry.note).run();
}

export function addProbe(db, ua, result, at) {
  return db.prepare('INSERT INTO probes (at, ua, json) VALUES (?1, ?2, ?3)').bind(at, ua, JSON.stringify(result)).run();
}

export async function probes(db) {
  const rows = await all(db.prepare('SELECT at, ua, json FROM probes ORDER BY id DESC LIMIT 20'));
  return rows.map((row) => ({ at: row.at, ua: row.ua, result: JSON.parse(row.json) }));
}

export function saveSubscription(db, subscription, at) {
  return db.prepare('INSERT INTO push_subs (endpoint, person, p256dh, auth, created_at) VALUES (?1, ?2, ?3, ?4, ?5) ON CONFLICT (endpoint) DO UPDATE SET person = ?2, p256dh = ?3, auth = ?4')
    .bind(subscription.endpoint, subscription.person, subscription.p256dh, subscription.auth, at).run();
}

export function dropSubscription(db, endpoint) {
  return db.prepare('DELETE FROM push_subs WHERE endpoint = ?1').bind(endpoint).run();
}

export function subscriptions(db) {
  return all(db.prepare('SELECT endpoint, person, p256dh, auth FROM push_subs'));
}

export function getSubscription(db, endpoint) {
  return db.prepare('SELECT endpoint, person, p256dh, auth FROM push_subs WHERE endpoint = ?1').bind(endpoint).first();
}
