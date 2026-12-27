// The pages the server writes out whole: Week, Month, a single day, the print sheet and the probe
// results. They need no script. Today and Settings are shells that their own scripts fill in.

import { addDays, dayName, longDate, mondayOf, monthName, shortDate, weekDates } from './dates.js';
import { nameOf } from './board.js';
import { TOGETHER, eventNotes, isBlock, roster, tasksFor } from './schedule.js';

const FONTS = 'https://fonts.googleapis.com/css2?family=Fredoka:wght@500;600&family=Nunito+Sans:opsz,wght@6..12,400;6..12,600;6..12,700&display=swap';

export function esc(value) {
  return String(value).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

// app, when given, makes the page installable on a phone's Home Screen: { manifest, icon, name, color }.
function document(title, body, bodyClass, app) {
  const install = app ? '<link rel="manifest" href="' + esc(app.manifest) + '">\n<link rel="apple-touch-icon" href="' + esc(app.icon) + '">\n'
    + '<meta name="apple-mobile-web-app-capable" content="yes">\n<meta name="mobile-web-app-capable" content="yes">\n'
    + '<meta name="apple-mobile-web-app-title" content="' + esc(app.name) + '">\n<meta name="theme-color" content="' + esc(app.color) + '">\n' : '';
  return '<!DOCTYPE html>\n<html lang="en">\n<head>\n<meta charset="utf-8">\n'
    + '<meta name="viewport" content="width=device-width, initial-scale=1">\n<meta name="robots" content="noindex, nofollow">\n'
    + '<title>' + esc(title) + '</title>\n' + install + '<link rel="preconnect" href="https://fonts.googleapis.com">\n'
    + '<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>\n<link href="' + FONTS + '" rel="stylesheet">\n'
    + '<link rel="stylesheet" href="/app.css">\n</head>\n<body class="' + bodyClass + '">\n' + body + '\n</body>\n</html>\n';
}

function nav(view, current) {
  const links = [[view.home, 'Today'], ['/week', 'Week'], ['/month', 'Month'], ['/print', 'Print'], ['/settings', 'Settings']];
  return '<nav class="nav">' + links.map((link) => '<a href="' + link[0] + '"' + (link[1] === current ? ' aria-current="page"' : '') + '>' + link[1] + '</a>').join('') + '</nav>';
}

function page(view, current, title, content) {
  return document(title, nav(view, current) + '<main class="page">' + content + '</main>', 'doc');
}

export function shell(title, scripts, bodyClass, app) {
  const tags = scripts.map((src) => '<script src="' + src + '"></script>').join('\n');
  return document(title, '<div id="app"><p class="loading">Loading the chore board…</p></div>\n<div id="sheet-root"></div>\n<div id="toast-root" aria-live="polite"></div>\n' + tags, bodyClass, app);
}

export function notice(title, lines) {
  return document(title, '<main class="page notice"><h1>' + esc(title) + '</h1>' + lines.map((line) => '<p>' + line + '</p>').join('') + '</main>', 'doc');
}

function colorOf(config, id) {
  const person = config.people.find((p) => p.id === id);
  return person ? person.color : '#5b6470';
}

function rolesLine(config, date) {
  const who = roster(date, config.settings);
  const focus = config.deep_focus.find((f) => f.cycle_week === who.cycleWeek);
  const kids = config.settings.kid_order;
  return '<p class="roles"><b>Cook:</b> ' + esc(nameOf(config, who.cook)) + '. <b>Clean:</b> ' + esc(nameOf(config, who.clean)) + '. '
    + '<b>' + esc(config.kid_roles.table.label) + ':</b> ' + esc(nameOf(config, who.tableCaptain)) + '. '
    + '<b>' + esc(config.kid_roles.caly.label) + ':</b> ' + esc(nameOf(config, who.calysChef)) + '. '
    + '<b>Helpers:</b> ' + kids.map((kid) => esc(nameOf(config, kid) + ' with ' + nameOf(config, who.helper[kid]))).join(', ') + '. '
    + (focus ? '<b>Sunday deep focus:</b> ' + esc(focus.name) + '.' : '') + '</p>';
}

function pager(base, earlier, now, later, label) {
  return '<div class="pager"><a href="' + base + earlier + '">‹ Earlier</a><a href="' + base + now + '">' + label + '</a><a href="' + base + later + '">Later ›</a></div>';
}

function jobLine(task) {
  const chore = task.chore;
  const text = esc(chore.short || chore.title);
  if (chore.kid) return '<li class="' + (task.owner === TOGETHER ? 'pic together' : 'pic') + '"><span>' + esc(chore.kid.pic) + '</span> ' + text + '</li>';
  return '<li' + (isBlock(chore) ? ' class="block"' : '') + '>' + text + '</li>';
}

// Jobs for one person on one day. The boys' shared tiles show in both of their cells.
function jobsOf(tasks, person) {
  return tasks.filter((task) => task.owner === person.id || (person.kind === 'kid' && task.owner === TOGETHER));
}

export function weekPage(config, view, date, today) {
  const monday = mondayOf(date);
  const head = config.people.map((p) => '<th style="--c:' + esc(p.color) + '">' + esc(p.name) + '</th>').join('');
  const rows = weekDates(date).map((day) => {
    const tasks = tasksFor(day, config.settings, config.chores);
    const cells = config.people.map((p) => '<td><ul>' + jobsOf(tasks, p).map(jobLine).join('') + '</ul></td>').join('');
    return '<tr' + (day === today ? ' class="now"' : '') + '><th><a href="/day/' + day + '">' + dayName(day).slice(0, 3) + '<br>' + esc(monthName(day).slice(0, 3)) + ' ' + Number(day.slice(8)) + '</a></th>' + cells + '</tr>';
  }).join('');
  const notes = eventNotes(config.settings, config.chores);
  const water = notes.length ? '<h2>When it happens</h2><ul class="plain">' + notes.map((c) => '<li><b>' + esc(c.title) + '.</b> ' + esc(c.detail) + '</li>').join('') + '</ul>' : '';
  const rules = '<h2>House rules</h2><ul class="plain">' + config.house_rules.map((rule) => '<li>' + esc(rule) + '</li>').join('') + '</ul>';
  return page(view, 'Week', 'Week of ' + shortDate(monday),
    '<header class="pagehead"><h1>Week of ' + esc(shortDate(monday)) + '</h1>' + pager('/week?d=', addDays(monday, -7), today, addDays(monday, 7), 'This week') + '</header>'
    + rolesLine(config, date) + '<p class="hint">Bold jobs are this week’s blocks: they can be done any day that week.</p>'
    + '<div class="scroll"><table class="week"><thead><tr><th></th>' + head + '</tr></thead><tbody>' + rows + '</tbody></table></div>' + water + rules);
}

function shiftMonth(month, by) {
  const index = Number(month.slice(0, 4)) * 12 + Number(month.slice(5, 7)) - 1 + by;
  return Math.floor(index / 12) + '-' + String((index % 12) + 101).slice(1);
}

export function monthPage(config, view, month, today) {
  const first = month + '-01';
  const cells = [];
  for (let day = mondayOf(first); day.slice(0, 7) <= month || cells.length % 7 !== 0; day = addDays(day, 1)) {
    const who = roster(day, config.settings);
    const chips = tasksFor(day, config.settings, config.chores).filter((task) => isBlock(task.chore) && !task.chore.kid)
      .map((task) => '<span class="chip" style="--c:' + esc(colorOf(config, task.owner)) + '">' + esc(task.chore.short || task.chore.title) + '</span>');
    if (day === who.monday) chips.unshift('<span class="chip flip">Cook: ' + esc(nameOf(config, who.cook)) + '</span>');
    const classes = (day.slice(0, 7) === month ? '' : ' out') + (day === today ? ' now' : '');
    cells.push('<a class="cell' + classes + '" href="/day/' + day + '"><b>' + Number(day.slice(8)) + '</b>' + chips.join('') + '</a>');
  }
  const title = monthName(first) + ' ' + month.slice(0, 4);
  const legend = config.people.filter((p) => p.kind === 'adult').map((p) => '<span class="chip" style="--c:' + esc(p.color) + '">' + esc(p.name) + '</span>').join(' ');
  return page(view, 'Month', title,
    '<header class="pagehead"><h1>' + esc(title) + '</h1>' + pager('/month?m=', shiftMonth(month, -1), today.slice(0, 7), shiftMonth(month, 1), 'This month') + '</header>'
    + '<p class="hint">Weekly blocks, Water jobs, the deep focus and seasonal jobs. Tap a day for its full list. ' + legend + '</p>'
    + '<div class="month">' + ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'].map((d) => '<span class="dow">' + d + '</span>').join('') + cells.join('') + '</div>');
}

export function dayPage(config, view, date, today) {
  const tasks = tasksFor(date, config.settings, config.chores);
  const sections = config.people.map((p) => {
    const jobs = jobsOf(tasks, p).map((task) => {
      const chore = task.chore;
      const lead = chore.kid ? esc(chore.kid.pic) + ' ' : '';
      const note = chore.kid ? chore.kid.note : chore.detail;
      return '<li><b>' + lead + esc(chore.title) + '</b> <span class="min">' + chore.minutes + ' min</span>' + (note ? '<br><span class="detail">' + esc(note) + '</span>' : '') + '</li>';
    }).join('');
    return '<section class="person" style="--c:' + esc(p.color) + '"><h2>' + esc(p.name) + '</h2><ul class="plain">' + (jobs || '<li>Nothing scheduled.</li>') + '</ul></section>';
  }).join('');
  return page(view, '', longDate(date),
    '<header class="pagehead"><h1>' + esc(longDate(date)) + '</h1>' + pager('/day/', addDays(date, -1), today, addDays(date, 1), 'Today') + '</header>'
    + rolesLine(config, date) + '<div class="people">' + sections + '</div>');
}

// Next week on one sheet for the fridge door.
export function printPage(config, view, today) {
  const monday = addDays(mondayOf(today), 7);
  const days = weekDates(monday);
  const byDay = days.map((day) => tasksFor(day, config.settings, config.chores));
  const adults = config.people.filter((p) => p.kind === 'adult');
  const kids = config.people.filter((p) => p.kind === 'kid');
  const adultRows = days.map((day, n) => '<tr><th>' + dayName(day).slice(0, 3) + ' ' + Number(day.slice(8)) + '</th>' + adults.map((p) => {
    const blocks = byDay[n].filter((task) => task.owner === p.id && isBlock(task.chore));
    return '<td>' + blocks.map((task) => esc(task.chore.title) + ' <span class="min">' + task.chore.minutes + '</span>').join('<br>') + '</td>';
  }).join('') + '</tr>').join('');
  const dailies = adults.map((p) => {
    const seen = {};
    const titles = [];
    byDay.forEach((tasks) => tasks.forEach((task) => {
      if (task.owner === p.id && !isBlock(task.chore) && !seen[task.chore.id]) {
        seen[task.chore.id] = true;
        titles.push(esc(task.chore.short || task.chore.title));
      }
    }));
    return '<td>' + titles.join(' · ') + '</td>';
  }).join('');
  const kidRows = days.map((day, n) => '<tr><th>' + dayName(day).slice(0, 3) + '</th>' + kids.map((p) => '<td class="pics">'
    + jobsOf(byDay[n], p).map((task) => '<span title="' + esc(task.chore.title) + '">' + esc(task.chore.kid.pic) + '</span>').join(' ') + '</td>').join('') + '</tr>').join('');
  const heads = (people) => people.map((p) => '<th>' + esc(p.name) + '</th>').join('');
  return document('Week of ' + shortDate(monday),
    nav(view, 'Print') + '<main class="page sheet"><h1>Week of ' + esc(shortDate(monday)) + '</h1>' + rolesLine(config, monday)
    + '<table class="print"><thead><tr><th></th>' + heads(adults) + '</tr></thead><tbody><tr><th>Every day</th>' + dailies + '</tr>' + adultRows + '</tbody></table>'
    + '<table class="print kids"><thead><tr><th></th>' + heads(kids) + '</tr></thead><tbody>' + kidRows + '</tbody></table>'
    + '<p class="hint screen-only">Use the browser’s Print to put this on paper.</p></main>', 'doc printable');
}

function mark(value) {
  if (value === true) return '<td class="pass">yes</td>';
  if (value === false) return '<td class="fail">no</td>';
  return '<td>' + esc(value == null ? '' : value) + '</td>';
}

export function probeResultsPage(view, rows) {
  if (!rows.length) return page(view, '', 'Probe results', '<h1>Probe results</h1><p>Nothing yet. Open <a href="/probe">/probe</a> on the fridge and on a phone.</p>');
  const keys = [];
  rows.forEach((row) => Object.keys(row.result).forEach((key) => { if (key !== 'emoji' && keys.indexOf(key) < 0) keys.push(key); }));
  const head = '<tr><th>When (UTC)</th>' + rows.map((row) => '<th>' + esc(row.at.slice(0, 16).replace('T', ' ')) + '</th>').join('') + '</tr>';
  const body = '<tr><th>Browser</th>' + rows.map((row) => '<td class="ua">' + esc(row.ua) + '</td>').join('') + '</tr>'
    + keys.map((key) => '<tr><th>' + esc(key) + '</th>' + rows.map((row) => mark(row.result[key])).join('') + '</tr>').join('')
    + '<tr><th>Pictures that failed</th>' + rows.map((row) => '<td>' + esc((row.result.emoji || []).filter((e) => !e.ok).map((e) => e.pic).join(' ') || 'none') + '</td>').join('') + '</tr>';
  return page(view, '', 'Probe results', '<h1>Probe results</h1><div class="scroll"><table class="probe"><thead>' + head + '</thead><tbody>' + body + '</tbody></table></div>');
}
