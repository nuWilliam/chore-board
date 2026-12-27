// Builds what the Today screen shows: the schedule for the day, joined with what has been checked
// off and traded. Pure: the caller reads the database and passes the rows in.

import { addDays, dayCode, longDate, shortDate, weekDates } from './dates.js';
import { TOGETHER, blocksFor, credits, floatingFor, isBlock, roster, tasksFor } from './schedule.js';

const ROUTINES = ['Morning', '', 'Before dinner', 'After dinner', 'Before bed'];

export function taskKey(period, id, slot) {
  return period + '|' + id + '|' + slot;
}

export function nameOf(config, id) {
  if (id === TOGETHER) return config.people.filter((p) => p.kind === 'kid').map((p) => p.name).join(' and ');
  const person = config.people.find((p) => p.id === id);
  return person ? person.name : id;
}

export function otherAdult(config, id) {
  return config.settings.adult_order.find((adult) => adult !== id);
}

// What `debtor` owes `creditor`, net, from the ledger totals.
function owed(totals, debtor, creditor) {
  const sum = (from, to) => totals.filter((t) => t.debtor === from && t.creditor === to).reduce((n, t) => n + t.credits, 0);
  return sum(debtor, creditor) - sum(creditor, debtor);
}

export function balanceOf(config, totals) {
  const adults = config.settings.adult_order;
  const net = owed(totals, adults[0], adults[1]);
  if (net === 0) return null;
  return net > 0 ? { debtor: adults[0], creditor: adults[1], credits: net } : { debtor: adults[1], creditor: adults[0], credits: -net };
}

// The word shown beside a job that is not an everyday one, so one list can hold both kinds.
function repeatOf(chore) {
  const weeks = /^every_(\d+)_weeks$/.exec(chore.cadence);
  if (chore.cadence === 'weekly') return 'Weekly';
  if (chore.cadence === 'every_days') return 'Every ' + chore.every + ' days';
  if (chore.cadence === 'yearly') return 'Yearly';
  return weeks ? 'Every ' + weeks[1] + ' weeks' : '';
}

// data: { checks, lastDone, trades, ledgerTotals, ledgerEntries, stars, resetVotes }
export function buildToday(config, date, data) {
  const settings = config.settings;
  const chores = config.chores;
  const who = roster(date, settings);
  const week = weekDates(date);
  const order = {};
  chores.forEach((chore, n) => { order[chore.id] = n; });

  const checks = {};
  data.checks.forEach((check) => { checks[taskKey(check.period, check.chore_id, check.slot)] = check; });
  const moved = {};
  const asked = {};
  data.trades.forEach((trade) => {
    trade.moves.forEach((move) => {
      const key = taskKey(move.period, move.id, move.slot);
      if (trade.state === 'accepted') moved[key] = move.to;
      else asked[key] = trade.id;
    });
  });

  function row(task, section) {
    const chore = task.chore;
    const key = taskKey(task.period, chore.id, task.owner);
    const check = checks[key];
    const made = {
      id: chore.id,
      slot: task.owner,
      period: task.period,
      due: task.due,
      short: chore.short || chore.title,
      title: chore.title,
      detail: chore.detail || '',
      minutes: chore.minutes,
      credits: credits(chore, settings),
      section,
      state: check ? check.state : 'open',
      holder: moved[key] || task.owner,
      from: moved[key] ? task.owner : null,
      asked: asked[key] || null,
      tradeable: chore.tradeable !== false && !chore.kid,
      water: chore.owner === 'water',
      repeat: repeatOf(chore),
      withKids: Boolean(chore.with_kids)
    };
    if (chore.kid) made.kid = { pic: chore.kid.pic, routine: chore.kid.routine || '', note: chore.kid.note || '', steps: chore.kid.steps || [] };
    return made;
  }

  const adultBlock = (task) => !task.chore.kid;
  const todays = tasksFor(date, settings, chores).concat(floatingFor(date, settings, chores, data.lastDone))
    .map((task) => row(task, task.chore.kid ? 'tile' : isBlock(task.chore) ? 'block' : 'daily'));
  const earlier = blocksFor(week.filter((d) => d < date), settings, chores).filter(adultBlock).map((task) => row(task, 'week'));
  const ahead = blocksFor(week.filter((d) => d > date), settings, chores).filter(adultBlock).map((task) => row(task, 'ahead'));
  const byFile = (a, b) => order[a.id] - order[b.id];
  const byRoutine = (a, b) => ROUTINES.indexOf(a.kid.routine) - ROUTINES.indexOf(b.kid.routine) || byFile(a, b);
  const held = (rows, id) => rows.filter((r) => r.holder === id);

  const columns = config.people.map((person) => {
    const column = { id: person.id, name: person.name, badge: person.badge, color: person.color, kind: person.kind };
    if (person.kind === 'kid') {
      column.helper = nameOf(config, who.helper[person.id]);
      column.familyJob = config.kid_roles[who.tableCaptain === person.id ? 'table' : 'caly'].label;
      column.tiles = held(todays, person.id).sort(byRoutine);
    } else {
      column.role = config.roles[who.cook === person.id ? 'cook' : 'clean'].label;
      // One list. Everyday jobs are new each day. A weekly job joins on its day and then stays
      // for the rest of the week, done or not, so a check mark on it lasts until Monday.
      column.rows = held(todays, person.id).filter((r) => r.section === 'daily').sort(byFile)
        .concat(held(earlier, person.id), held(todays, person.id).filter((r) => r.section === 'block'));
      column.ahead = held(ahead, person.id).filter((r) => r.state === 'open');
    }
    return column;
  });

  // The Water lane only moves whole: every water job from today to Sunday that is still open.
  const waterJobs = [];
  week.filter((d) => d >= date).forEach((d) => {
    tasksFor(d, settings, chores).forEach((task) => {
      const made = row(task, 'water');
      if (made.water && made.state === 'open' && !made.from && !made.asked) waterJobs.push(made);
    });
  });

  const isOpen = (move) => !checks[taskKey(move.period, move.id, move.slot)];
  const state = {
    date,
    label: longDate(date),
    sunday: dayCode(date) === 'sun',
    cook: nameOf(config, who.cook),
    clean: nameOf(config, who.clean),
    flips: shortDate(addDays(who.monday, 7)),
    jar: { count: data.stars, goal: settings.kids.jar_goal, full: data.stars >= settings.kids.jar_goal },
    starsNeedOk: Boolean(settings.kids.stars_need_grown_up_ok),
    rewards: config.kids_reward_menu,
    columns,
    together: held(todays, TOGETHER).sort(byRoutine),
    trades: data.trades.map((trade) => ({
      id: trade.id, kind: trade.kind, asker: trade.asker, other: trade.other, note: trade.note, state: trade.state,
      credits: trade.credits, canUndo: trade.state === 'accepted' && trade.moves.every(isOpen)
    })),
    ledger: {
      balance: balanceOf(config, data.ledgerTotals),
      cap: settings.barter.ledger_cap_credits,
      entries: data.ledgerEntries.map((e) => ({ day: e.at.slice(0, 10), debtor: nameOf(config, e.debtor), creditor: nameOf(config, e.creditor), credits: e.credits, note: e.note }))
    },
    water: { owner: settings.water_owner, jobs: waterJobs.map((r) => ({ id: r.id, slot: r.slot, period: r.period })), credits: waterJobs.reduce((n, r) => n + r.credits, 0) },
    houseHour: null
  };

  if (state.sunday) {
    const lastWeek = weekDates(addDays(date, -7));
    const next = roster(addDays(date, 1), settings);
    const focus = config.deep_focus.find((f) => f.cycle_week === who.cycleWeek);
    const adults = columns.filter((c) => c.kind === 'adult');
    state.houseHour = {
      focus: focus ? focus.name : '',
      today: adults.map((c) => ({ name: c.name, jobs: c.rows.filter((r) => r.section === 'block').map((r) => r.title) })),
      open: adults.map((c) => ({ name: c.name, jobs: c.rows.filter((r) => r.section === 'week' && r.state === 'open').map((r) => r.title) })),
      // A week with no check marks at all is a week the board was not in use, not a week of misses.
      skipped: data.checks.some((check) => check.day >= lastWeek[0] && check.day <= lastWeek[6])
        ? blocksFor(lastWeek, settings, chores).filter(adultBlock).map((task) => row(task, 'week'))
          .filter((r) => r.state === 'open').map((r) => ({ title: r.title, name: nameOf(config, r.holder) }))
        : [],
      next: {
        cook: nameOf(config, next.cook), clean: nameOf(config, next.clean),
        tableCaptain: nameOf(config, next.tableCaptain), calysChef: nameOf(config, next.calysChef),
        helpers: settings.kid_order.map((kid) => nameOf(config, kid) + ' with ' + nameOf(config, next.helper[kid]))
      },
      checkIn: who.cycleWeek === 1 ? { poolMode: settings.pool.enabled ? settings.pool.mode : '', votes: data.resetVotes } : null
    };
  }
  return state;
}
