// Alerts to the grown-ups' phones, sent as standard Web Push: the message is encrypted for the
// phone (RFC 8291) and signed with this house's own key pair (VAPID, RFC 8292). The key pair is
// made by the Worker the first time it is needed and kept in the database.

const PUSH_HOSTS = ['.push.apple.com', 'fcm.googleapis.com', '.push.services.mozilla.com', '.notify.windows.com'];
const P256 = { name: 'ECDSA', namedCurve: 'P-256' };
const encoder = new TextEncoder();

export function toBase64Url(bytes) {
  let binary = '';
  new Uint8Array(bytes).forEach((byte) => { binary += String.fromCharCode(byte); });
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

export function fromBase64Url(text) {
  const binary = atob(text.replace(/-/g, '+').replace(/_/g, '/'));
  return Uint8Array.from(binary, (char) => char.charCodeAt(0));
}

function join(...parts) {
  const out = new Uint8Array(parts.reduce((n, part) => n + part.length, 0));
  let at = 0;
  parts.forEach((part) => { out.set(part, at); at += part.length; });
  return out;
}

export function allowedEndpoint(endpoint) {
  try {
    const url = new URL(endpoint);
    return url.protocol === 'https:' && PUSH_HOSTS.some((host) => (host[0] === '.' ? url.hostname.endsWith(host) : url.hostname === host));
  } catch (error) {
    return false;
  }
}

export async function createKeys() {
  const pair = await crypto.subtle.generateKey(P256, true, ['sign', 'verify']);
  return {
    publicKey: toBase64Url(await crypto.subtle.exportKey('raw', pair.publicKey)),
    privateJwk: await crypto.subtle.exportKey('jwk', pair.privateKey)
  };
}

export async function vapidHeader(keys, endpoint, subject, now) {
  const part = (value) => toBase64Url(encoder.encode(JSON.stringify(value)));
  const unsigned = part({ typ: 'JWT', alg: 'ES256' }) + '.' + part({ aud: new URL(endpoint).origin, exp: Math.floor(now / 1000) + 12 * 3600, sub: subject });
  const key = await crypto.subtle.importKey('jwk', keys.privateJwk, P256, false, ['sign']);
  const signature = await crypto.subtle.sign({ name: 'ECDSA', hash: 'SHA-256' }, key, encoder.encode(unsigned));
  return 'vapid t=' + unsigned + '.' + toBase64Url(signature) + ', k=' + keys.publicKey;
}

async function hkdf(salt, secret, info, length) {
  const key = await crypto.subtle.importKey('raw', secret, 'HKDF', false, ['deriveBits']);
  return new Uint8Array(await crypto.subtle.deriveBits({ name: 'HKDF', hash: 'SHA-256', salt, info }, key, length * 8));
}

// The aes128gcm body for one subscription: a header naming this message's one-off key, then the text.
export async function encrypt(subscription, text) {
  const phoneKey = fromBase64Url(subscription.p256dh);
  const authSecret = fromBase64Url(subscription.auth);
  const local = await crypto.subtle.generateKey({ name: 'ECDH', namedCurve: 'P-256' }, true, ['deriveBits']);
  const localKey = new Uint8Array(await crypto.subtle.exportKey('raw', local.publicKey));
  const phone = await crypto.subtle.importKey('raw', phoneKey, { name: 'ECDH', namedCurve: 'P-256' }, false, []);
  const shared = new Uint8Array(await crypto.subtle.deriveBits({ name: 'ECDH', public: phone }, local.privateKey, 256));
  const input = await hkdf(authSecret, shared, join(encoder.encode('WebPush: info\0'), phoneKey, localKey), 32);
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const contentKey = await hkdf(salt, input, encoder.encode('Content-Encoding: aes128gcm\0'), 16);
  const nonce = await hkdf(salt, input, encoder.encode('Content-Encoding: nonce\0'), 12);
  const aes = await crypto.subtle.importKey('raw', contentKey, 'AES-GCM', false, ['encrypt']);
  const sealed = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv: nonce }, aes, join(encoder.encode(text), Uint8Array.of(2))));
  return join(salt, Uint8Array.of(0, 0, 16, 0, localKey.length), localKey, sealed);
}

// Sends one alert. Resolves to the push service's status: 404 and 410 mean the phone has gone.
export async function send(subscription, message, keys, subject) {
  const response = await fetch(subscription.endpoint, {
    method: 'POST',
    headers: {
      Authorization: await vapidHeader(keys, subscription.endpoint, subject, Date.now()),
      'Content-Encoding': 'aes128gcm',
      'Content-Type': 'application/octet-stream',
      TTL: '3600',
      Urgency: 'high'
    },
    body: await encrypt(subscription, JSON.stringify(message))
  });
  return response.status;
}
