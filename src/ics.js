// The calendar feed: all-day events for the jobs marked on_calendar, 26 weeks ahead. The ids are
// stable, so a calendar that refreshes the feed updates its events in place.

import { addDays, mondayOf } from './dates.js';
import { nameOf } from './board.js';
import { roster, tasksFor } from './schedule.js';

const WEEKS_AHEAD = 26;

function escapeText(text) {
  return String(text).replace(/\\/g, '\\\\').replace(/;/g, '\\;').replace(/,/g, '\\,').replace(/\r?\n/g, '\\n');
}

// Lines longer than 75 bytes are folded, as the calendar format requires.
function fold(line) {
  const bytes = new TextEncoder().encode(line);
  if (bytes.length <= 75) return line;
  const parts = [];
  let part = '';
  let size = 0;
  for (const char of line) {
    const width = new TextEncoder().encode(char).length;
    if (size + width > (parts.length ? 74 : 75)) {
      parts.push(part);
      part = '';
      size = 0;
    }
    part += char;
    size += width;
  }
  parts.push(part);
  return parts.join('\r\n ');
}

function compact(date) {
  return date.replace(/-/g, '');
}

function isDeep(chore) {
  return chore.owner === 'deep:H1' || chore.owner === 'deep:H2';
}

// One list of { uid, date, summary, description, owners } for the whole house.
function events(config, today) {
  const settings = config.settings;
  const list = [];
  const start = mondayOf(today);
  let helpers = JSON.stringify(roster(addDays(start, -7), settings).helper);
  for (let n = 0; n < WEEKS_AHEAD * 7; n += 1) {
    const date = addDays(start, n);
    const who = roster(date, settings);
    if (date === who.monday) {
      list.push({ uid: 'roles-' + date, date, owners: null, summary: 'Cook: ' + nameOf(config, who.cook) + '. Clean: ' + nameOf(config, who.clean) + '.', description: '' });
      if (JSON.stringify(who.helper) !== helpers) {
        helpers = JSON.stringify(who.helper);
        list.push({ uid: 'helpers-' + date, date, owners: null, description: '', summary: 'Helpers swap: ' + settings.kid_order.map((kid) => nameOf(config, kid) + ' with ' + nameOf(config, who.helper[kid])).join(', ') });
      }
    }
    const tasks = tasksFor(date, settings, config.chores).filter((task) => task.chore.on_calendar);
    const halves = tasks.filter((task) => isDeep(task.chore));
    if (halves.length) {
      const focus = config.deep_focus.find((f) => f.cycle_week === who.cycleWeek);
      list.push({
        uid: 'deep-' + date, date, owners: halves.map((task) => task.owner),
        summary: 'Deep focus: ' + (focus ? focus.name : halves[0].chore.title),
        description: halves.map((task) => nameOf(config, task.owner) + ': ' + task.chore.title + '. ' + task.chore.detail).join('\n')
      });
    }
    tasks.filter((task) => !isDeep(task.chore)).forEach((task) => {
      list.push({
        uid: task.chore.id + '-' + date + '-' + task.owner, date, owners: [task.owner],
        summary: nameOf(config, task.owner) + ': ' + task.chore.title, description: task.chore.detail || ''
      });
    });
  }
  return list;
}

// person: an id for one person's feed, or null for the whole house.
export function calendar(config, today, person, now) {
  const stamp = now.toISOString().replace(/[-:]/g, '').replace(/\.\d+/, '');
  const lines = [
    'BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//House//Chore board//EN', 'CALSCALE:GREGORIAN', 'METHOD:PUBLISH',
    'X-WR-CALNAME:' + escapeText(person ? 'House: ' + nameOf(config, person) : 'House')
  ];
  events(config, today).filter((event) => !person || !event.owners || event.owners.indexOf(person) >= 0).forEach((event) => {
    lines.push('BEGIN:VEVENT', 'UID:' + event.uid + '@house', 'DTSTAMP:' + stamp,
      'DTSTART;VALUE=DATE:' + compact(event.date), 'DTEND;VALUE=DATE:' + compact(addDays(event.date, 1)),
      'SUMMARY:' + escapeText(event.summary));
    if (event.description) lines.push('DESCRIPTION:' + escapeText(event.description));
    lines.push('TRANSP:TRANSPARENT', 'END:VEVENT');
  });
  lines.push('END:VCALENDAR');
  return lines.map(fold).join('\r\n') + '\r\n';
}
