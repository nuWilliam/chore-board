// The order the grown-ups arranged the jobs in. It is kept apart from Settings, so arranging does
// not stop the board following the chore file, and it outlives a reset. The order belongs to the
// job, not the person: when cook and clean swap, each list comes across in the order it was given.
//
// saved: { ids: every job in order, parts: { job id: the part of the day a boy's job was moved to } }

import { dayCode, weekDates } from './dates.js';
import { ROUTINES, TOGETHER, applies, isBlock, ownersOf, repeatOf, roster, tasksFor } from './schedule.js';

const DAY_NAMES = { mon: 'Mon', tue: 'Tue', wed: 'Wed', thu: 'Thu', fri: 'Fri', sat: 'Sat', sun: 'Sun' };

// Before anyone arranges them: everyday jobs, then the longer ones, then the boys'.
function builtInOrder(chores) {
  const group = (chore) => (chore.kid ? 2 : isBlock(chore) ? 1 : 0);
  return [0, 1, 2].reduce((all, n) => all.concat(chores.filter((chore) => group(chore) === n)), []);
}

// The settings with the jobs in their arranged order. A job added since goes after the one it
// would have followed anyway.
export function arrange(config, saved) {
  const byId = {};
  const parts = saved.parts || {};
  config.chores.forEach((chore) => { byId[chore.id] = chore; });
  const ids = (saved.ids || []).filter((id) => byId[id]);
  let before = null;
  builtInOrder(config.chores).forEach((chore) => {
    if (ids.indexOf(chore.id) < 0) ids.splice(ids.indexOf(before) + 1, 0, chore.id);
    before = chore.id;
  });
  return Object.assign({}, config, {
    chores: ids.map((id) => (byId[id].kid && id in parts
      ? Object.assign({}, byId[id], { kid: Object.assign({}, byId[id].kid, { routine: parts[id] }) })
      : byId[id]))
  });
}

// One job dropped somewhere new: right after one job, or right before another when it now leads.
// config is already arranged. Returns what to save, or null when the move makes no sense.
export function moveJob(config, saved, move) {
  const chore = config.chores.find((c) => c.id === move.id);
  const known = (id) => id !== move.id && config.chores.some((c) => c.id === id);
  if (!chore || (move.after && !known(move.after)) || (move.before && !known(move.before))) return null;
  if (chore.kid && ROUTINES.indexOf(move.part) < 0) return null;
  const parts = Object.assign({}, saved.parts);
  let ids = config.chores.map((c) => c.id);
  if (move.after || move.before) {
    ids = ids.filter((id) => id !== move.id);
    ids.splice(move.after ? ids.indexOf(move.after) + 1 : ids.indexOf(move.before), 0, move.id);
  }
  if (chore.kid) parts[move.id] = move.part;
  return { ids, parts };
}

// Settings can change a boy's part of the day too. Whichever was changed last holds.
export function afterSettings(config, saved) {
  const parts = {};
  config.chores.forEach((chore) => {
    if (chore.kid && chore.id in (saved.parts || {})) parts[chore.id] = chore.kid.routine || '';
  });
  return Object.assign({}, saved, { parts });
}

// What the Arrange screen lists: each grown-up's jobs for the whole week, then the boys' together,
// since most of theirs are the same job.
export function arrangeLists(config, date) {
  const { settings, people } = config;
  const who = roster(date, settings);
  const days = {};
  weekDates(date).forEach((day) => tasksFor(day, settings, config.chores).forEach((task) => {
    const list = days[task.chore.id] = days[task.chore.id] || [];
    if (list.indexOf(dayCode(day)) < 0) list.push(dayCode(day));
  }));
  const jobs = config.chores.filter((chore) => days[chore.id] || (chore.cadence === 'every_days' && applies(chore, settings)));

  function line(chore) {
    const on = days[chore.id] || [];
    const named = on.length === 7 ? 'Every day' : on.map((code) => DAY_NAMES[code]).join(', ');
    return { id: chore.id, short: chore.short || chore.title, when: [repeatOf(chore), chore.cadence === 'every_days' ? '' : named].filter(Boolean).join(' · ') };
  }
  function boys(chore) {
    const owners = ownersOf(chore, who, settings);
    const holder = owners[0] === TOGETHER ? 'Together' : owners.length > 1 ? 'Each boy' : people.find((p) => p.id === owners[0]).name;
    const made = line(chore);
    return Object.assign(made, { when: holder + ' · ' + made.when, pic: chore.kid.pic, part: chore.kid.routine || '' });
  }

  return people.filter((p) => p.kind === 'adult').map((p) => ({
    id: p.id, name: p.name, jobs: jobs.filter((chore) => !chore.kid && ownersOf(chore, who, settings).indexOf(p.id) >= 0).map(line)
  })).concat({
    id: TOGETHER, name: 'The boys', parts: ROUTINES,
    jobs: jobs.filter((chore) => chore.kid).map(boys).sort((a, b) => ROUTINES.indexOf(a.part) - ROUTINES.indexOf(b.part))
  });
}
