// The Worker: checks the household key, then serves the pages, the JSON the pages talk to, the
// calendar feeds and the phone alerts. The server is the source of truth, including for what day
// it is in the house.

import seed from '../chores.json';
import { alertGrownUps, deliver, pushKeys } from './alerts.js';
import { balanceOf, buildToday } from './board.js';
import { configProblem } from './config.js';
import { addDays, houseToday, isDate, mondayOf } from './dates.js';
import { calendar } from './ics.js';
import { afterSettings, arrange, arrangeLists, moveJob } from './order.js';
import { dayPage, esc, monthPage, notice, printPage, probeResultsPage, shell, weekPage } from './pages.js';
import { allowedEndpoint } from './push.js';
import { roster } from './schedule.js';
import * as store from './store.js';
import { ledgerEntry, proposeTrade } from './trades.js';

const KEY_COOKIE = 'hk';
const YEAR_AND_A_BIT = 400 * 24 * 60 * 60;
const STATES = ['open', 'done', 'waiting', 'star'];
const COMMON = { 'X-Robots-Tag': 'noindex, nofollow', 'Cache-Control': 'no-store', 'Referrer-Policy': 'no-referrer' };

function respond(body, status, type, extra) {
  return new Response(body, { status, headers: Object.assign({ 'Content-Type': type }, COMMON, extra) });
}
const html = (body, status) => respond(body, status || 200, 'text/html; charset=utf-8');
const json = (data, status) => respond(JSON.stringify(data), status || 200, 'application/json; charset=utf-8');
const refuse = (message, status) => json({ error: message }, status || 409);
const missing = () => html(notice('Nothing here', ['<a href="/">Back to today</a>']), 404);

function sameKey(given, key) {
  if (typeof given !== 'string' || given.length !== key.length) return false;
  let differ = 0;
  for (let n = 0; n < key.length; n += 1) differ |= given.charCodeAt(n) ^ key.charCodeAt(n);
  return differ === 0;
}

function cookies(request) {
  const jar = {};
  (request.headers.get('Cookie') || '').split(';').forEach((pair) => {
    const at = pair.indexOf('=');
    if (at > 0) jar[pair.slice(0, at).trim()] = pair.slice(at + 1).trim();
  });
  return jar;
}

function locked() {
  return html(notice('This board is private', ['Open it with the family link, the long one that has the key in it.']), 403);
}

async function body(request) {
  try {
    const data = await request.json();
    return data && typeof data === 'object' ? data : {};
  } catch (error) {
    return {};
  }
}

// ---------- Today ----------

async function todayState(house) {
  const { db, config, today } = house;
  const monday = mondayOf(today);
  const floating = config.chores.filter((chore) => chore.cadence === 'every_days').map((chore) => chore.id);
  const [checks, lastDone, trades, ledgerTotals, ledgerEntries, emptiedAt, reset] = await Promise.all([
    store.checksBetween(db, addDays(monday, -7), addDays(monday, 6)),
    store.lastDone(db, floating),
    store.tradesInWeek(db, monday),
    store.ledgerTotals(db),
    store.ledgerEntries(db),
    store.getValue(db, 'jar_emptied_at', ''),
    store.getValue(db, 'ledger_reset', { week: '', who: [] })
  ]);
  const stars = await store.starsSince(db, emptiedAt);
  return buildToday(config, today, { checks, lastDone, trades, ledgerTotals, ledgerEntries, stars, resetVotes: reset.week === monday ? reset.who : [] });
}

function validCheck(config, item) {
  const owners = config.people.map((p) => p.id).concat(['kids']);
  return item && STATES.indexOf(item.state) >= 0 && isDate(item.period) && owners.indexOf(item.slot) >= 0
    && config.chores.some((chore) => chore.id === item.id);
}

async function saveChecks(house, request) {
  const items = (await body(request)).items;
  if (!Array.isArray(items) || !items.length || !items.every((item) => validCheck(house.config, item))) return refuse('That check could not be read.', 400);
  await store.setChecks(house.db, items, house.today, new Date().toISOString());
  const state = await todayState(house);
  // A boy's tap is the one that asks for the star, or earns it where no OK is needed.
  const kidTap = house.config.settings.kids.stars_need_grown_up_ok ? 'waiting' : 'star';
  const kidSlots = house.config.settings.kid_order.concat(['kids']);
  const tapped = items.filter((item) => item.state === kidTap && kidSlots.indexOf(item.slot) >= 0);
  if (tapped.length) house.ctx.waitUntil(alertGrownUps(house.db, house.config, state, tapped, house.origin));
  return json(state);
}

async function emptyJar(house, request) {
  const reward = String((await body(request)).reward || '');
  if (!(await todayState(house)).jar.full) return refuse('The jar is not full yet.');
  await store.setValue(house.db, 'jar_emptied_at', new Date().toISOString());
  await store.setValue(house.db, 'jar_reward', { reward, day: house.today });
  return json(await todayState(house));
}

// One job dropped in a new place on the Arrange screen.
async function saveMove(house, request) {
  const order = moveJob(house.config, house.order, await body(request));
  if (!order) return refuse('That job has changed since. Open Arrange again.');
  await store.setValue(house.db, 'job_order', order);
  house.config = arrange(house.config, order);
  return json(await todayState(house));
}

// ---------- Trades and the ledger ----------

async function askTrade(house, request) {
  const proposal = proposeTrade(house.config, await todayState(house), mondayOf(house.today), await body(request));
  if (proposal.error) return refuse(proposal.error);
  await store.addTrade(house.db, proposal.trade, new Date().toISOString());
  return json(await todayState(house));
}

async function answerTrade(house, request) {
  const { db } = house;
  const answer = await body(request);
  const trade = await store.getTrade(db, Number(answer.id));
  if (!trade) return refuse('That trade is gone.', 404);
  const stillOpen = (await store.checksBetween(db, addDays(trade.week, -7), addDays(trade.week, 6)))
    .every((check) => !trade.moves.some((move) => move.id === check.chore_id && move.slot === check.slot && move.period === check.period));
  const at = new Date().toISOString();
  if (answer.action === 'accept' && trade.state === 'pending') {
    if (!stillOpen) {
      await store.settleTrade(db, trade, 'declined', null, at);
      return refuse('One of those jobs has been done since, so the trade was dropped.');
    }
    await store.settleTrade(db, trade, 'accepted', ledgerEntry(trade), at);
  } else if (answer.action === 'decline' && trade.state === 'pending') {
    await store.settleTrade(db, trade, 'declined', null, at);
  } else if (answer.action === 'withdraw' && trade.state === 'pending') {
    await store.settleTrade(db, trade, 'withdrawn', null, at);
  } else if (answer.action === 'undo' && trade.state === 'accepted') {
    if (!stillOpen) return refuse('One of those jobs is already done, so the trade stays.');
    await store.settleTrade(db, trade, 'undone', null, at);
  } else {
    return refuse('That trade has already been answered.');
  }
  return json(await todayState(house));
}

// The ledger goes back to zero only when both grown-ups have tapped to agree in the same week.
async function voteLedgerReset(house, request) {
  const { db, config } = house;
  const who = (await body(request)).who;
  const adults = config.settings.adult_order;
  if (adults.indexOf(who) < 0) return refuse('Only a grown-up can agree to that.', 400);
  const monday = mondayOf(house.today);
  const saved = await store.getValue(db, 'ledger_reset', { week: '', who: [] });
  const votes = saved.week === monday ? saved.who : [];
  if (votes.indexOf(who) < 0) votes.push(who);
  if (adults.every((adult) => votes.indexOf(adult) >= 0)) {
    const balance = balanceOf(config, await store.ledgerTotals(db));
    if (balance) await store.addLedgerEntry(db, { debtor: balance.creditor, creditor: balance.debtor, credits: balance.credits, note: 'Reset at the monthly check-in' }, new Date().toISOString());
    await store.setValue(db, 'ledger_reset', { week: '', who: [] });
  } else {
    await store.setValue(db, 'ledger_reset', { week: monday, who: votes });
  }
  return json(await todayState(house));
}

// ---------- Settings, alerts, the screen check ----------

async function saveConfig(house, request) {
  const config = await body(request);
  const problem = configProblem(config);
  if (problem) return refuse(problem, 400);
  await store.saveConfig(house.db, config, new Date().toISOString());
  await store.setValue(house.db, 'job_order', afterSettings(config, house.order));
  return json({ ok: true });
}

// Puts Settings back to the chore file that shipped with the board. Check marks, stars, trades
// and the arranged order are kept; the board then follows the file again until Settings is next
// saved.
async function resetConfig(house) {
  await store.followFile(house.db, seed, new Date().toISOString());
  return json({ ok: true });
}

async function subscribe(house, request) {
  const asked = await body(request);
  const text = (value) => typeof value === 'string' && value.length > 0 && value.length < 2000;
  if (house.config.settings.adult_order.indexOf(asked.person) < 0) return refuse('Alerts go to the grown-ups’ phones.', 400);
  if (!text(asked.endpoint) || !text(asked.p256dh) || !text(asked.auth) || !allowedEndpoint(asked.endpoint)) return refuse('This phone’s alert address could not be read.', 400);
  await store.saveSubscription(house.db, { endpoint: asked.endpoint, person: asked.person, p256dh: asked.p256dh, auth: asked.auth }, new Date().toISOString());
  return json({ ok: true });
}

async function unsubscribe(house, request) {
  await store.dropSubscription(house.db, String((await body(request)).endpoint || ''));
  return json({ ok: true });
}

async function testAlert(house, request) {
  const phone = await store.getSubscription(house.db, String((await body(request)).endpoint || ''));
  if (!phone) return refuse('This phone is not set up for alerts yet.', 404);
  const status = await deliver(house.db, phone, { title: 'Chore board', body: 'Alerts are working on this phone.', tag: 'test' }, await pushKeys(house.db), house.origin);
  return status >= 200 && status < 300 ? json({ ok: true }) : refuse('The alert service answered ' + (status || 'nothing') + ', so the test did not go out.', 502);
}

async function saveProbe(house, request) {
  await store.addProbe(house.db, request.headers.get('User-Agent') || '', await body(request), new Date().toISOString());
  return json({ ok: true });
}

async function api(house, request, path) {
  switch (request.method + ' ' + path) {
    case 'GET /api/today': return json(await todayState(house));
    case 'POST /api/checks': return saveChecks(house, request);
    case 'GET /api/order': return json({ lists: arrangeLists(house.config, house.today) });
    case 'POST /api/order': return saveMove(house, request);
    case 'POST /api/jar': return emptyJar(house, request);
    case 'POST /api/trades': return askTrade(house, request);
    case 'POST /api/trades/answer': return answerTrade(house, request);
    case 'POST /api/ledger/reset': return voteLedgerReset(house, request);
    case 'GET /api/config': return json({ config: house.config, today: house.today, who: roster(house.today, house.config.settings), followsFile: (await store.getValue(house.db, 'config_source', 'settings')) === 'file' });
    case 'PUT /api/config': return saveConfig(house, request);
    case 'POST /api/config/reset': return resetConfig(house);
    case 'GET /api/push/key': return json({ key: (await pushKeys(house.db)).publicKey });
    case 'POST /api/push/subscribe': return subscribe(house, request);
    case 'POST /api/push/unsubscribe': return unsubscribe(house, request);
    case 'POST /api/push/test': return testAlert(house, request);
    case 'POST /api/probe': return saveProbe(house, request);
    default: return refuse('No such address.', 404);
  }
}

// ---------- Pages, feeds and Home Screen icons ----------

function feed(house, file) {
  const name = file.replace(/\.ics$/, '');
  const person = name === 'house' ? null : name;
  if (!/\.ics$/.test(file) || (person && !house.config.people.some((p) => p.id === person))) return missing();
  return respond(calendar(house.config, house.today, person, new Date()), 200, 'text/calendar; charset=utf-8');
}

// What a phone needs to keep the board on its Home Screen. The start address carries the key, so
// the icon keeps working even where the phone gives the installed board its own empty cookie jar.
function installInfo(house, key, who) {
  const person = house.config.people.find((p) => p.id === who);
  return {
    manifest: '/app/' + key + '/' + (person ? person.id : 'house') + '.webmanifest',
    icon: '/icons/' + (person ? person.id : 'house') + '-180.png',
    name: person ? person.name : 'Chores',
    color: person ? person.color : '#1d2128'
  };
}

function manifest(house, key, file) {
  const who = file.replace(/\.webmanifest$/, '');
  const person = house.config.people.find((p) => p.id === who);
  if (!/\.webmanifest$/.test(file) || (who !== 'house' && !person)) return missing();
  const icon = (size) => ({ src: '/icons/' + who + '-' + size + '.png', sizes: size + 'x' + size, type: 'image/png' });
  return respond(JSON.stringify({
    name: person ? person.name + '’s chores' : 'Chore board',
    short_name: person ? person.name : 'Chores',
    start_url: '/k/' + key + (person ? '/me/' + person.id : '/'),
    scope: '/',
    display: 'standalone',
    background_color: '#f3f1ec',
    theme_color: person ? person.color : '#1d2128',
    icons: [icon(180), icon(512)]
  }), 200, 'application/manifest+json; charset=utf-8');
}

// The board a screen came from, so Week and Month can link back to it: the fridge's wall view,
// one person's own list, or the everyone view.
function homeOf(house, jar) {
  const home = decodeURIComponent(jar.home || '/');
  const mine = /^\/me\/([a-z0-9_-]+)$/i.exec(home);
  return home === '/wall' || (mine && house.config.people.some((p) => p.id === mine[1])) ? home : '/';
}

function pageFor(house, key, url, view) {
  const { config, today } = house;
  const parts = url.pathname.split('/').filter(Boolean);
  const wanted = url.searchParams.get('d');
  const month = url.searchParams.get('m');
  const board = (who) => shell('Chore board', ['/ui.js', '/app.js'], 'board', installInfo(house, key, who));
  switch (parts[0] || '') {
    case '':
    case 'wall': return parts.length > 1 ? null : board('house');
    case 'me': return parts.length === 2 && config.people.some((p) => p.id === parts[1]) ? board(parts[1]) : null;
    case 'settings': return shell('Settings', ['/ui.js', '/settings.js'], 'doc', null);
    case 'week': return weekPage(config, view, isDate(wanted) ? wanted : today, today);
    case 'month': return monthPage(config, view, /^\d{4}-(0[1-9]|1[0-2])$/.test(month || '') ? month : today.slice(0, 7), today);
    case 'day': return isDate(parts[1]) ? dayPage(config, view, parts[1], today) : null;
    case 'print': return printPage(config, view, today);
    case 'probe': return parts.length > 1 ? null : shell('Screen check', ['/probe.js'], 'doc', null);
    default: return null;
  }
}

async function handle(request, env, ctx) {
  const url = new URL(request.url);
  const parts = url.pathname.split('/').filter(Boolean);
  const key = env.HOUSE_KEY;
  if (!key) {
    return html(notice('Almost there', ['The household key is not set yet. On the computer that deployed this, run <code>npx wrangler secret put HOUSE_KEY</code> and paste a long random string.']), 503);
  }

  if (parts[0] === 'k') {
    if (!sameKey(parts[1], key)) return locked();
    const cookie = KEY_COOKIE + '=' + key + '; Path=/; Max-Age=' + YEAR_AND_A_BIT + '; HttpOnly; Secure; SameSite=Lax';
    return respond('', 302, 'text/plain', { Location: '/' + parts.slice(2).map(encodeURIComponent).join('/'), 'Set-Cookie': cookie });
  }

  // Calendars and phones fetch these without cookies, so the key rides in the address instead.
  const keyed = (parts[0] === 'cal' || parts[0] === 'app') && parts.length === 3 && sameKey(parts[1], key);
  const jar = cookies(request);
  if (!keyed && !sameKey(jar[KEY_COOKIE], key)) return locked();

  await store.ready(env.DB);
  const order = await store.getValue(env.DB, 'job_order', { ids: [], parts: {} });
  const config = arrange(await store.loadConfig(env.DB, seed), order);
  const house = { db: env.DB, config, order, today: houseToday(config.settings.timezone), origin: url.origin, ctx };

  if (keyed) return parts[0] === 'cal' ? feed(house, parts[2]) : manifest(house, key, parts[2]);
  if (parts[0] === 'api') return api(house, request, url.pathname);
  if (request.method !== 'GET') return refuse('No such address.', 404);
  const view = { home: homeOf(house, jar) };
  if (url.pathname === '/probe/results') return html(probeResultsPage(view, await store.probes(env.DB)));
  const page = pageFor(house, key, url, view);
  return page ? html(page) : missing();
}

export default {
  async fetch(request, env, ctx) {
    try {
      return await handle(request, env, ctx);
    } catch (error) {
      return html(notice('The chore board hit a problem', [esc(error && error.message ? error.message : String(error))]), 500);
    }
  }
};
