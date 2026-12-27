// The alert encryption and signature, checked against an independent implementation.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { decrypt } from 'http_ece';
import { allowedEndpoint, createKeys, encrypt, fromBase64Url, toBase64Url, vapidHeader } from '../src/push.js';

test('a phone can decrypt what the house encrypts', async () => {
  const phone = crypto.createECDH('prime256v1');
  phone.generateKeys();
  const auth = crypto.randomBytes(16);
  const body = await encrypt({ p256dh: toBase64Url(phone.getPublicKey()), auth: toBase64Url(auth) }, '{"title":"Luka finished: Bed"}');
  const plain = decrypt(Buffer.from(body), { version: 'aes128gcm', privateKey: phone, authSecret: auth });
  assert.equal(plain.toString('utf8'), '{"title":"Luka finished: Bed"}');
});

test('the signature names the push service and verifies with the public key', async () => {
  const keys = await createKeys();
  const header = await vapidHeader(keys, 'https://web.push.apple.com/abc123', 'https://chores.example', Date.UTC(2027, 0, 1));
  const match = /^vapid t=([^.]+)\.([^.]+)\.([^,]+), k=(.+)$/.exec(header);
  assert.ok(match);
  const claims = JSON.parse(Buffer.from(fromBase64Url(match[2])).toString('utf8'));
  assert.deepEqual(claims, { aud: 'https://web.push.apple.com', exp: Date.UTC(2027, 0, 1) / 1000 + 43200, sub: 'https://chores.example' });
  const raw = fromBase64Url(match[4]);
  assert.equal(raw.length, 65);
  const publicKey = crypto.createPublicKey({ key: { kty: 'EC', crv: 'P-256', x: toBase64Url(raw.slice(1, 33)), y: toBase64Url(raw.slice(33)) }, format: 'jwk' });
  const valid = crypto.verify('sha256', Buffer.from(match[1] + '.' + match[2]), { key: publicKey, dsaEncoding: 'ieee-p1363' }, Buffer.from(fromBase64Url(match[3])));
  assert.ok(valid);
});

test('alerts only go to real push services', () => {
  assert.ok(allowedEndpoint('https://web.push.apple.com/QGx'));
  assert.ok(allowedEndpoint('https://fcm.googleapis.com/fcm/send/x'));
  assert.ok(!allowedEndpoint('http://web.push.apple.com/x'));
  assert.ok(!allowedEndpoint('https://example.com/push.apple.com'));
  assert.ok(!allowedEndpoint('not a url'));
});
