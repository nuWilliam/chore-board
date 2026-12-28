// The one schedule. Every screen, the print sheet and the calendar feed ask this module who has
// what on a given date. It is pure: the same date, settings and chores always give the same answer.

import { addDays, dayBefore, dayCode, daysBetween, mod, mondayOf } from './dates.js';

export const TOGETHER = 'kids';

// The parts of a boy's day, in order. '' is any time.
export const ROUTINES = ['Morning', '', 'Before dinner', 'After dinner', 'Before bed'];

// Who holds each rotating role in the week that contains `date`.
export function roster(date, settings) {
  const adults = settings.adult_order;
  const kids = settings.kid_order;
  const week = Math.floor(daysBetween(settings.epoch_monday, date) / 7);
  const cook = mod(week + settings.cook_flip, 2);
  const table = mod(week + settings.kid_role_flip, 2);
  const block = mod(Math.floor(week / settings.helper_every_weeks) + settings.helper_flip, 2);
  const cycle = Math.floor(week / 4);
  const helper = {};
  helper[kids[0]] = adults[1 - block];
  helper[kids[1]] = adults[block];
  return {
    week,
    monday: mondayOf(date),
    cook: adults[cook],
    clean: adults[1 - cook],
    tableCaptain: kids[table],
    calysChef: kids[1 - table],
    helper,
    cycleWeek: mod(week, 4) + 1,
    half1: adults[mod(cycle, 2)],
    half2: adults[mod(cycle + 1, 2)]
  };
}

export function swimSeason(settings) {
  return Boolean(settings.pool.enabled) && settings.pool.mode === 'swim';
}

// 'pool.enabled' is true when that setting is truthy; 'pool.mode=swim' when it equals the value.
function flagHolds(settings, flag) {
  const sides = flag.split('=');
  const value = sides[0].split('.').reduce((at, key) => (at == null ? at : at[key]), settings);
  return sides.length === 2 ? value === sides[1] : Boolean(value);
}

export function applies(chore, settings) {
  return (chore.requires || []).every((flag) => flagHolds(settings, flag));
}

export function ownersOf(chore, who, settings) {
  const adults = settings.adult_order;
  const code = swimSeason(settings) && chore.owner_swim ? chore.owner_swim : chore.owner;
  switch (code) {
    case 'role:cook': return [who.cook];
    case 'role:clean': return [who.clean];
    case 'water': return [settings.water_owner];
    case 'non_water_adult': return adults.filter((id) => id !== settings.water_owner);
    case 'deep:H1': return [who.half1];
    case 'deep:H2': return [who.half2];
    case 'both_adults': return adults.slice();
    case 'each_kid': return settings.kid_order.slice();
    case 'kidrole:table': return [who.tableCaptain];
    case 'kidrole:caly': return [who.calysChef];
    case 'kids_together': return [TOGETHER];
    default: return [code];
  }
}

function recyclingPickup(date, settings) {
  const recycling = settings.recycling;
  if (!recycling || !recycling.enabled || !recycling.next_pickup) return false;
  return mod(daysBetween(recycling.next_pickup, date), recycling.every_weeks * 7) === 0;
}

function dayMatches(token, date, settings) {
  const today = dayCode(date);
  if (token === '@trash_day') return Boolean(settings.trash_day) && today === settings.trash_day;
  if (token === '@trash_eve') return Boolean(settings.trash_day) && today === dayBefore(settings.trash_day);
  if (token === '@recycling_eve') return Boolean(settings.trash_day) && recyclingPickup(addDays(date, 1), settings);
  return token === today;
}

function onItsDay(chore, date, settings) {
  return (chore.days || []).some((token) => dayMatches(token, date, settings));
}

// Jobs counted from a start date: every N weeks from the anchor, or the same date each year.
function onAnchor(chore, date, everyWeeks) {
  if (!chore.anchor || date < chore.anchor) return false;
  if (everyWeeks) return mod(daysBetween(chore.anchor, date), everyWeeks * 7) === 0;
  return date.slice(5) === chore.anchor.slice(5);
}

function dueOn(chore, date, who, settings) {
  const cadence = chore.cadence;
  if (cadence === 'daily' || cadence === 'weekly') return onItsDay(chore, date, settings);
  if (cadence === 'yearly') return onAnchor(chore, date, 0);
  const everyWeeks = /^every_(\d+)_weeks$/.exec(cadence);
  if (!everyWeeks) return false;
  if (chore.anchor) return onAnchor(chore, date, Number(everyWeeks[1]));
  return who.cycleWeek === chore.cycle_week && onItsDay(chore, date, settings);
}

// A daily job belongs to its day. A weekly block belongs to its week, so its check is kept under
// the Monday. Everything else is kept under the date it falls on.
function periodOf(chore, date, who) {
  return chore.cadence === 'weekly' ? who.monday : date;
}

function instances(chore, date, who, settings) {
  return ownersOf(chore, who, settings).map((owner) => ({ chore, owner, period: periodOf(chore, date, who), due: date }));
}

// Every job that falls on `date`, each with the person it belongs to.
export function tasksFor(date, settings, chores) {
  const who = roster(date, settings);
  const tasks = [];
  chores.forEach((chore) => {
    if (applies(chore, settings) && dueOn(chore, date, who, settings)) {
      instances(chore, date, who, settings).forEach((task) => tasks.push(task));
    }
  });
  return tasks;
}

export function isBlock(chore) {
  return chore.cadence !== 'daily' && chore.cadence !== 'every_days' && chore.cadence !== 'event';
}

// The word shown beside a job that is not an everyday one, so one list can hold both kinds.
export function repeatOf(chore) {
  const weeks = /^every_(\d+)_weeks$/.exec(chore.cadence);
  if (chore.cadence === 'weekly') return 'Weekly';
  if (chore.cadence === 'every_days') return 'Every ' + chore.every + ' days';
  if (chore.cadence === 'yearly') return 'Yearly';
  return weeks ? 'Every ' + weeks[1] + ' weeks' : '';
}

// Blocks (weekly, four-week and seasonal jobs) that fell on `dates`. They stay open all week.
export function blocksFor(dates, settings, chores) {
  const blocks = [];
  dates.forEach((date) => {
    tasksFor(date, settings, chores).forEach((task) => {
      if (isBlock(task.chore)) blocks.push(task);
    });
  });
  return blocks;
}

// Jobs that come round a set number of days after they were last done ('every_days'). They are
// not tied to dates, so a late one stays due until someone does it. lastDone maps chore id to date.
export function floatingFor(date, settings, chores, lastDone) {
  const who = roster(date, settings);
  const tasks = [];
  chores.forEach((chore) => {
    if (chore.cadence !== 'every_days' || !applies(chore, settings)) return;
    const last = lastDone[chore.id];
    if (!last || last === date || daysBetween(last, date) >= chore.every) {
      ownersOf(chore, who, settings).forEach((owner) => tasks.push({ chore, owner, period: date, due: date }));
    }
  });
  return tasks;
}

// 'When it happens' jobs. They are never scheduled; the Week screen lists them as notes.
export function eventNotes(settings, chores) {
  return chores.filter((chore) => chore.cadence === 'event' && applies(chore, settings));
}

export function credits(chore, settings) {
  return Math.round(chore.minutes * (chore.grit ? settings.barter.grit_multiplier : 1));
}
