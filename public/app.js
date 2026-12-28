// The Today screen. The server works out who has what; this script draws it, sends taps, and asks
// again every 30 seconds so every screen in the house shows the same thing.
(function () {
  'use strict';

  var el = UI.el;
  var button = UI.button;
  var root = document.getElementById('app');
  var WALL = location.pathname === '/wall';
  var ME = (/^\/me\/([^\/]+)$/.exec(location.pathname) || [])[1] || null;
  var DAY_NAMES = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
  var CHECK = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 12.5l4.5 4.5L19 7.5" fill="none" stroke="currentColor" stroke-width="3.2" stroke-linecap="round" stroke-linejoin="round"/></svg>';
  var S = { state: null, server: '', queue: [], sending: false, offline: '', person: recall('person') };
  var ALERTS = { asked: false, ready: false, registration: null, key: '', subscription: null };

  // ---------- Fitting the screen ----------

  // wall: the fridge. Four columns sized to the screen itself, so nothing ever scrolls.
  // desk: a wide screen. Four columns that may scroll. phone: one person at a time, which is
  // also what a person's own link shows on any size of screen.
  function mode() {
    if (WALL) return 'wall';
    return ME || window.innerWidth < 1000 ? 'phone' : 'desk';
  }
  function fit() {
    var m = mode();
    var mine = ME && S.state ? column(ME) : null;
    document.body.className = 'board ' + m + (ME ? ' solo' : '') + (mine && mine.kind === 'kid' ? ' kidview' : '');
    document.documentElement.style.fontSize = m === 'wall' ? (window.innerWidth / 67.5) + 'px' : '';
    root.style.height = m === 'wall' ? window.innerHeight + 'px' : '';
  }
  function recall(name) {
    try { return window.localStorage.getItem('chore-board:' + name); } catch (error) { return null; }
  }
  function keep(name, value) {
    try { window.localStorage.setItem('chore-board:' + name, value); } catch (error) { /* private mode: fine */ }
  }

  // ---------- Talking to the server ----------

  function load() {
    if (S.sending || S.queue.length) return;
    UI.request('GET', '/api/today', null, function (error, state) {
      if (S.sending || S.queue.length) return;
      if (error) {
        if (S.offline !== error) { S.offline = error; render(); }
        return;
      }
      accept(state);
    });
  }
  function accept(state) {
    var text = JSON.stringify(state);
    var changed = text !== S.server || S.offline;
    S.offline = '';
    S.server = text;
    S.state = state;
    if (changed) render();
    prepareAlerts();
  }
  // Shows the change at once, then saves it. One save at a time; a failed save puts things back.
  function write(method, url, data, apply, failed) {
    if (apply) { apply(); render(); }
    S.queue.push({ method: method, url: url, data: data, failed: failed });
    pump();
  }
  function pump() {
    var job;
    if (S.sending || !S.queue.length) return;
    job = S.queue.shift();
    S.sending = true;
    UI.request(job.method, job.url, job.data, function (error, state) {
      S.sending = false;
      if (error) {
        S.queue = [];
        S.state = JSON.parse(S.server);
        render();
        UI.toast(error);
        load();
        if (job.failed) job.failed();
        return;
      }
      S.server = JSON.stringify(state);
      if (!S.queue.length) { S.state = state; render(); }
      pump();
    });
  }
  function mark(rows, value) {
    write('POST', '/api/checks', { items: rows.map(function (r) { return { id: r.id, slot: r.slot, period: r.period, state: value }; }) }, function () {
      rows.forEach(function (r) { r.state = value; });
    });
  }

  // ---------- Small helpers ----------

  function column(id) {
    var i;
    for (i = 0; i < S.state.columns.length; i += 1) if (S.state.columns[i].id === id) return S.state.columns[i];
    return null;
  }
  function nameOf(id) {
    var c = column(id);
    return c ? c.name : id;
  }
  function ofKind(kind) {
    return S.state.columns.filter(function (c) { return c.kind === kind; });
  }
  function otherAdult(id) {
    return ofKind('adult').filter(function (c) { return c.id !== id; })[0];
  }
  function plural(n, word) {
    return n + ' ' + word + (n === 1 ? '' : 's');
  }
  function badge(c) {
    return el('span', { 'class': 'badge' + (c.badge.length > 2 ? ' long' : ''), text: c.badge });
  }
  // A person's colour, plus a pale wash of it for the boys' tiles.
  function colours(c) {
    var n = parseInt(c.color.slice(1), 16);
    return '--c:' + c.color + ';--t:rgba(' + (n >> 16) + ',' + ((n >> 8) & 255) + ',' + (n & 255) + ',.13)';
  }
  function progress(done, total, label) {
    return el('div', { 'class': 'progress', 'aria-label': done + ' of ' + total + ' ' + label }, [
      el('span', { 'class': 'meter' }, [el('span', { 'class': 'fill', style: 'width:' + (total ? Math.round(100 * done / total) : 0) + '%' })]),
      el('span', { 'class': 'count', text: done + ' of ' + total })
    ]);
  }
  function box() {
    var span = el('span', { 'class': 'box' });
    span.innerHTML = CHECK;
    return span;
  }

  // ---------- Grown-ups' rows ----------

  function adultRow(row) {
    var done = row.state === 'done';
    var tags = [row.minutes + ' min'];
    if (row.withKids) tags.push('With the boys');
    if (row.from) tags.push('From ' + nameOf(row.from));
    if (row.asked) tags.push('Trade asked');
    return el('div', { 'class': 'row' + (done ? ' done' : '') + (row.withKids ? ' withkids' : '') }, [
      el('button', { type: 'button', 'class': 'tick', 'aria-pressed': done ? 'true' : 'false', 'aria-label': row.title, on: { click: function () { mark([row], done ? 'open' : 'done'); } } }, [box()]),
      el('button', { type: 'button', 'class': 'what', on: { click: function () { detailSheet(row); } } }, [
        el('span', { 'class': 'short', text: row.short }),
        el('span', { 'class': 'meta' }, [row.repeat ? el('b', { text: row.repeat }) : null, (row.repeat ? ' · ' : '') + tags.join(' · ')])
      ])
    ]);
  }

  // One list: everyday jobs first, then the weekly ones, which keep their check mark all week.
  // Jobs done with the boys are shaded so they stand apart from a grown-up's own.
  function adultColumn(c) {
    return el('section', { 'class': 'col adult', style: colours(c) }, [
      el('header', { 'class': 'colhead' }, [
        badge(c),
        el('div', { 'class': 'who' }, [el('h2', { text: c.name }), el('p', { text: c.role })]),
        button('quiet trade', 'Trade', function () { tradeSheet(c.id); })
      ]),
      progress(c.rows.filter(function (r) { return r.state === 'done'; }).length, c.rows.length, 'done'),
      el('div', { 'class': 'rows' }, c.rows.length ? c.rows.map(adultRow) : [el('p', { 'class': 'empty', text: 'Nothing today.' })])
    ]);
  }

  function detailSheet(row) {
    var done = row.state === 'done';
    UI.sheet(row.title, function (panel, close) {
      if (row.detail) panel.appendChild(el('p', { text: row.detail }));
      panel.appendChild(el('p', { 'class': 'muted', text: plural(row.minutes, 'minute') + (row.tradeable ? '. Counts as ' + plural(row.credits, 'credit') + ' in a trade.' : '.') }));
      panel.appendChild(el('div', { 'class': 'actions' }, [
        button('primary', done ? 'Not done yet' : 'Done', function () { close(); mark([row], done ? 'open' : 'done'); })
      ]));
    });
  }

  // ---------- The boys' tiles ----------

  function tapTile(t) {
    if (!S.state.starsNeedOk) { mark([t], 'star'); return; }
    mark([t], t.state === 'waiting' ? 'open' : 'waiting');
  }
  // On a grown-up's own link the phone itself is the proof, so there is no sum to do.
  function grownUp(title, line, onPass) {
    var mine = ME ? column(ME) : null;
    if (mine && mine.kind === 'adult') { onPass(); return; }
    UI.gate(title, line, onPass);
  }
  function approve(who, tiles) {
    grownUp('Grown-up OK', 'This gives ' + who + ' a star for ' + plural(tiles.length, 'job') + '.', function () { mark(tiles, 'star'); });
  }
  function takeBack(t) {
    if (!S.state.starsNeedOk) { mark([t], 'open'); return; }
    grownUp('Take the star back', '“' + t.title + '” goes back to not done.', function () { mark([t], 'open'); });
  }

  // What a grown-up sees at the top of their own list while a boy is waiting for his star.
  function waitingCards() {
    var groups = ofKind('kid').map(function (c) { return { name: c.name, tiles: parts(c.tiles).waiting }; });
    groups.push({ name: ofKind('kid').map(function (c) { return c.name; }).join(' and '), tiles: parts(S.state.together).waiting, shared: true });
    return groups.filter(function (g) { return g.tiles.length; }).map(function (g) {
      return el('div', { 'class': 'offer waiting' }, [
        el('p', {}, [el('b', { text: g.name }), (g.shared ? ' finished a job they share: ' : ' finished: ') + g.tiles.map(function (t) { return t.kid.pic + ' ' + t.short; }).join(', ') + '.']),
        el('div', { 'class': 'actions' }, [
          button('primary', g.tiles.length === 1 ? 'Give the star' : 'Give ' + g.tiles.length + ' stars', function () { mark(g.tiles, 'star'); }),
          button('quiet', 'Not yet', function () { mark(g.tiles, 'open'); })
        ])
      ]);
    });
  }

  // What a boy sees when he touches a job: the picture, what to do in small steps that take
  // turns to bounce, a button to hear it read out, a big green check for done and a small X.
  function say(text) {
    var words = new window.SpeechSynthesisUtterance(text);
    words.rate = 0.9;
    window.speechSynthesis.cancel();
    window.speechSynthesis.speak(words);
  }
  function howSheet(t, owner) {
    var canSpeak = 'speechSynthesis' in window && 'SpeechSynthesisUtterance' in window;
    UI.sheet(t.title, function (panel, close) {
      var steps = t.kid.steps.map(function (step, n) {
        var gap = step.indexOf(' ');
        return el('li', {}, [
          el('span', { 'class': 'pic', 'aria-hidden': 'true', style: 'animation-delay:' + (n * 1.2) + 's;animation-duration:' + (t.kid.steps.length * 1.2) + 's', text: step.slice(0, gap) }),
          el('span', { text: step.slice(gap + 1) })
        ]);
      });
      var spoken = t.title + '. ' + t.kid.steps.map(function (step) { return step.slice(step.indexOf(' ') + 1); }).join('. ') + '.';
      var ending;
      if (t.state === 'star') {
        ending = [el('p', { 'class': 'result', text: '⭐ You did it!' }), button('quiet', 'Take the star back', function () { close(); takeBack(t); })];
      } else if (t.state === 'waiting') {
        ending = [el('p', { 'class': 'result', text: '👋 Show a grown-up' }), button('quiet', 'Not done yet', function () { close(); mark([t], 'open'); })];
      } else {
        ending = [el('button', { type: 'button', 'class': 'did', 'aria-label': 'I did it', on: { click: function () { close(); tapTile(t); } } }, [box()]), el('p', { 'class': 'result', text: 'I did it!' })];
      }
      if (owner) panel.style.cssText = colours(owner);
      [
        t.slot === 'kids' ? el('p', { 'class': 'both', text: '👦👦 A job you do together' }) : null,
        el('div', { 'class': 'bigpic', 'aria-hidden': 'true', text: t.kid.pic }),
        steps.length ? el('ol', { 'class': 'steps' }, steps) : null,
        t.kid.note ? el('p', { 'class': 'note', text: t.kid.note }) : null,
        canSpeak ? button('quiet hear', '🔊 Read it to me', function () { say(spoken); }) : null,
        el('div', { 'class': 'ending' }, ending)
      ].forEach(function (node) { if (node) panel.appendChild(node); });
      return canSpeak ? function () { window.speechSynthesis.cancel(); } : null;
    }, 'how');
  }

  function tile(t, wide, owner) {
    var waiting = t.state === 'waiting';
    return el('button', { type: 'button', 'class': 'tile' + (wide ? ' wide' : '') + (waiting ? ' waiting' : ''), 'aria-label': t.title + (waiting ? ', waiting for a grown-up' : ''), on: { click: function () { howSheet(t, owner); } } }, [
      el('span', { 'class': 'pic', 'aria-hidden': 'true', text: t.kid.pic }),
      el('span', { 'class': 'words' }, [
        el('span', { 'class': 'short', text: t.short }),
        waiting ? el('span', { 'class': 'note ask', text: 'Show a grown-up' }) : (t.kid.note ? el('span', { 'class': 'note', text: t.kid.note }) : null)
      ])
    ]);
  }
  function starChip(t) {
    return el('button', { type: 'button', 'class': 'star', 'aria-label': t.title + ', star', on: { click: function () { takeBack(t); } } }, [
      el('span', { 'aria-hidden': 'true', text: t.kid.pic }), el('span', { 'class': 'name', text: t.short }), el('i', { 'aria-hidden': 'true', text: '★' })
    ]);
  }
  function parts(tiles) {
    return {
      open: tiles.filter(function (t) { return t.state !== 'star'; }),
      waiting: tiles.filter(function (t) { return t.state === 'waiting'; }),
      stars: tiles.filter(function (t) { return t.state === 'star'; })
    };
  }

  // The stack reads down in the order of the day, morning first. On the fridge it rests on the
  // bottom of the column, so what is left stays as near small hands as it can.
  function kidColumn(c) {
    var p = parts(c.tiles);
    var stack = p.open.map(function (t) { return tile(t, false, c); });
    if (p.waiting.length) stack.push(button('ok', 'Grown-up OK', function () { approve(c.name, p.waiting); }));
    return el('section', { 'class': 'col kid', style: colours(c) }, [
      el('header', { 'class': 'colhead' }, [
        badge(c),
        el('div', { 'class': 'who' }, [el('h2', { text: c.name }), el('p', { text: 'With ' + c.helper + ' · ' + c.familyJob })])
      ]),
      progress(p.stars.length, c.tiles.length, 'stars today'),
      el('div', { 'class': 'stars' }, p.stars.map(starChip)),
      el('div', { 'class': 'stack' }, stack)
    ]);
  }

  function togetherTiles() {
    var p = parts(S.state.together);
    var names = ofKind('kid').map(function (c) { return c.name; }).join(' and ');
    var nodes = p.open.map(function (t) { return tile(t, true, null); });
    if (p.waiting.length) nodes.push(button('ok', 'Grown-up OK', function () { approve(names + ' together', p.waiting); }));
    return el('div', { 'class': 'together' }, nodes);
  }
  function togetherStars() {
    var stars = parts(S.state.together).stars;
    return stars.length ? el('div', { 'class': 'stars shared' }, [el('span', { 'class': 'label', text: 'Together' })].concat(stars.map(starChip))) : null;
  }

  // ---------- A boy's own screen ----------

  // On his own link a boy gets the whole screen: picture cards grouped by the part of the day,
  // a trail of stars to fill, the jar, and a burst of confetti each time a star lands.
  var PARTS = [['Morning', '☀️', 'Morning'], ['', '⭐', 'Today'], ['Before dinner', '🍽️', 'Before dinner'], ['After dinner', '🐾', 'After dinner'], ['Before bed', '🌙', 'Before bed']];
  var CONFETTI = ['⭐', '🎉', '✨', '🌟', '🎈'];
  var lastSeen = null;

  function celebrate(pieces) {
    var layer = el('div', { 'class': 'confetti', 'aria-hidden': 'true' });
    var i;
    for (i = 0; i < pieces; i += 1) {
      layer.appendChild(el('i', {
        text: CONFETTI[i % CONFETTI.length],
        style: 'left:' + Math.round(Math.random() * 96) + '%;animation-delay:' + (Math.random() * 0.5).toFixed(2) + 's;font-size:' + (1.4 + Math.random() * 1.6).toFixed(1) + 'rem'
      }));
    }
    document.body.appendChild(layer);
    setTimeout(function () { document.body.removeChild(layer); }, 2600);
  }
  function jarPicture() {
    var j = S.state.jar;
    var level = Math.round(58 * Math.min(1, j.count / j.goal));
    var jarButton = el('button', { type: 'button', 'class': 'jarpic' + (j.full ? ' full' : ''), 'aria-label': 'Star jar: ' + j.count + ' of ' + j.goal + ' stars', on: { click: function () {
      if (j.full) rewardSheet();
      else UI.toast(plural(j.goal - j.count, 'more star') + ' to fill the jar!');
    } } });
    jarButton.innerHTML = '<svg viewBox="0 0 60 80" aria-hidden="true"><defs><clipPath id="jar-inside"><path d="M12 16h36a6 6 0 0 1 6 6v46a8 8 0 0 1-8 8H14a8 8 0 0 1-8-8V22a6 6 0 0 1 6-6z"/></clipPath></defs>'
      + '<rect class="lid" x="15" y="3" width="30" height="9" rx="3"/>'
      + '<path class="glass" d="M12 16h36a6 6 0 0 1 6 6v46a8 8 0 0 1-8 8H14a8 8 0 0 1-8-8V22a6 6 0 0 1 6-6z"/>'
      + '<rect class="level" x="6" y="' + (76 - level) + '" width="48" height="' + level + '" clip-path="url(#jar-inside)"/>'
      + '<text x="30" y="52" text-anchor="middle">★</text></svg>';
    jarButton.appendChild(el('span', { text: j.full ? 'Full!' : j.count + ' of ' + j.goal }));
    return jarButton;
  }
  function card(t, fresh, owner) {
    var state = t.state === 'star' ? ' starred' : (t.state === 'waiting' ? ' waiting' : '');
    var shared = t.slot === 'kids';
    var status = t.state === 'star' ? 'Done!' : (t.state === 'waiting' ? 'Show a grown-up' : (shared ? '👦👦 Together' : t.kid.note));
    return el('button', { type: 'button', 'class': 'card' + state + (shared ? ' shared' : '') + (fresh ? ' fresh' : ''), 'aria-label': t.title + (state ? ',' + state : ''), on: { click: function () { howSheet(t, owner); } } }, [
      el('span', { 'class': 'pic', 'aria-hidden': 'true', text: t.kid.pic }),
      t.state === 'star' ? el('i', { 'aria-hidden': 'true', text: '★' }) : null,
      el('span', { 'class': 'short', text: t.short }),
      status ? el('span', { 'class': 'note', text: status }) : null
    ]);
  }
  function kidDay(c) {
    var tiles = c.tiles.concat(S.state.together);
    var p = parts(tiles);
    var seen = {};
    var fresh = {};
    var landed = 0;
    var nodes, trail;
    tiles.forEach(function (t) {
      var key = t.period + '|' + t.id + '|' + t.slot;
      seen[key] = t.state;
      fresh[key] = Boolean(lastSeen) && t.state === 'star' && lastSeen[key] !== 'star';
      if (fresh[key]) landed += 1;
    });
    lastSeen = seen;
    if (landed) celebrate(p.stars.length === tiles.length ? 60 : 24);

    trail = el('div', { 'class': 'trail', 'aria-label': p.stars.length + ' of ' + tiles.length + ' stars today' }, tiles.map(function (t, n) {
      return el('span', { 'class': n < p.stars.length ? 'lit' : '', 'aria-hidden': 'true', text: '★' });
    }));
    nodes = [
      el('header', { 'class': 'hero' }, [
        badge(c),
        el('div', { 'class': 'who' }, [el('h2', { text: c.name + '’s day' }), el('p', { text: 'With ' + c.helper + ' · ' + c.familyJob })]),
        jarPicture()
      ]),
      trail
    ];
    if (tiles.length && p.stars.length === tiles.length) nodes.push(el('p', { 'class': 'cheer', text: '🎉 All done, ' + c.name + '! 🎉' }));
    PARTS.forEach(function (part) {
      var mine = tiles.filter(function (t) { return t.kid.routine === part[0]; });
      if (!mine.length) return;
      nodes.push(el('section', { 'class': 'part' }, [
        el('h3', {}, [el('span', { 'aria-hidden': 'true', text: part[1] + ' ' }), part[2]]),
        el('div', { 'class': 'cards' }, mine.map(function (t) { return card(t, fresh[t.period + '|' + t.id + '|' + t.slot], c); }))
      ]));
    });
    if (p.waiting.length) nodes.push(button('ok', 'Grown-up OK (' + plural(p.waiting.length, 'job') + ')', function () { approve(c.name, p.waiting); }));
    return el('main', { 'class': 'kidday', style: colours(c) }, nodes);
  }

  // ---------- The top of the screen ----------

  function jar() {
    var j = S.state.jar;
    var fill = el('span', { 'class': 'fill', style: 'width:' + Math.min(100, Math.round(100 * j.count / j.goal)) + '%' });
    if (j.full) return button('jar full', 'The jar is full! Pick the reward', rewardSheet);
    return el('div', { 'class': 'jar', 'aria-label': 'Star jar: ' + j.count + ' of ' + j.goal + ' stars' }, [
      el('span', { 'class': 'label', text: 'Jar' }), el('span', { 'class': 'meter' }, [fill]), el('span', { 'class': 'count', text: j.count + ' of ' + j.goal })
    ]);
  }
  function rewardSheet() {
    grownUp('The jar is full', 'A grown-up picks the reward with the boys.', function () {
      UI.sheet('Pick the reward', function (panel, close) {
        S.state.rewards.forEach(function (reward) {
          panel.appendChild(button('choice', reward, function () {
            close();
            write('POST', '/api/jar', { reward: reward }, null);
            UI.toast('The jar starts again from empty. Enjoy: ' + reward);
          }));
        });
      });
    });
  }

  function strip() {
    var st = S.state;
    var mine = ME ? column(ME) : null;
    var last = recall('mine');
    var links = [];
    var roles = st.houseHour
      ? button('househour', 'House Hour: ' + (st.houseHour.focus || 'this week’s wrap-up'), houseHourSheet)
      : el('div', { 'class': 'roles' }, ['Cook: ', el('b', { text: st.cook }), '. Clean: ', el('b', { text: st.clean }), '. Flips ' + st.flips + '.']);
    if (mine) links.push(el('a', { href: '/', text: 'Everyone' }));
    else if (!WALL && last && column(last)) links.push(el('a', { href: '/me/' + last, text: column(last).name + '’s list' }));
    if (!mine || mine.kind === 'adult') links.push(el('a', { href: '/week', text: 'Week' }), el('a', { href: '/month', text: 'Month' }), button('link', 'Arrange', openArrange), el('a', { href: '/settings', text: 'Settings' }));
    if (ALERTS.subscription) links.push(button('link', 'Alerts on', alertsSheet));
    if (mine && mine.kind === 'kid') return el('header', { 'class': 'strip' }, [el('h1', { text: st.label }), el('nav', { 'class': 'links' }, links)]);
    return el('header', { 'class': 'strip' }, [el('h1', { text: st.label }), roles, jar(), el('nav', { 'class': 'links' }, links)]);
  }

  function notices() {
    var lines = [];
    var mine = ME ? column(ME) : null;
    if (S.offline) lines.push(el('div', { 'class': 'line warn', text: 'Can’t reach the saved chores, so this list may be out of date. ' + S.offline }));
    if (mine && navigator.standalone === false && !recall('icon-hint')) {
      lines.push(button('line', 'To keep ' + mine.name + '’s list on this Home Screen' + (mine.kind === 'adult' ? ' and get alerts' : '') + ': tap Share, then Add to Home Screen, and open it from the new icon. Tap here to hide this.', function () { keep('icon-hint', '1'); render(); }));
    }
    if (ALERTS.ready && !ALERTS.subscription && window.Notification.permission !== 'denied') {
      lines.push(button('line', 'Turn on alerts on this phone for when the boys finish a job', turnOnAlerts));
    }
    if (mine && mine.kind === 'kid') return lines;
    S.state.trades.filter(function (t) { return t.state === 'pending'; }).forEach(function (t) {
      lines.push(button('line', nameOf(t.asker) + ' asks to trade. Tap to answer.', function () { tradeSheet(t.other); }));
    });
    return lines;
  }

  // ---------- Alerts on a grown-up's own phone ----------

  // Alerts only exist where the phone offers them: on an iPhone that means the board was added to
  // the Home Screen and opened from its icon. Everything here is skipped anywhere else.
  function bytes(text) {
    var raw = window.atob(text.replace(/-/g, '+').replace(/_/g, '/'));
    var out = new Uint8Array(raw.length);
    var i;
    for (i = 0; i < raw.length; i += 1) out[i] = raw.charCodeAt(i);
    return out;
  }
  function sameKey(buffer, key) {
    var mine = new Uint8Array(buffer || []);
    var theirs = bytes(key);
    var i;
    if (mine.length !== theirs.length) return false;
    for (i = 0; i < mine.length; i += 1) if (mine[i] !== theirs[i]) return false;
    return true;
  }
  function register(subscription, done) {
    var sent = subscription.toJSON();
    UI.request('POST', '/api/push/subscribe', { person: ME, endpoint: sent.endpoint, p256dh: sent.keys.p256dh, auth: sent.keys.auth }, done);
  }
  function prepareAlerts() {
    var mine = ME ? column(ME) : null;
    if (ALERTS.asked || !mine || mine.kind !== 'adult') return;
    ALERTS.asked = true;
    if (!('serviceWorker' in navigator) || !('PushManager' in window) || !('Notification' in window)) return;
    UI.request('GET', '/api/push/key', null, function (error, data) {
      if (error) return;
      ALERTS.key = data.key;
      navigator.serviceWorker.register('/sw.js').then(function (registration) {
        ALERTS.registration = registration;
        return registration.pushManager.getSubscription();
      }).then(function (subscription) {
        // A subscription made for an older key can no longer be reached, so it is dropped.
        if (subscription && !sameKey(subscription.options.applicationServerKey, ALERTS.key)) return subscription.unsubscribe().then(function () { return null; });
        return subscription;
      }).then(function (subscription) {
        ALERTS.subscription = subscription;
        ALERTS.ready = true;
        if (subscription) register(subscription, function () {});
        render();
      }).then(null, function () { /* no alerts on this browser */ });
    });
  }
  function turnOnAlerts() {
    window.Notification.requestPermission().then(function (answer) {
      if (answer !== 'granted') {
        UI.toast('Alerts are turned off for the chore board in this phone’s Settings.');
        return null;
      }
      return ALERTS.registration.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: bytes(ALERTS.key) });
    }).then(function (subscription) {
      if (!subscription) { render(); return; }
      register(subscription, function (error) {
        if (!error) ALERTS.subscription = subscription;
        UI.toast(error || 'Alerts are on for this phone.');
        render();
      });
    }).then(null, function (problem) {
      UI.toast('Alerts could not be turned on: ' + (problem && problem.message ? problem.message : problem));
    });
  }
  function alertsSheet() {
    UI.sheet('Alerts', function (panel, close) {
      panel.appendChild(el('p', { text: 'This phone gets an alert when one of the boys taps a job as done.' }));
      panel.appendChild(el('div', { 'class': 'actions' }, [
        button('primary', 'Send a test alert', function () {
          close();
          UI.request('POST', '/api/push/test', { endpoint: ALERTS.subscription.endpoint }, function (error) { UI.toast(error || 'Sent. It should arrive in a few seconds.'); });
        }),
        button('quiet', 'Turn alerts off on this phone', function () {
          var gone = ALERTS.subscription;
          close();
          ALERTS.subscription = null;
          render();
          gone.unsubscribe().then(null, function () {});
          UI.request('POST', '/api/push/unsubscribe', { endpoint: gone.endpoint }, function () {});
        })
      ]));
    });
  }

  // ---------- Arranging the jobs ----------

  // One list per grown-up and one for the boys, with every job of the week in it. A job is dragged
  // by its grip or stepped with the arrows, and each move is saved as it is made. The boys' list
  // has a heading for each part of the day; a job dropped under another heading moves there.
  function openArrange() {
    grownUp('Arrange the jobs', 'Changing the order is for grown-ups.', function () {
      UI.request('GET', '/api/order', null, function (error, data) {
        if (error) { UI.toast(error); return; }
        arrangeSheet(data.lists);
      });
    });
  }
  function arrangeSheet(lists) {
    UI.sheet('Arrange the jobs', function (panel) {
      var shown = lists.filter(function (l) { return l.id === ME; })[0] || lists[0];
      var tabs = el('div', { 'class': 'tabs' });
      var list = el('ol', { 'class': 'sortable' });
      var drag = null;

      function isJob(node) { return Boolean(node) && node.hasAttribute('data-id'); }
      function heading(part) {
        var name = PARTS.filter(function (p) { return p[0] === part; })[0];
        return el('li', { 'class': 'heading', 'data-part': part, text: name[1] + ' ' + name[2] });
      }
      function line(job) {
        var grip = el('span', { 'class': 'grip', 'aria-hidden': 'true' }, [el('i')]);
        var node = el('li', { 'class': 'entry', 'data-id': job.id }, [
          grip,
          job.pic ? el('span', { 'class': 'pic', 'aria-hidden': 'true', text: job.pic }) : null,
          el('span', { 'class': 'name' }, [el('b', { text: job.short }), el('span', { 'class': 'muted', text: job.when })]),
          el('button', { type: 'button', 'class': 'step', 'aria-label': 'Move ' + job.short + ' up', text: '▲', on: { click: function () { step(node, true); } } }),
          el('button', { type: 'button', 'class': 'step', 'aria-label': 'Move ' + job.short + ' down', text: '▼', on: { click: function () { step(node, false); } } })
        ]);
        grip.addEventListener('pointerdown', function (event) { lift(node, event); });
        return node;
      }
      function draw() {
        tabs.innerHTML = '';
        lists.forEach(function (l) {
          tabs.appendChild(el('button', { type: 'button', 'aria-pressed': l === shown ? 'true' : 'false', text: l.name, on: { click: function () { shown = l; draw(); panel.scrollTop = 0; } } }));
        });
        list.innerHTML = '';
        if (shown.parts) {
          shown.parts.forEach(function (part) {
            list.appendChild(heading(part));
            shown.jobs.filter(function (j) { return j.part === part; }).forEach(function (j) { list.appendChild(line(j)); });
          });
        } else shown.jobs.forEach(function (j) { list.appendChild(line(j)); });
      }
      function reload() {
        UI.request('GET', '/api/order', null, function (error, data) {
          if (error) return;
          lists = data.lists;
          shown = lists.filter(function (l) { return l.id === shown.id; })[0] || lists[0];
          draw();
        });
      }

      // Whatever is beside the job moves around it, never the job itself: taking it out of the page
      // for a moment would make the browser drop the finger that is holding it.
      function up(node) {
        var above = node.previousElementSibling;
        if (!above || (!isJob(above) && !above.previousElementSibling)) return false;
        list.insertBefore(above, node.nextSibling);
        return true;
      }
      function down(node) {
        var below = node.nextElementSibling;
        if (!below) return false;
        list.insertBefore(below, node);
        return true;
      }
      function spot(node) {
        var above = node.previousElementSibling;
        var below = node.nextElementSibling;
        var head = above;
        while (isJob(head)) head = head.previousElementSibling;
        return {
          id: node.getAttribute('data-id'),
          after: isJob(above) ? above.getAttribute('data-id') : null,
          before: isJob(below) ? below.getAttribute('data-id') : null,
          part: head ? head.getAttribute('data-part') : null
        };
      }
      // Keeps the lists behind the tabs in step with what is on the screen, then saves the move.
      function settle(node, was) {
        var now = spot(node);
        var jobs = {};
        var part = null;
        if (now.after === was.after && now.before === was.before && now.part === was.part) return;
        shown.jobs.forEach(function (j) { jobs[j.id] = j; });
        shown.jobs = [];
        Array.prototype.forEach.call(list.children, function (item) {
          var job = jobs[item.getAttribute('data-id')];
          if (!job) { part = item.getAttribute('data-part'); return; }
          if (part !== null) job.part = part;
          shown.jobs.push(job);
        });
        write('POST', '/api/order', now, null, reload);
      }
      function step(node, upward) {
        var was = spot(node);
        var top = node.offsetTop;
        if (!(upward ? up(node) : down(node))) return;
        // The arrow stays under the finger, so it can be tapped again.
        panel.scrollTop += node.offsetTop - top;
        settle(node, was);
      }

      function lift(node, event) {
        if (drag || event.button) return;
        event.preventDefault();
        drag = { node: node, id: event.pointerId, was: spot(node), y: event.clientY, grab: event.clientY - node.getBoundingClientRect().top };
        node.classList.add('held');
        drag.timer = setInterval(scroll, 16);
        document.addEventListener('pointermove', follow);
        document.addEventListener('pointerup', drop);
        document.addEventListener('pointercancel', drop);
      }
      function place() {
        var node = drag.node;
        var top = drag.y - drag.grab - list.getBoundingClientRect().top;
        var next = node.nextElementSibling;
        var last = node.previousElementSibling;
        while (last && top < last.offsetTop + last.offsetHeight / 2 && up(node)) last = node.previousElementSibling;
        while (next && top + node.offsetHeight > next.offsetTop + next.offsetHeight / 2 && down(node)) next = node.nextElementSibling;
        node.style.transform = 'translateY(' + (top - node.offsetTop) + 'px)';
      }
      function follow(event) {
        if (event.pointerId !== drag.id) return;
        drag.y = event.clientY;
        place();
      }
      // Holding a job near the top or bottom edge scrolls the list under it.
      function scroll() {
        var edge = panel.getBoundingClientRect();
        var room = 70;
        var by = drag.y < edge.top + room ? -9 : (drag.y > edge.bottom - room ? 9 : 0);
        var from = panel.scrollTop;
        if (!by) return;
        panel.scrollTop += by;
        if (panel.scrollTop !== from) place();
      }
      function letGo() {
        clearInterval(drag.timer);
        document.removeEventListener('pointermove', follow);
        document.removeEventListener('pointerup', drop);
        document.removeEventListener('pointercancel', drop);
        drag.node.classList.remove('held');
        drag.node.style.transform = '';
        drag = null;
      }
      function drop(event) {
        var held = drag;
        if (event.pointerId !== drag.id) return;
        letGo();
        settle(held.node, held.was);
      }

      panel.appendChild(el('p', { 'class': 'muted', text: 'Drag a job by its grip, or tap the arrows. Every move is saved and shows on all the screens.' }));
      panel.appendChild(tabs);
      panel.appendChild(list);
      draw();
      return function () { if (drag) letGo(); };
    }, 'arrange');
  }

  // ---------- Trades ----------

  function when(row) {
    if (row.section === 'ahead') return DAY_NAMES[new Date(row.due + 'T12:00:00').getDay()];
    return row.section === 'week' ? 'this week' : 'today';
  }
  function offerable(c) {
    return c.rows.concat(c.ahead).filter(function (r) { return r.state === 'open' && r.tradeable && !r.asked && !r.from; });
  }
  function ask(close, request) {
    close();
    write('POST', '/api/trades', request, null);
  }
  function answer(close, id, action) {
    close();
    write('POST', '/api/trades/answer', { id: id, action: action }, null);
  }

  function tradeList(close) {
    var trades = S.state.trades;
    if (!trades.length) return null;
    return el('div', { 'class': 'block' }, [el('h3', { text: 'This week’s trades' })].concat(trades.map(function (t) {
      var actions = t.state === 'pending'
        ? [button('primary', nameOf(t.other) + ' accepts', function () { answer(close, t.id, 'accept'); }),
          button('quiet', nameOf(t.other) + ' says not now', function () { answer(close, t.id, 'decline'); }),
          button('quiet', nameOf(t.asker) + ' takes it back', function () { answer(close, t.id, 'withdraw'); })]
        : [t.canUndo ? button('quiet', 'Undo this trade', function () { answer(close, t.id, 'undo'); }) : el('span', { 'class': 'muted', text: 'Done, so it stays.' })];
      var worth = t.credits === 0 ? 'Even.' : (t.credits > 0 ? nameOf(t.asker) : nameOf(t.other)) + ' owes ' + plural(Math.abs(t.credits), 'credit') + '.';
      return el('div', { 'class': 'offer' }, [
        el('p', {}, [el('b', { text: t.state === 'pending' ? 'Asked: ' : 'Agreed: ' }), t.note + '. ' + worth]),
        el('div', { 'class': 'actions' }, actions)
      ]);
    })));
  }

  function ledgerBlock() {
    var ledger = S.state.ledger;
    var line = ledger.balance
      ? nameOf(ledger.balance.debtor) + ' owes ' + nameOf(ledger.balance.creditor) + ' ' + plural(ledger.balance.credits, 'credit') + '.'
      : 'Nobody owes anybody.';
    var history = el('details', {}, [el('summary', { text: 'History' })].concat(ledger.entries.length ? ledger.entries.map(function (e) {
      return el('p', { 'class': 'muted', text: e.day + ': ' + e.debtor + ' owed ' + e.creditor + ' ' + e.credits + '. ' + e.note + '.' });
    }) : [el('p', { 'class': 'muted', text: 'No trades yet.' })]));
    return el('div', { 'class': 'block' }, [el('p', {}, [el('b', { text: line }), ' One credit is one minute; the grittier jobs count for more. Pay it down by taking a job, never with money.']), history]);
  }

  function picker(title, rows, chosen, onPick, emptyText) {
    var list = rows.length ? rows.map(function (r) {
      var on = chosen && chosen.id === r.id && chosen.slot === r.slot && chosen.period === r.period;
      return el('button', { type: 'button', 'class': 'pick', 'aria-pressed': on ? 'true' : 'false', on: { click: function () { onPick(on ? null : r); } } }, [
        el('span', { text: r.title }), el('span', { 'class': 'muted', text: when(r) + ' · ' + plural(r.credits, 'credit') })
      ]);
    }) : [el('p', { 'class': 'muted', text: emptyText })];
    return el('div', { 'class': 'block' }, [el('h3', { text: title })].concat(list));
  }

  function tradeSheet(askerId) {
    var me = column(askerId);
    var them = otherAdult(askerId);
    var give = null;
    var take = null;
    UI.sheet('Trades', function (panel, close) {
      var body = el('div', {});
      function draw() {
        var st = S.state;
        var todays = offerable(me).filter(function (r) { return r.section === 'daily' || r.section === 'block'; });
        var actions = [];
        var ref = function (r) { return { id: r.id, slot: r.slot, period: r.period }; };
        if (give && take) actions.push(button('primary', 'Ask ' + them.name + ' to swap', function () { ask(close, { kind: 'swap', asker: me.id, give: ref(give), take: ref(take) }); }));
        if (give && !take) actions.push(button('primary', 'Ask ' + them.name + ' to take it', function () { ask(close, { kind: 'handoff', asker: me.id, give: ref(give) }); }));
        if (todays.length) actions.push(button('quiet', 'Ask ' + them.name + ' to cover ' + me.name + '’s day (' + plural(todays.length, 'job') + ')', function () { ask(close, { kind: 'cover', asker: me.id }); }));
        if (me.id === st.water.owner && st.water.jobs.length) actions.push(button('quiet', 'Hand off the Water lane for the rest of the week', function () { ask(close, { kind: 'water', asker: me.id }); }));
        body.innerHTML = '';
        [ledgerBlock(), tradeList(close),
          picker(me.name + ' gives', offerable(me), give, function (r) { give = r; draw(); }, 'Nothing open to give.'),
          picker('and takes from ' + them.name + ' (leave empty to just hand off)', offerable(them), take, function (r) { take = r; draw(); }, 'Nothing open to take.'),
          el('div', { 'class': 'actions' }, actions),
          el('p', { 'class': 'muted', text: 'Nothing moves until ' + them.name + ' accepts. A trade lasts for that day or that week only.' })
        ].forEach(function (node) { if (node) body.appendChild(node); });
      }
      panel.appendChild(body);
      draw();
    });
  }

  // ---------- Sunday's House Hour ----------

  function people(title, groups) {
    var filled = groups.filter(function (g) { return g.jobs.length; });
    if (!filled.length) return null;
    return el('div', { 'class': 'block' }, [el('h3', { text: title })].concat(filled.map(function (g) {
      return el('p', {}, [el('b', { text: g.name + ': ' }), g.jobs.join('; ') + '.']);
    })));
  }
  function houseHourSheet() {
    var hh = S.state.houseHour;
    UI.sheet('House Hour', function (panel, close) {
      var ledger = S.state.ledger;
      var nodes = [
        people('This Sunday', hh.today),
        people('Still open this week', hh.open),
        hh.skipped.length ? el('div', { 'class': 'block' }, [el('h3', { text: 'Skipped last week' }), el('p', { text: hh.skipped.map(function (s) { return s.title + ' (' + s.name + ')'; }).join('; ') + '. Nothing is added to anyone’s list.' })]) : null,
        el('div', { 'class': 'block' }, [el('h3', { text: 'Next week' }), el('p', { text: 'Cook: ' + hh.next.cook + '. Clean: ' + hh.next.clean + '. Table Captain: ' + hh.next.tableCaptain + '. Caly’s Chef: ' + hh.next.calysChef + '. ' + hh.next.helpers.join(', ') + '.' })])
      ];
      if (hh.checkIn) {
        nodes.push(el('div', { 'class': 'block' }, [
          el('h3', { text: 'Monthly check-in' }),
          el('p', { text: (ledger.balance ? nameOf(ledger.balance.debtor) + ' owes ' + nameOf(ledger.balance.creditor) + ' ' + plural(ledger.balance.credits, 'credit') + '.' : 'Nobody owes anybody.') + ' The ledger goes back to zero when you both agree.' }),
          el('div', { 'class': 'actions' }, ofKind('adult').map(function (c) {
            var voted = hh.checkIn.votes.indexOf(c.id) >= 0;
            return el('button', { type: 'button', 'class': 'quiet', disabled: voted || !ledger.balance, text: voted ? c.name + ' agreed' : c.name + ' agrees to reset', on: { click: function () { close(); write('POST', '/api/ledger/reset', { who: c.id }, null); } } });
          })),
          hh.checkIn.poolMode ? el('p', { 'class': 'muted', text: 'The pool is set to ' + hh.checkIn.poolMode.replace('_', ' ') + '. If that has changed, change it in Settings.' }) : null
        ]));
      }
      nodes.forEach(function (node) { if (node) panel.appendChild(node); });
    });
  }

  // ---------- Putting the screen together ----------

  function wallBody() {
    return el('main', { 'class': 'cols' }, ofKind('adult').map(adultColumn).concat([
      el('div', { 'class': 'boys' }, [togetherStars(), el('div', { 'class': 'pair' }, ofKind('kid').map(kidColumn)), togetherTiles()])
    ]));
  }
  function onePerson(c) {
    return c.kind === 'adult' ? [adultColumn(c)] : [kidColumn(c), togetherStars(), togetherTiles()];
  }
  function ownBody() {
    var mine = column(ME);
    if (!mine) return el('main', { 'class': 'one' }, [el('p', { 'class': 'empty', text: 'Nobody here goes by that name. ' }), el('a', { href: '/', text: 'See everyone' })]);
    return mine.kind === 'kid' ? kidDay(mine) : el('main', { 'class': 'one' }, waitingCards().concat(onePerson(mine)));
  }
  function phoneBody() {
    var chosen = column(S.person) || S.state.columns[0];
    var picker = el('div', { 'class': 'switch' }, S.state.columns.map(function (c) {
      return el('button', { type: 'button', 'aria-pressed': c.id === chosen.id ? 'true' : 'false', 'aria-label': c.name, style: colours(c), on: { click: function () { S.person = c.id; keep('person', c.id); render(); } } }, [badge(c)]);
    }));
    return el('main', { 'class': 'one' }, [picker].concat(onePerson(chosen)));
  }
  function render() {
    var nodes, body;
    if (!S.state) {
      if (S.offline) root.querySelector('.loading').textContent = S.offline;
      return;
    }
    fit();
    body = ME ? ownBody() : (mode() === 'phone' ? phoneBody() : wallBody());
    nodes = [strip()].concat(notices(), [body]);
    root.innerHTML = '';
    nodes.forEach(function (node) { root.appendChild(node); });
  }

  // Week, Month and Settings link back to whichever board this screen opened.
  document.cookie = 'home=' + encodeURIComponent(location.pathname) + '; path=/; max-age=34560000; SameSite=Lax';
  if (ME) keep('mine', ME);
  fit();
  window.addEventListener('resize', render);
  window.addEventListener('focus', load);
  window.addEventListener('pageshow', load);
  document.addEventListener('visibilitychange', function () { if (!document.hidden) load(); });
  setInterval(load, 30000);
  load();
}());
