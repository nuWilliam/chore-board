// The arranged order: what a move does, and that it outlives changes to the jobs themselves.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { buildToday } from '../src/board.js';
import { afterSettings, arrange, arrangeLists, moveJob } from '../src/order.js';

const file = JSON.parse(readFileSync(new URL('../chores.json', import.meta.url), 'utf8'));
const NONE = { ids: [], parts: {} };
const TUESDAY = '2027-01-05';
const nothing = { checks: [], lastDone: {}, trades: [], ledgerTotals: [], ledgerEntries: [], stars: 0, resetVotes: [] };
const column = (config, id) => buildToday(config, TUESDAY, nothing).columns.find((c) => c.id === id);
const ids = (rows) => rows.map((r) => r.id);
function moved(move, config, saved) {
  const from = config || arrange(file, NONE);
  const next = moveJob(from, saved || NONE, move);
  return { saved: next, config: arrange(from, next) };
}

test('until someone arranges them, everyday jobs come before weekly ones', () => {
  const rows = column(arrange(file, NONE), 'william').rows;
  const firstWeekly = rows.findIndex((r) => r.repeat === 'Weekly');
  assert.ok(firstWeekly > 0);
  assert.ok(rows.slice(firstWeekly).every((r) => r.repeat !== ''));
});

test('a weekly job can go above an everyday one, and nothing else moves', () => {
  const before = column(arrange(file, NONE), 'william').rows;
  const weekly = before.find((r) => r.repeat === 'Weekly');
  const after = column(moved({ id: weekly.id, after: null, before: before[0].id }).config, 'william').rows;
  assert.deepEqual(ids(after), [weekly.id].concat(ids(before).filter((id) => id !== weekly.id)));
});

test('a boy’s job dropped under another heading changes its part of the day', () => {
  const { config } = moved({ id: 'k-books', after: null, before: 'k-bed', part: 'Morning' });
  const tiles = column(config, 'luka').tiles;
  assert.equal(tiles[0].id, 'k-books');
  assert.equal(tiles[0].kid.routine, 'Morning');
  assert.equal(file.chores.find((c) => c.id === 'k-books').kid.routine, 'Before bed');
});

test('a job added later goes where it would have gone, and a removed one is forgotten', () => {
  const first = moved({ id: 'd-close', after: null, before: 'd-morning-weekday' });
  const added = Object.assign({}, file, { chores: file.chores.filter((c) => c.id !== 'd-cook').concat({ id: 'c-new', title: 'New', cadence: 'daily', days: ['tue'], owner: 'william', minutes: 5 }) });
  const order = ids(arrange(added, first.saved).chores);
  assert.equal(order.length, added.chores.length);
  assert.equal(order[0], 'd-close');
  assert.ok(order.indexOf('c-new') < order.indexOf('w-kitchen'));
});

test('the order survives a reset to the chore file and a save from Settings', () => {
  const first = moved({ id: 'k-books', after: null, before: 'k-bed', part: 'Morning' });
  assert.deepEqual(ids(arrange(file, first.saved).chores), ids(first.config.chores));
  const edited = JSON.parse(JSON.stringify(first.config));
  edited.chores.find((c) => c.id === 'k-books').kid.routine = 'After dinner';
  const kept = arrange(edited, afterSettings(edited, first.saved));
  assert.equal(kept.chores.find((c) => c.id === 'k-books').kid.routine, 'After dinner');
  assert.deepEqual(ids(kept.chores), ids(first.config.chores));
});

test('a move that names a missing job or part of the day is refused', () => {
  const config = arrange(file, NONE);
  assert.equal(moveJob(config, NONE, { id: 'nope', after: 'd-cook' }), null);
  assert.equal(moveJob(config, NONE, { id: 'd-close', after: 'nope' }), null);
  assert.equal(moveJob(config, NONE, { id: 'd-close', after: 'd-close' }), null);
  assert.equal(moveJob(config, NONE, { id: 'k-bed', after: 'k-books', part: 'Noon' }), null);
});

test('the Arrange lists hold every job on the board that week, each once', () => {
  const config = arrange(file, NONE);
  const lists = arrangeLists(config, TUESDAY);
  assert.deepEqual(lists.map((l) => l.id), config.people.filter((p) => p.kind === 'adult').map((p) => p.id).concat('kids'));
  lists.forEach((l) => assert.equal(new Set(ids(l.jobs)).size, l.jobs.length));
  buildToday(config, TUESDAY, nothing).columns.forEach((c) => {
    const list = lists.find((l) => l.id === (c.kind === 'kid' ? 'kids' : c.id));
    (c.rows || c.tiles).forEach((r) => assert.ok(ids(list.jobs).indexOf(r.id) >= 0, r.id));
  });
});
