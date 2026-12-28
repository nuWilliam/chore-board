// Settings. It edits the same document the board was seeded from and saves it whole.
(function () {
  'use strict';

  var el = UI.el;
  var button = UI.button;
  var root = document.getElementById('app');
  var D = null;
  var trashDayAtLoad = '';
  var DAYS = [['mon', 'Mon'], ['tue', 'Tue'], ['wed', 'Wed'], ['thu', 'Thu'], ['fri', 'Fri'], ['sat', 'Sat'], ['sun', 'Sun']];
  var TOKENS = [['@trash_eve', 'The night before trash day'], ['@trash_day', 'Trash day'], ['@recycling_eve', 'The night before recycling']];
  var ROUTINES = [['', 'Any time'], ['Morning', 'Morning'], ['Before dinner', 'Before dinner'], ['After dinner', 'After dinner'], ['Before bed', 'Before bed']];
  var KINDS = [
    ['daily', 'On set days. Gone at midnight if not done.'],
    ['weekly', 'A weekly block. Open all week from its day.'],
    ['every_days', 'Every few days, counted from when it was last done'],
    ['cycle', 'Every four weeks, in one week of the cycle'],
    ['weeks', 'Every so many weeks, from a date'],
    ['yearly', 'Once a year, from a date'],
    ['event', 'When it happens. A note, never scheduled.']
  ];
  var GROUPS = [
    ['Every day', function (c) { return !c.kid && (c.cadence === 'daily' || c.cadence === 'every_days'); }],
    ['Every week', function (c) { return !c.kid && c.cadence === 'weekly'; }],
    ['Every four weeks, seasonal and yearly', function (c) { return !c.kid && (/^every_\d+_weeks$/.test(c.cadence) || c.cadence === 'yearly'); }],
    ['When it happens', function (c) { return !c.kid && c.cadence === 'event'; }],
    ['The boys’ tiles', function (c) { return Boolean(c.kid); }]
  ];

  // ---------- Form pieces ----------

  function field(label, input, wide) {
    return el('label', { 'class': 'field' + (wide ? ' wide' : '') }, [el('span', { text: label }), input]);
  }
  function text(obj, key, onChange) {
    return el('input', { type: 'text', value: obj[key] == null ? '' : obj[key], on: { input: function (e) { obj[key] = e.target.value; if (onChange) onChange(); } } });
  }
  function number(obj, key, least) {
    return el('input', { type: 'number', min: String(least), step: 'any', value: obj[key], on: { input: function (e) { obj[key] = Number(e.target.value); } } });
  }
  function date(obj, key) {
    return el('input', { type: 'date', value: obj[key] || '', on: { input: function (e) { obj[key] = e.target.value; } } });
  }
  function select(value, options, onChange) {
    return el('select', { on: { change: function (e) { onChange(e.target.value); } } }, options.map(function (o) {
      return el('option', { value: o[0], selected: o[0] === value, text: o[1] });
    }));
  }
  function check(label, on, onChange) {
    return el('label', { 'class': 'checkline' }, [el('input', { type: 'checkbox', checked: on, on: { change: function (e) { onChange(e.target.checked); } } }), label]);
  }
  function lines(list) {
    return el('textarea', { value: list.join('\n'), on: { input: function (e) {
      var kept = e.target.value.split('\n').map(function (line) { return line.trim(); }).filter(function (line) { return line; });
      list.length = 0;
      kept.forEach(function (line) { list.push(line); });
    } } });
  }
  function card(title, children) {
    return el('section', { 'class': 'card' }, [el('h2', { text: title })].concat(children));
  }
  function person(id) {
    return D.config.people.filter(function (p) { return p.id === id; })[0];
  }
  function ofKind(kind) {
    return D.config.people.filter(function (p) { return p.kind === kind; });
  }
  // ---------- Sections ----------

  function confirmCard() {
    var s = D.config.settings;
    var asks = s.confirm_on_first_run || [];
    if (!asks.length) return null;
    return card('Please confirm', asks.map(function (ask) {
      return el('div', { 'class': 'prompt' }, [el('p', { text: ask }), button('quiet', 'Yes, that’s right', function () {
        s.confirm_on_first_run = asks.filter(function (a) { return a !== ask; });
        render();
      })]);
    }).concat([el('p', { 'class': 'hint', text: 'If one is wrong, change it below, then tap Yes. These go away once saved.' })]));
  }

  function peopleCard() {
    return card('People', [el('div', { 'class': 'fields' }, D.config.people.map(function (p) {
      return el('div', { 'class': 'fields' }, [field(p.id + ': name', text(p, 'name')), field('Badge', text(p, 'badge'))]);
    }))]);
  }

  // Each rotation is a flip: swapping it now moves this week's turn to the other person.
  function turn(label, flipKey, holder, partner) {
    var s = D.config.settings;
    return el('div', { 'class': 'statusline' }, [
      el('p', {}, [label + ' ', el('b', { text: person(D.who[holder]).name })]),
      button('quiet', 'Swap', function () {
        var held = D.who[holder];
        s[flipKey] = 1 - s[flipKey];
        D.who[holder] = D.who[partner];
        D.who[partner] = held;
        render();
      })
    ]);
  }
  function rolesCard() {
    var s = D.config.settings;
    var kids = s.kid_order;
    return card('This week’s turns', [
      turn('Cooking this week:', 'cook_flip', 'cook', 'clean'),
      turn(D.config.kid_roles.table.label + ' this week:', 'kid_role_flip', 'tableCaptain', 'calysChef'),
      el('div', { 'class': 'statusline' }, [
        el('p', {}, [person(kids[0]).name + '’s helper: ', el('b', { text: person(D.who.helper[kids[0]]).name }), '. ' + person(kids[1]).name + '’s helper: ', el('b', { text: person(D.who.helper[kids[1]]).name }), '.']),
        button('quiet', 'Swap', function () {
          var first = D.who.helper[kids[0]];
          s.helper_flip = 1 - s.helper_flip;
          D.who.helper[kids[0]] = D.who.helper[kids[1]];
          D.who.helper[kids[1]] = first;
          render();
        })
      ]),
      el('div', { 'class': 'fields' }, [
        field('Helpers swap every (weeks)', number(s, 'helper_every_weeks', 1)),
        field('Water lane (pool and hot tub)', select(s.water_owner, ofKind('adult').map(function (p) { return [p.id, p.name]; }), function (v) { s.water_owner = v; }))
      ]),
      el('p', { 'class': 'hint', text: 'Cook and clean, and the boys’ family jobs, flip every Monday.' })
    ]);
  }

  function waterCard() {
    var s = D.config.settings;
    return card('Pool and hot tub', [el('div', { 'class': 'fields' }, [
      check('We have a pool', s.pool.enabled, function (on) { s.pool.enabled = on; }),
      field('Pool mode', select(s.pool.mode, [['winter_hold', 'Winter hold'], ['resurface', 'Being resurfaced: no pool jobs'], ['swim', 'Swim season']], function (v) { s.pool.mode = v; })),
      check('The hot tub is in use', s.hot_tub.enabled, function (on) { s.hot_tub.enabled = on; })
    ]), el('p', { 'class': 'hint', text: 'Swim season also gives the yard, patio and bins to the grown-up who does not have the Water lane.' })]);
  }

  function trashCard() {
    var s = D.config.settings;
    var prompts = [];
    if (!s.trash_day) prompts.push('Set a trash day to put the bins on the board.');
    else if (s.trash_day !== trashDayAtLoad) prompts.push('The trash day changed. Check the next recycling pickup date too.');
    return card('Trash and recycling', prompts.map(function (p) { return el('p', { 'class': 'prompt', text: p }); }).concat([el('div', { 'class': 'fields' }, [
      field('Trash pickup day', select(s.trash_day || '', [['', 'None']].concat(DAYS), function (v) { s.trash_day = v; render(); })),
      check('Recycling is picked up', s.recycling.enabled, function (on) { s.recycling.enabled = on; }),
      field('Recycling every (weeks)', number(s.recycling, 'every_weeks', 1)),
      field('Next recycling pickup', date(s.recycling, 'next_pickup'))
    ])]));
  }

  function kidsCard() {
    var k = D.config.settings.kids;
    return card('The boys', [el('div', { 'class': 'fields' }, [
      check('A star needs a grown-up’s OK', k.stars_need_grown_up_ok, function (on) { k.stars_need_grown_up_ok = on; }),
      field('Stars to fill the jar', number(k, 'jar_goal', 1)),
      field('Rewards when the jar is full, one per line', lines(D.config.kids_reward_menu), true)
    ])]);
  }

  function tradeCard() {
    var b = D.config.settings.barter;
    return card('Trades', [el('div', { 'class': 'fields' }, [
      field('Grittier jobs count for (times)', number(b, 'grit_multiplier', 1)),
      field('Most credits one of you can owe', number(b, 'ledger_cap_credits', 0))
    ])]);
  }

  function rulesCard() {
    return card('House rules', [field('One per line. They show on the Week screen.', lines(D.config.house_rules), true)]);
  }

  // ---------- Jobs ----------

  function ownerOptions() {
    var roles = D.config.kid_roles;
    return D.config.people.map(function (p) { return [p.id, p.name]; }).concat([
      ['role:cook', 'Whoever cooks this week'], ['role:clean', 'Whoever cleans this week'],
      ['water', 'The Water lane’s owner'], ['non_water_adult', 'The grown-up without the Water lane'],
      ['deep:H1', 'Deep focus, first half'], ['deep:H2', 'Deep focus, second half'], ['both_adults', 'Both grown-ups, one each'],
      ['each_kid', 'Each boy, one each'], ['kidrole:table', roles.table.label], ['kidrole:caly', roles.caly.label], ['kids_together', 'Both boys together']
    ]);
  }
  function forKids(owner) {
    var p = person(owner);
    return (p && p.kind === 'kid') || owner === 'each_kid' || owner === 'kids_together' || owner.indexOf('kidrole:') === 0;
  }
  function kindOf(c) {
    if (/^every_\d+_weeks$/.test(c.cadence)) return c.anchor ? 'weeks' : 'cycle';
    return c.cadence;
  }
  function setKind(c, kind) {
    delete c.anchor; delete c.cycle_week; delete c.every; delete c.days;
    c.cadence = kind;
    if (kind === 'daily' || kind === 'weekly') c.days = ['mon'];
    if (kind === 'every_days') c.every = 3;
    if (kind === 'cycle') { c.cadence = 'every_4_weeks'; c.cycle_week = 1; c.days = ['sun']; }
    if (kind === 'weeks') { c.cadence = 'every_13_weeks'; c.anchor = D.today; }
    if (kind === 'yearly') c.anchor = D.today;
  }
  function weeksOf(c) {
    return Number(/^every_(\d+)_weeks$/.exec(c.cadence)[1]);
  }
  function dayBoxes(c, choices) {
    return el('div', { 'class': 'days' }, choices.map(function (d) {
      return check(d[1], c.days.indexOf(d[0]) >= 0, function (on) {
        c.days = c.days.filter(function (x) { return x !== d[0]; });
        if (on) c.days.push(d[0]);
      });
    }));
  }
  function needs(c, flag) {
    return (c.requires || []).indexOf(flag) >= 0;
  }
  function setNeed(c, flag, on) {
    c.requires = (c.requires || []).filter(function (f) { return f !== flag; });
    if (on) c.requires.push(flag);
  }
  function poolMode(c) {
    var found = (c.requires || []).filter(function (f) { return f.indexOf('pool.mode=') === 0; })[0];
    return found ? found.slice(10) : '';
  }

  function jobFields(c, redraw) {
    var kind = kindOf(c);
    // The short name follows the name until it is given its own.
    var follows = c.short === c.title;
    var shortName = text(c, 'short', function () { follows = false; });
    var name = text(c, 'title', function () { if (follows) { c.short = c.title; shortName.value = c.title; } });
    var when = [field('How often', select(kind, KINDS, function (v) { setKind(c, v); redraw(); }), true)];
    if (kind === 'daily' || kind === 'weekly') when.push(field('Days', dayBoxes(c, DAYS.concat(TOKENS)), true));
    if (kind === 'every_days') when.push(field('Every (days)', number(c, 'every', 2)));
    if (kind === 'cycle') {
      when.push(field('Week of the four-week cycle', select(String(c.cycle_week), [['1', 'Week 1'], ['2', 'Week 2'], ['3', 'Week 3'], ['4', 'Week 4']], function (v) { c.cycle_week = Number(v); })));
      when.push(field('Day', select(c.days[0], DAYS.concat([TOKENS[1]]), function (v) { c.days = [v]; })));
    }
    if (kind === 'weeks') when.push(field('Every (weeks)', el('input', { type: 'number', min: '1', value: weeksOf(c), on: { input: function (e) { c.cadence = 'every_' + Math.max(1, Math.round(Number(e.target.value))) + '_weeks'; } } })));
    if (kind === 'weeks' || kind === 'yearly') when.push(field('First on', date(c, 'anchor')));

    var who = [field('Whose job', select(c.owner, ownerOptions(), function (v) {
      c.owner = v;
      if (forKids(v)) { c.kid = c.kid || { pic: '⭐', routine: '', note: '', steps: [] }; c.tradeable = false; delete c.owner_swim; delete c.with_kids; }
      else delete c.kid;
      redraw();
    }))];
    if (c.kid) {
      who.push(field('Picture (one emoji)', text(c.kid, 'pic')));
      who.push(field('Part of the day', select(c.kid.routine || '', ROUTINES, function (v) { c.kid.routine = v; })));
      who.push(field('Note for the grown-up', text(c.kid, 'note'), true));
      c.kid.steps = c.kid.steps || [];
      who.push(field('What to do, one step per line, each starting with a picture', lines(c.kid.steps), true));
    } else {
      who.push(field('In swim season instead', select(c.owner_swim || '', [['', 'The same person']].concat(ownerOptions().filter(function (o) { return !forKids(o[0]); })), function (v) {
        if (v) c.owner_swim = v; else delete c.owner_swim;
      })));
      who.push(field('What it covers', text(c, 'detail'), true));
    }

    return el('div', {}, [
      el('div', { 'class': 'fields' }, [field('Name', name), field('Short name for the board', shortName), field('Minutes', number(c, 'minutes', 0))].concat(when, who)),
      c.kid ? null : el('div', { 'class': 'days' }, [
        check('Done with the boys (shaded on the list)', Boolean(c.with_kids), function (on) { c.with_kids = on; }),
        check('A gritty job (counts for more in a trade)', Boolean(c.grit), function (on) { c.grit = on; }),
        check('Can be traded', c.tradeable !== false, function (on) { c.tradeable = on; }),
        check('Show on the calendar', Boolean(c.on_calendar), function (on) { c.on_calendar = on; }),
        check('Only with a pool', needs(c, 'pool.enabled'), function (on) { setNeed(c, 'pool.enabled', on); }),
        check('Only with the hot tub in use', needs(c, 'hot_tub.enabled'), function (on) { setNeed(c, 'hot_tub.enabled', on); })
      ]),
      c.kid ? null : el('div', { 'class': 'fields' }, [field('Only in this pool mode', select(poolMode(c), [['', 'Any'], ['winter_hold', 'Winter hold'], ['swim', 'Swim season'], ['resurface', 'Being resurfaced']], function (v) {
        c.requires = (c.requires || []).filter(function (f) { return f.indexOf('pool.mode=') !== 0; });
        if (v) c.requires.push('pool.mode=' + v);
      }))]),
      el('div', { 'class': 'actions' }, [button('quiet', 'Remove this job', function () {
        D.config.chores = D.config.chores.filter(function (x) { return x !== c; });
        render();
      })])
    ]);
  }

  // A job's fields are only built when it is opened: the list is long.
  function jobRow(c, open) {
    var body = el('div', {});
    var built = false;
    function redraw() {
      body.innerHTML = '';
      body.appendChild(jobFields(c, redraw));
      built = true;
    }
    var row = el('details', { 'class': 'job' + (open ? ' new' : ''), open: open || null }, [
      el('summary', {}, [c.title + ' ', el('span', { text: c.minutes + ' min' })]),
      body
    ]);
    row.addEventListener('toggle', function () { if (row.open && !built) redraw(); });
    if (open) redraw();
    return row;
  }
  var justAdded = null;
  function jobsCard() {
    var nodes = [el('div', { 'class': 'actions' }, [button('quiet', 'Add a job', function () {
      var input;
      justAdded = { id: 'c-' + Date.now().toString(36), title: 'New job', short: 'New job', detail: '', area: 'whole_house', cadence: 'daily', owner: D.config.settings.adult_order[0], minutes: 10, days: ['mon'], grit: false, requires: [], tradeable: true, on_calendar: false };
      D.config.chores.push(justAdded);
      render();
      input = document.querySelector('.job.new input');
      input.focus();
      input.select();
    })])];
    nodes.push(el('p', { 'class': 'hint', text: 'To change the order jobs show in, use Arrange at the top of the board.' }));
    // A new job opens right under the button. It joins its group once saved.
    if (justAdded) nodes.push(jobRow(justAdded, true));
    GROUPS.forEach(function (group) {
      var jobs = D.config.chores.filter(function (c) { return c !== justAdded && group[1](c); });
      if (!jobs.length) return;
      nodes.push(el('h3', { text: group[0] }));
      jobs.forEach(function (c) { nodes.push(jobRow(c, false)); });
    });
    return card('Jobs', nodes);
  }

  function devicesCard() {
    var here = location.protocol + '//' + location.host;
    return card('Screens and calendars', [
      el('p', { text: 'Every screen opens with the family link: ' + here + '/k/ followed by the household key. Add /wall for the fridge, or /me/ and a name below for one person’s own list.' }),
      el('ul', { 'class': 'plain' }, D.config.people.map(function (p) { return el('li', { text: p.name + ': /me/' + p.id }); })),
      el('p', { text: 'Calendar feed for everyone: ' + here + '/cal/ then the key, then /house.ics. One person: the same with their name from the list in place of “house”.' }),
      el('p', {}, [el('a', { href: '/probe', text: 'Check this screen' }), ' · ', el('a', { href: '/probe/results', text: 'See the screen checks' })])
    ]);
  }

  function resetCard() {
    return card('Built-in list', [
      el('p', { text: D.followsFile
        ? 'Nothing in Settings has been changed, so the board follows the built-in chore list and picks up updates to it by itself.'
        : 'Settings have been saved here, so updates to the built-in chore list wait until you reset to it.' }),
      el('div', { 'class': 'actions' }, [button('quiet', 'Reset Settings to the built-in list', function () {
        UI.sheet('Reset Settings?', function (panel, close) {
          panel.appendChild(el('p', { text: 'People, colours, turns, rules and every job go back to the built-in list from the latest update. Check marks, stars, trades and the order you arranged stay as they are.' }));
          panel.appendChild(el('div', { 'class': 'actions' }, [
            button('primary', 'Reset', function () {
              close();
              UI.request('POST', '/api/config/reset', {}, function (error) {
                if (error) { UI.toast(error); return; }
                location.reload();
              });
            }),
            button('quiet', 'Keep my Settings', close)
          ]));
        });
      })])
    ]);
  }

  // ---------- Page ----------

  function save() {
    UI.request('PUT', '/api/config', D.config, function (error) {
      if (error) { UI.toast(error); return; }
      trashDayAtLoad = D.config.settings.trash_day || '';
      D.followsFile = false;
      UI.toast('Saved. Every screen picks it up within half a minute.');
      render();
    });
  }
  function render() {
    var home = (document.cookie.match(/(?:^|; )home=([^;]*)/) || [])[1];
    var nodes = [
      el('nav', { 'class': 'nav' }, [el('a', { href: home ? decodeURIComponent(home) : '/', text: 'Today' }), el('a', { href: '/week', text: 'Week' }), el('a', { href: '/month', text: 'Month' }), el('a', { href: '/print', text: 'Print' }), el('a', { href: '/settings', 'aria-current': 'page', text: 'Settings' })]),
      el('main', { 'class': 'page' }, [el('h1', { text: 'Settings' }), confirmCard(), peopleCard(), rolesCard(), waterCard(), trashCard(), kidsCard(), tradeCard(), rulesCard(), jobsCard(), devicesCard(), resetCard(),
        el('div', { 'class': 'savebar' }, [button('primary', 'Save', save), el('span', { 'class': 'muted', text: 'Nothing changes until you save.' })])])
    ];
    root.innerHTML = '';
    nodes.forEach(function (node) { root.appendChild(node); });
    justAdded = null;
  }
  function locked() {
    root.innerHTML = '';
    root.appendChild(el('main', { 'class': 'page notice' }, [el('h1', { text: 'Settings are for grown-ups' }), button('primary', 'Open Settings', unlock), el('p', {}, [el('a', { href: '/', text: 'Back to today' })])]));
  }
  function unlock() {
    UI.gate('Settings', 'Settings are for grown-ups.', render);
  }

  UI.request('GET', '/api/config', null, function (error, data) {
    if (error) { root.querySelector('.loading').textContent = error; return; }
    D = data;
    trashDayAtLoad = D.config.settings.trash_day || '';
    if (D.config.settings.kids.stars_need_grown_up_ok) { locked(); unlock(); } else render();
  });
}());
