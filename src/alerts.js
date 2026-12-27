// Tells the grown-ups' phones when a boy has tapped a job and is waiting for his star.

import { nameOf } from './board.js';
import { createKeys, send } from './push.js';
import { TOGETHER } from './schedule.js';
import * as store from './store.js';

export async function pushKeys(db) {
  const saved = await store.getValue(db, 'push_keys', null);
  if (saved) return saved;
  const made = await createKeys();
  await store.setValue(db, 'push_keys', made);
  return made;
}

// Sends one message to one phone and forgets the phone if its push service says it has gone.
export async function deliver(db, subscription, message, keys, origin) {
  let status = 0;
  try {
    status = await send(subscription, Object.assign({ url: '/me/' + subscription.person }, message), keys, origin);
  } catch (error) {
    status = 0;
  }
  if (status === 404 || status === 410) await store.dropSubscription(db, subscription.endpoint);
  return status;
}

// One alert per boy. Where a star needs a grown-up's OK it lists everything of his that is
// waiting, and a newer alert replaces the last; where it does not, it names what he just did.
export async function alertGrownUps(db, config, state, tapped, origin) {
  const phones = await store.subscriptions(db);
  if (!phones.length) return;
  const keys = await pushKeys(db);
  const needsOk = config.settings.kids.stars_need_grown_up_ok;
  const slots = tapped.map((item) => item.slot).filter((slot, n, all) => all.indexOf(slot) === n);
  const messages = [];
  slots.forEach((slot) => {
    const column = state.columns.find((c) => c.id === slot);
    const tiles = slot === TOGETHER ? state.together : column ? column.tiles : [];
    const named = tiles.filter((t) => (needsOk ? t.state === 'waiting' : tapped.some((item) => item.slot === slot && item.id === t.id)));
    if (named.length) {
      messages.push({ title: nameOf(config, slot) + (slot === TOGETHER ? ' together finished: ' : ' finished: ') + named.map((t) => t.short).join(', '), body: needsOk ? 'Tap to give the star.' : 'The star is on the board.', tag: 'finished-' + slot });
    }
  });
  await Promise.all(messages.map((message) => Promise.all(phones.map((phone) => deliver(db, phone, message, keys, origin)))));
}
