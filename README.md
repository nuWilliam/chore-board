# Chore board

A household chore board that runs on a kitchen screen, on phones and on tablets, all showing the
same saved list. It is one Cloudflare Worker with a D1 database. There is no build step and no
framework: the Worker works out who has what today, and each screen draws what it is given.

## Put it online

You need a free Cloudflare account and Node 20 or newer.

```bash
npm install
```

```bash
npx wrangler login
```

```bash
npx wrangler d1 create chore-board
```

That prints a `database_id`. Paste it into `wrangler.toml` in place of `PASTE-THE-ID-FROM-D1-CREATE`, then:

```bash
npx wrangler deploy
```

The board stays locked until it has a household key. Make a long random one:

```bash
openssl rand -hex 24
```

```bash
npx wrangler secret put HOUSE_KEY
```

Paste the random string when it asks. Keep it somewhere safe: it is the only password.
The database tables are created the first time the board is opened.

## Open it on each screen

`BOARD` is the address `wrangler deploy` printed. `KEY` is the household key. Opening a link once
signs that browser in for about a year.

| Screen | Link |
| --- | --- |
| The kitchen screen: everyone, sized to never scroll | `BOARD/k/KEY/wall` |
| One person's own list | `BOARD/k/KEY/me/NAME` |
| Everyone, on a phone or computer | `BOARD/k/KEY` |

`NAME` is a person's id from `chores.json` (Settings lists them under "Screens and calendars").

**On an iPhone or iPad:** open the person's link in Safari, tap Share, then Add to Home Screen.
The icon is a broom on that person's colour and opens straight to their list.

**Alerts:** a grown-up's phone can get an alert when a child taps a job as done. Open the board
from the Home Screen icon (not from Safari), tap "Turn on alerts on this phone", and allow
notifications. Needs iOS 16.4 or newer. "Alerts on" at the top of the list sends a test.

**A child's own link** fills the screen with picture cards grouped by the part of the day, a
trail of stars and the shared jar.

**A star needs a grown-up's OK.** On the kitchen screen and on a child's tablet that is a sum to
tap. On a grown-up's own list it is one tap.

## Calendars

Subscribe to these in any calendar app:

- Everyone: `BOARD/cal/KEY/house.ics`
- One person: `BOARD/cal/KEY/NAME.ics`

Calendar apps refresh subscribed feeds on their own timetable, often once or twice a day.

## Change the chores

Use Settings on any screen: people, turns, pool and hot tub, trash and recycling, the reward jar,
trade rules and every job.

`chores.json` is the built-in list. Until someone saves Settings, the board follows that file, so
a change to it shows up after the next deploy. Once Settings has been saved, Settings is the source
of truth and the file waits. "Reset Settings to the built-in list" at the bottom of Settings goes
back to the file; check marks, stars, trades and the arranged order are kept.

**Arrange**, at the top of the board, sets the order jobs show in: drag a job by its grip or tap the
arrows. The boys' list is split by part of the day, and dropping a job under another heading moves
it there. The order belongs to the job, so it follows the job when cook and clean swap, and it is
kept apart from Settings.

Home Screen icons are drawn from the colours in `chores.json`. After changing those,
run `node tools/icons.cjs` (it needs Playwright) and deploy again.

## Work on it

```bash
npx wrangler dev --var HOUSE_KEY:any-test-key
```

```bash
npm test
```

| Path | What it holds |
| --- | --- |
| `src/schedule.js` | Who has which job on which day. Pure, and covered by the tests. |
| `src/board.js` | Turns the schedule and the saved check marks into what the Today screen shows. |
| `src/order.js` | The arranged order, and the lists the Arrange screen shows. |
| `src/trades.js`, `src/ics.js`, `src/push.js` | Trades and the ledger, the calendar feed, phone alerts. |
| `src/index.js`, `src/store.js`, `src/pages.js` | Routes, the database, the server-drawn pages. |
| `public/` | The Today screen, Settings, the screen check, the stylesheet and the icons. |
| `reference/board.html` | The earlier single-file board, kept for reference only. |

`/probe` checks what a screen's browser can do and saves the answers to `/probe/results`.
