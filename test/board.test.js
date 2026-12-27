// What the Today screen is given, beyond the schedule itself.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { buildToday } from '../src/board.js';

const config = JSON.parse(readFileSync(new URL('../chores.json', import.meta.url), 'utf8'));
const nothing = () => ({ checks: [], lastDone: {}, trades: [], ledgerTotals: [], ledgerEntries: [], stars: 0, resetVotes: [] });
const SUNDAY = '2027-01-10';

test('every person has a column and the boys have tiles with pictures', () => {
  const state = buildToday(config, '2027-01-05', nothing());
  assert.deepEqual(state.columns.map((c) => c.kind), ['adult', 'adult', 'kid', 'kid']);
  state.columns.filter((c) => c.kind === 'kid').forEach((c) => {
    assert.ok(c.tiles.length > 0);
    c.tiles.forEach((tile) => assert.ok(tile.kid.pic));
  });
});

test('House Hour does not call an unused week a week of skipped jobs', () => {
  assert.deepEqual(buildToday(config, SUNDAY, nothing()).houseHour.skipped, []);
});

test('House Hour lists last week’s open blocks once the board was in use that week', () => {
  const data = nothing();
  const lastWeek = buildToday(config, '2027-01-02', nothing());
  const done = lastWeek.columns[0].rows.find((r) => r.section !== 'daily');
  data.checks.push({ period: done.period, chore_id: done.id, slot: done.slot, state: 'done', day: '2027-01-02', at: '2027-01-02T18:00:00Z' });
  const skipped = buildToday(config, SUNDAY, data).houseHour.skipped;
  assert.ok(skipped.length > 0);
  assert.ok(!skipped.some((s) => s.title === done.title && s.name === lastWeek.columns[0].name));
});

test('a boy’s tapped tile waits, and a star counts toward his progress', () => {
  const first = buildToday(config, '2027-01-05', nothing());
  const tile = first.columns[2].tiles[0];
  const data = nothing();
  data.checks.push({ period: tile.period, chore_id: tile.id, slot: tile.slot, state: 'waiting', day: '2027-01-05', at: '2027-01-05T14:00:00Z' });
  assert.equal(buildToday(config, '2027-01-05', data).columns[2].tiles.find((t) => t.id === tile.id).state, 'waiting');
  data.checks[0].state = 'star';
  assert.equal(buildToday(config, '2027-01-05', data).columns[2].tiles.find((t) => t.id === tile.id).state, 'star');
});
