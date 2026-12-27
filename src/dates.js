// Calendar dates are 'YYYY-MM-DD' strings in house-local time. Nothing here reads the clock
// except houseToday, which asks for the date in the house's own time zone.

const DAY_CODES = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'];
const DAY_NAMES = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const MONTH_NAMES = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const MS_PER_DAY = 86400000;

export function mod(n, m) {
  return ((n % m) + m) % m;
}

export function isDate(value) {
  return typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value) && !isNaN(dayNumber(value));
}

export function dayNumber(date) {
  const parts = date.split('-');
  return Math.round(Date.UTC(Number(parts[0]), Number(parts[1]) - 1, Number(parts[2])) / MS_PER_DAY);
}

export function fromDayNumber(n) {
  return new Date(n * MS_PER_DAY).toISOString().slice(0, 10);
}

export function addDays(date, n) {
  return fromDayNumber(dayNumber(date) + n);
}

export function daysBetween(from, to) {
  return dayNumber(to) - dayNumber(from);
}

function weekdayIndex(date) {
  return new Date(dayNumber(date) * MS_PER_DAY).getUTCDay();
}

export function dayCode(date) {
  return DAY_CODES[weekdayIndex(date)];
}

export function dayBefore(code) {
  return DAY_CODES[mod(DAY_CODES.indexOf(code) - 1, 7)];
}

export function mondayOf(date) {
  return addDays(date, -mod(weekdayIndex(date) - 1, 7));
}

export function weekDates(date) {
  const monday = mondayOf(date);
  return [0, 1, 2, 3, 4, 5, 6].map((n) => addDays(monday, n));
}

export function dayName(date) {
  return DAY_NAMES[weekdayIndex(date)];
}

export function monthName(date) {
  return MONTH_NAMES[Number(date.slice(5, 7)) - 1];
}

// 'Saturday, December 26'
export function longDate(date) {
  return dayName(date) + ', ' + monthName(date) + ' ' + Number(date.slice(8, 10));
}

// 'Mon, Jan 4'
export function shortDate(date) {
  return dayName(date).slice(0, 3) + ', ' + monthName(date).slice(0, 3) + ' ' + Number(date.slice(8, 10));
}

export function houseToday(timezone, now) {
  const parts = new Intl.DateTimeFormat('en-CA', { timeZone: timezone, year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(now || new Date());
  const pick = (type) => parts.find((p) => p.type === type).value;
  return pick('year') + '-' + pick('month') + '-' + pick('day');
}
