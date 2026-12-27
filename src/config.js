// Checks a settings document before it is saved. Settings writes the same shape as chores.json.

import { dayCode, isDate } from './dates.js';

const DAYS = ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'];
const DAY_TOKENS = DAYS.concat(['@trash_day', '@trash_eve', '@recycling_eve']);
const POOL_MODES = ['winter_hold', 'resurface', 'swim'];
const CADENCE = /^(daily|weekly|yearly|event|every_days|every_\d+_weeks)$/;

function text(value) {
  return typeof value === 'string' && value.trim().length > 0;
}
function whole(value, least) {
  return Number.isInteger(value) && value >= least;
}
function list(value) {
  return Array.isArray(value);
}
function validZone(zone) {
  try {
    new Intl.DateTimeFormat('en-CA', { timeZone: zone });
    return true;
  } catch (error) {
    return false;
  }
}

function choreProblem(chore) {
  if (!chore || !text(chore.id) || !text(chore.title)) return 'Every job needs a name.';
  const name = '“' + chore.title + '”';
  if (!CADENCE.test(chore.cadence)) return name + ' needs a how-often.';
  if (!text(chore.owner)) return name + ' needs an owner.';
  if (typeof chore.minutes !== 'number' || chore.minutes < 0) return name + ' needs its minutes.';
  if ((chore.cadence === 'daily' || chore.cadence === 'weekly') && !(list(chore.days) && chore.days.length && chore.days.every((d) => DAY_TOKENS.indexOf(d) >= 0))) return name + ' needs at least one day.';
  if (chore.cadence === 'every_days' && !whole(chore.every, 2)) return name + ' needs a number of days, two or more.';
  if (chore.cadence === 'yearly' && !isDate(chore.anchor)) return name + ' needs its first date.';
  if (/^every_\d+_weeks$/.test(chore.cadence) && !isDate(chore.anchor) && !(whole(chore.cycle_week, 1) && chore.cycle_week <= 4 && list(chore.days) && chore.days.length)) return name + ' needs a first date, or a cycle week and a day.';
  if (chore.kid && !text(chore.kid.pic)) return name + ' needs a picture.';
  return null;
}

// Returns a sentence saying what is wrong, or null when the document can be saved.
export function configProblem(config) {
  if (!config || typeof config !== 'object') return 'The settings are empty.';
  const people = config.people;
  if (!list(people) || !people.every((p) => p && text(p.id) && text(p.name) && text(p.badge) && text(p.color) && (p.kind === 'adult' || p.kind === 'kid'))) return 'Every person needs a name and a badge.';
  const ids = (kind) => people.filter((p) => p.kind === kind).map((p) => p.id).sort().join();
  const s = config.settings;
  if (!s || typeof s !== 'object') return 'The settings are missing.';
  if (!list(s.adult_order) || s.adult_order.length !== 2 || s.adult_order.slice().sort().join() !== ids('adult')) return 'The board needs exactly two grown-ups.';
  if (!list(s.kid_order) || s.kid_order.length !== 2 || s.kid_order.slice().sort().join() !== ids('kid')) return 'The board needs exactly two children.';
  if (!text(s.timezone) || !validZone(s.timezone)) return 'The time zone is not one the board knows.';
  if (!isDate(s.epoch_monday) || dayCode(s.epoch_monday) !== 'mon') return 'The first week must start on a Monday.';
  if (![s.cook_flip, s.kid_role_flip, s.helper_flip].every((f) => f === 0 || f === 1)) return 'A rotation setting is out of range.';
  if (!whole(s.helper_every_weeks, 1)) return 'Helpers need to swap every one or more weeks.';
  if (s.adult_order.indexOf(s.water_owner) < 0) return 'The Water lane needs a grown-up.';
  if (s.trash_day && DAYS.indexOf(s.trash_day) < 0) return 'The trash day is not a day of the week.';
  if (!s.recycling || !whole(s.recycling.every_weeks, 1) || (s.recycling.next_pickup && !isDate(s.recycling.next_pickup))) return 'The recycling settings are incomplete.';
  if (!s.pool || POOL_MODES.indexOf(s.pool.mode) < 0 || !s.hot_tub) return 'The pool settings are incomplete.';
  if (!s.kids || !whole(s.kids.jar_goal, 1)) return 'The jar needs a goal of one star or more.';
  if (!s.barter || !(s.barter.grit_multiplier >= 1) || !whole(s.barter.ledger_cap_credits, 0)) return 'The trade settings are incomplete.';
  if (!config.roles || !config.roles.cook || !config.roles.clean || !config.kid_roles || !config.kid_roles.table || !config.kid_roles.caly) return 'The role names are missing.';
  if (!list(config.deep_focus) || !list(config.house_rules) || !list(config.kids_reward_menu)) return 'A list is missing from the settings.';
  if (!list(config.chores) || !config.chores.length) return 'There are no jobs.';
  const seen = {};
  for (const chore of config.chores) {
    const problem = choreProblem(chore);
    if (problem) return problem;
    if (seen[chore.id]) return 'Two jobs share the id ' + chore.id + '.';
    seen[chore.id] = true;
  }
  return null;
}
