// Trades between the two adults. One asks; nothing moves until the other accepts.

import { nameOf, otherAdult } from './board.js';

function sameJob(a, b) {
  return a.id === b.id && a.slot === b.slot && a.period === b.period;
}

function offerable(column) {
  return column.rows.concat(column.ahead).filter((r) => r.state === 'open' && r.tradeable && !r.asked && !r.from);
}

function moveOf(row, to) {
  return { id: row.id, slot: row.slot, period: row.period, to };
}

function sum(rows) {
  return rows.reduce((n, r) => n + r.credits, 0);
}

// Returns { trade } ready to save, or { error } with a sentence for the person asking.
export function proposeTrade(config, today, monday, request) {
  const adults = config.settings.adult_order;
  if (adults.indexOf(request.asker) < 0) return { error: 'Only a grown-up can ask for a trade.' };
  const asker = request.asker;
  const other = otherAdult(config, asker);
  const mine = today.columns.find((c) => c.id === asker);
  const theirs = today.columns.find((c) => c.id === other);
  const names = { asker: nameOf(config, asker), other: nameOf(config, other) };
  const pick = (column, job) => (job ? offerable(column).find((r) => sameJob(r, job)) : null);
  let moves;
  let owes;
  let note;

  if (request.kind === 'swap' || request.kind === 'handoff') {
    const give = pick(mine, request.give);
    if (!give) return { error: 'That job is done or already in a trade.' };
    if (request.kind === 'swap') {
      const take = pick(theirs, request.take);
      if (!take) return { error: 'The job you asked for is done or already in a trade.' };
      moves = [moveOf(give, other), moveOf(take, asker)];
      owes = give.credits - take.credits;
      note = names.asker + ' gives ' + give.title + ' and takes ' + take.title + ' from ' + names.other;
    } else {
      moves = [moveOf(give, other)];
      owes = give.credits;
      note = names.asker + ' hands off ' + give.title + ' to ' + names.other;
    }
  } else if (request.kind === 'cover') {
    const jobs = offerable(mine).filter((r) => r.section === 'daily' || r.section === 'block');
    if (!jobs.length) return { error: 'There is nothing open today to cover.' };
    moves = jobs.map((r) => moveOf(r, other));
    owes = sum(jobs);
    note = names.other + ' covers ' + names.asker + '’s day (' + jobs.length + (jobs.length === 1 ? ' job)' : ' jobs)');
  } else if (request.kind === 'water') {
    if (asker !== today.water.owner) return { error: 'Only the Water lane’s owner can hand it off.' };
    if (!today.water.jobs.length) return { error: 'There are no open Water jobs left this week.' };
    moves = today.water.jobs.map((job) => ({ id: job.id, slot: job.slot, period: job.period, to: other }));
    owes = today.water.credits;
    note = names.other + ' takes the Water lane for the rest of this week, with the readings';
  } else {
    return { error: 'Unknown kind of trade.' };
  }

  if (request.kind !== 'swap') {
    const balance = today.ledger.balance;
    const already = balance ? (balance.debtor === asker ? balance.credits : -balance.credits) : 0;
    if (already + owes > today.ledger.cap) {
      return { error: 'That would put ' + names.asker + ' ' + (already + owes) + ' credits behind. The limit is ' + today.ledger.cap + '. Take one of ' + names.other + '’s jobs first.' };
    }
  }
  return { trade: { kind: request.kind, asker, other, week: monday, moves, credits: owes, note } };
}

// The ledger line an accepted trade writes, or null when the two sides are even.
export function ledgerEntry(trade) {
  if (trade.credits === 0) return null;
  return trade.credits > 0
    ? { debtor: trade.asker, creditor: trade.other, credits: trade.credits }
    : { debtor: trade.other, creditor: trade.asker, credits: -trade.credits };
}
