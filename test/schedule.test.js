// The acceptance tests from section 11 of the build spec: the schedule must reproduce its tables.
// The boys' day lists also carry the routine tiles added after the spec: getting dressed, teeth
// morning and night, and the walk with Caly.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { addDays, weekDates } from '../src/dates.js';
import { blocksFor, floatingFor, roster, tasksFor } from '../src/schedule.js';

const house = JSON.parse(readFileSync(new URL('../chores.json', import.meta.url), 'utf8'));
const chores = house.chores;
// The spec's tables name the adults; the board itself shows whatever names Settings holds.
const SPEC_NAMES = { william: 'William', xochitl: 'Xochitl', luka: 'Luka', logan: 'Logan' };
const name = (id) => SPEC_NAMES[id];

function withSettings(change) {
  const settings = JSON.parse(JSON.stringify(house.settings));
  change(settings);
  return settings;
}
const winter = house.settings;
const swim = withSettings((s) => { s.pool.mode = 'swim'; });

function ids(date, settings, owner) {
  return tasksFor(date, settings, chores).filter((t) => t.owner === owner).map((t) => t.chore.id).sort();
}
function has(date, settings, id) {
  return tasksFor(date, settings, chores).some((t) => t.chore.id === id);
}
function weekMinutes(monday, settings, owner) {
  return weekDates(monday).reduce((sum, date) => sum + tasksFor(date, settings, chores)
    .filter((t) => t.owner === owner).reduce((s, t) => s + t.chore.minutes, 0), 0);
}

test('11.1 who holds what', () => {
  const rows = [
    ['2026-12-28', 0, 'Xochitl', 'William', 'Luka', 'Logan', 'William', 'Xochitl', 1, 'Xochitl', 'William'],
    ['2027-01-03', 0, 'Xochitl', 'William', 'Luka', 'Logan', 'William', 'Xochitl', 1, 'Xochitl', 'William'],
    ['2027-01-04', 1, 'William', 'Xochitl', 'Logan', 'Luka', 'William', 'Xochitl', 2, 'Xochitl', 'William'],
    ['2027-01-11', 2, 'Xochitl', 'William', 'Luka', 'Logan', 'Xochitl', 'William', 3, 'Xochitl', 'William'],
    ['2027-01-18', 3, 'William', 'Xochitl', 'Logan', 'Luka', 'Xochitl', 'William', 4, 'Xochitl', 'William'],
    ['2027-01-25', 4, 'Xochitl', 'William', 'Luka', 'Logan', 'William', 'Xochitl', 1, 'William', 'Xochitl'],
    ['2027-02-22', 8, 'Xochitl', 'William', 'Luka', 'Logan', 'William', 'Xochitl', 1, 'Xochitl', 'William'],
    ['2027-06-14', 24, 'Xochitl', 'William', 'Luka', 'Logan', 'William', 'Xochitl', 1, 'Xochitl', 'William']
  ];
  rows.forEach((row) => {
    const who = roster(row[0], winter);
    assert.deepEqual(
      [who.week, name(who.cook), name(who.clean), name(who.tableCaptain), name(who.calysChef), name(who.helper.luka), name(who.helper.logan), who.cycleWeek, name(who.half1), name(who.half2)],
      row.slice(1), row[0]);
  });
});

test('11.2 scheduled adult minutes by week', () => {
  const rows = [
    [607, 645, 635, 687], [620, 629, 670, 649], [607, 645, 635, 687], [645, 634, 705, 654],
    [607, 645, 635, 687], [625, 654, 675, 674], [607, 645, 635, 687], [645, 634, 705, 654]
  ];
  rows.forEach((row, week) => {
    const monday = addDays(winter.epoch_monday, week * 7);
    assert.deepEqual([
      weekMinutes(monday, winter, 'william'), weekMinutes(monday, winter, 'xochitl'),
      weekMinutes(monday, swim, 'william'), weekMinutes(monday, swim, 'xochitl')
    ], row, 'week ' + week);
  });
});

test('11.3 Monday December 28, 2026, winter hold', () => {
  const d = '2026-12-28';
  assert.deepEqual(ids(d, winter, 'william'), ['d-bins-out', 'd-caly-dinner', 'd-close', 'd-laundry-shared', 'd-morning-weekday', 'd-yard-pickup', 'w-hall-bath']);
  assert.deepEqual(ids(d, winter, 'xochitl'), ['d-cook', 'd-walk', 'w-kitchen']);
  assert.deepEqual(ids(d, winter, 'luka'), ['k-bed', 'k-books', 'k-clothes', 'k-dressed', 'k-plate', 'k-teeth-am', 'k-teeth-pm', 'kr-table']);
  assert.deepEqual(ids(d, winter, 'logan'), ['k-bed', 'k-books', 'k-clothes', 'k-dressed', 'k-plate', 'k-teeth-am', 'k-teeth-pm', 'kr-caly']);
  assert.deepEqual(ids(d, winter, 'kids'), ['kt-toys', 'kt-walk']);
});

test('11.3 Saturday January 23, 2027, winter hold, cycle week 4', () => {
  const d = '2027-01-23';
  assert.deepEqual(ids(d, winter, 'william'), ['d-cook', 'd-walk', 'wt-pool-winter', 'wt-pool-winter-4w', 'wt-safety', 'wt-tub-winter']);
  assert.deepEqual(ids(d, winter, 'xochitl'), ['d-caly-dinner', 'd-close', 'd-morning-weekend', 'w-groceries', 'w-patio-yard']);
  assert.deepEqual(ids(d, winter, 'luka'), ['k-bed', 'k-books', 'k-clothes', 'k-dressed', 'k-plate', 'k-teeth-am', 'k-teeth-pm', 'kr-caly', 'kw-dust', 'kw-socks']);
  assert.deepEqual(ids(d, winter, 'logan'), ['k-bed', 'k-books', 'k-clothes', 'k-dressed', 'k-plate', 'k-teeth-am', 'k-teeth-pm', 'kr-table', 'kw-plants', 'kw-wipe']);
  assert.deepEqual(ids(d, winter, 'kids'), ['kt-groceries', 'kt-toys', 'kt-walk']);
});

test('11.3 Saturday June 19, 2027, swim season', () => {
  const d = '2027-06-19';
  assert.deepEqual(ids(d, swim, 'william'), ['d-caly-dinner', 'd-close', 'wt-pool-weekly', 'wt-tub-swim']);
  assert.deepEqual(ids(d, swim, 'xochitl'), ['d-cook', 'd-morning-weekend', 'd-walk', 'w-groceries', 'w-patio-yard']);
  assert.deepEqual(ids(d, swim, 'luka'), ['k-bed', 'k-books', 'k-clothes', 'k-dressed', 'k-plate', 'k-teeth-am', 'k-teeth-pm', 'kr-table', 'kw-plants', 'kw-wipe']);
  assert.deepEqual(ids(d, swim, 'logan'), ['k-bed', 'k-books', 'k-clothes', 'k-dressed', 'k-plate', 'k-teeth-am', 'k-teeth-pm', 'kr-caly', 'kw-dust', 'kw-socks']);
  assert.deepEqual(ids(d, swim, 'kids'), ['kt-groceries', 'kt-toys', 'kt-walk']);
});

test('11.4 trash jobs follow the trash day', () => {
  assert.ok(has('2026-12-28', winter, 'd-bins-out') && has('2026-12-29', winter, 'd-bins-in'));
  assert.ok(!has('2026-12-29', winter, 'd-bins-out') && !has('2026-12-28', winter, 'd-bins-in'));
  const thursday = withSettings((s) => { s.trash_day = 'thu'; });
  assert.ok(has('2026-12-30', thursday, 'd-bins-out') && has('2026-12-31', thursday, 'd-bins-in'));
  assert.ok(!has('2026-12-28', thursday, 'd-bins-out') && !has('2026-12-29', thursday, 'd-bins-in'));
});

test('11.4 recycling goes out every other week', () => {
  assert.ok(has('2027-01-04', winter, 'd-recycling-out') && has('2027-01-18', winter, 'd-recycling-out'));
  assert.ok(!has('2026-12-28', winter, 'd-recycling-out') && !has('2027-01-11', winter, 'd-recycling-out'));
});

test('11.4 no trash day, no trash jobs', () => {
  const none = withSettings((s) => { s.trash_day = ''; });
  for (let n = 0; n < 56; n += 1) {
    const jobs = tasksFor(addDays('2026-12-28', n), none, chores).map((t) => t.chore.id);
    ['d-bins-out', 'd-bins-in', 'd-recycling-out', 'm-bins-rinse'].forEach((id) => assert.ok(!jobs.includes(id), id));
  }
});

test('11.4 swim season swaps the pool jobs and moves the swim lane', () => {
  const week = weekDates('2026-12-28');
  const all = (settings) => week.flatMap((d) => tasksFor(d, settings, chores));
  const inWinter = all(winter).map((t) => t.chore.id);
  const inSwim = all(swim);
  assert.ok(inWinter.includes('wt-pool-winter') && !inWinter.includes('wt-pool-check'));
  const swimIds = inSwim.map((t) => t.chore.id);
  assert.ok(!swimIds.includes('wt-pool-winter') && swimIds.includes('wt-pool-check') && swimIds.includes('wt-pool-weekly'));
  for (let n = 0; n < 56; n += 1) {
    tasksFor(addDays('2026-12-28', n), swim, chores)
      .filter((t) => ['w-courtyard', 'w-patio-yard', 'd-bins-out', 'd-bins-in', 'd-recycling-out', 'm-bins-rinse'].includes(t.chore.id))
      .forEach((t) => assert.equal(t.owner, 'xochitl', t.chore.id));
  }
});

test('11.4 the hot tub switch leaves the pool alone', () => {
  const noTub = withSettings((s) => { s.hot_tub.enabled = false; });
  const week = (settings) => weekDates('2027-01-18').flatMap((d) => tasksFor(d, settings, chores)).map((t) => t.chore.id);
  const before = week(winter);
  const after = week(noTub);
  assert.ok(before.includes('wt-tub-winter') && !after.some((id) => id.startsWith('wt-tub')));
  assert.deepEqual(after.filter((id) => id.includes('pool') || id === 'wt-safety'), before.filter((id) => id.includes('pool') || id === 'wt-safety'));
});

test('weeks before the first Monday still resolve', () => {
  const who = roster('2026-12-26', winter);
  assert.deepEqual([who.week, who.cook, who.clean, who.monday], [-1, 'william', 'xochitl', '2026-12-21']);
});

test('weekly blocks are kept under their Monday and stay listed all week', () => {
  const blocks = blocksFor(['2026-12-28', '2026-12-29'], winter, chores);
  assert.deepEqual(blocks.map((t) => t.chore.id).sort(), ['w-boys-room', 'w-dining-hall', 'w-hall-bath', 'w-kitchen']);
  blocks.forEach((t) => assert.equal(t.period, '2026-12-28'));
});

test('a job every three days counts from the day it was last done', () => {
  const due = (date, last) => floatingFor(date, winter, chores, last ? { 'd-caly-water': last } : {}).map((t) => t.owner);
  assert.deepEqual(due('2026-12-28', null), ['william']);
  assert.deepEqual(due('2026-12-29', '2026-12-28'), []);
  assert.deepEqual(due('2026-12-30', '2026-12-28'), []);
  assert.deepEqual(due('2026-12-31', '2026-12-28'), ['william']);
  assert.deepEqual(due('2027-01-05', '2026-12-28'), ['xochitl']);
  assert.deepEqual(due('2026-12-28', '2026-12-28'), ['william']);
});
