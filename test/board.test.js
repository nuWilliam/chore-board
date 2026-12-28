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

test('the boys’ tiles come in the order of the day', () => {
  const day = ['Morning', '', 'Before dinner', 'After dinner', 'Before bed'];
  ['2027-01-02', '2027-01-03', '2027-01-05'].forEach((date) => {
    const state = buildToday(config, date, nothing());
    state.columns.filter((c) => c.kind === 'kid').map((c) => c.tiles).concat([state.together]).forEach((tiles) => {
      const at = tiles.map((tile) => day.indexOf(tile.kid.routine));
      assert.deepEqual(at, at.slice().sort((a, b) => a - b), date);
    });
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

test('one list: an everyday job is new each day, a weekly job keeps its check mark all week', () => {
  const tuesday = buildToday(config, '2027-01-05', nothing());
  const mine = tuesday.columns[0];
  const daily = mine.rows.find((r) => r.section === 'daily' && r.repeat === '');
  const weekly = mine.rows.find((r) => r.repeat === 'Weekly' && r.due === '2027-01-05');
  const data = nothing();
  [daily, weekly].forEach((r) => data.checks.push({ period: r.period, chore_id: r.id, slot: r.slot, state: 'done', day: '2027-01-05', at: '2027-01-05T15:00:00Z' }));

  const thursday = buildToday(config, '2027-01-07', data).columns[0].rows;
  assert.equal(thursday.find((r) => r.id === daily.id).state, 'open');
  assert.equal(thursday.find((r) => r.id === weekly.id).state, 'done');

  const nextMonday = buildToday(config, '2027-01-11', data).columns[0].rows;
  assert.ok(nextMonday.every((r) => r.state === 'open'));
});

test('one list: a weekly job not done on its day stays on the list, and none shows before its day', () => {
  const monday = buildToday(config, '2027-01-04', nothing()).columns[0].rows;
  const friday = buildToday(config, '2027-01-08', nothing()).columns[0].rows;
  assert.ok(monday.filter((r) => r.repeat === 'Weekly').every((r) => r.due === '2027-01-04'));
  monday.filter((r) => r.repeat === 'Weekly').forEach((r) => assert.ok(friday.some((f) => f.id === r.id && f.period === r.period && f.state === 'open')));
  assert.ok(friday.every((r) => r.due <= '2027-01-08'));
});

test('jobs done with the boys are marked, and every tile says what to do', () => {
  const state = buildToday(config, '2027-01-05', nothing());
  const shared = state.columns.filter((c) => c.kind === 'adult').reduce((all, c) => all.concat(c.rows), []).filter((r) => r.withKids);
  assert.ok(shared.some((r) => r.id === 'd-walk') && shared.some((r) => r.id === 'd-caly-dinner'));
  config.chores.filter((chore) => chore.kid).forEach((chore) => {
    assert.ok(chore.kid.steps.length >= 2, chore.id);
    chore.kid.steps.forEach((step) => assert.ok(step.indexOf(' ') > 0, chore.id));
  });
});

test('no two of the boys\' jobs share a picture or a name', () => {
  const tiles = config.chores.filter((chore) => chore.kid);
  ['pic', 'short'].forEach((what) => {
    const seen = tiles.map((chore) => (what === 'pic' ? chore.kid.pic.replace(/\uFE0F/g, '') : chore.short.toLowerCase()));
    assert.equal(new Set(seen).size, seen.length, what);
  });
  assert.ok(!tiles.some((chore) => chore.kid.pic === '🛌'), 'the sleeping bed looks like the made bed');
});
