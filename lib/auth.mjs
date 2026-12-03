// Signed-cookie login (see README: Family portal and demo). The wedding site signs a JWT into a `session` cookie; Vetcher
// verifies it here. signToken() exists for the stand-in login used in testing (DEV_LOGIN=1).
import { createHmac, timingSafeEqual } from 'node:crypto';

const b64url = (s) => Buffer.from(s).toString('base64url');
const hmac = (data, secret) => createHmac('sha256', secret).update(data).digest('base64url');

export function signToken(payload, secret) {
  const head = b64url(JSON.stringify({ alg: 'HS256', typ: 'JWT' }));
  const body = b64url(JSON.stringify(payload));
  return `${head}.${body}.${hmac(`${head}.${body}`, secret)}`;
}

// The token's payload if the signature is right and it hasn't expired, otherwise null.
export function verifyToken(token, secret, now = Date.now() / 1000) {
  const [head, body, sig, extra] = String(token || '').split('.');
  if (!head || !body || !sig || extra !== undefined) return null;
  try {
    if (JSON.parse(Buffer.from(head, 'base64url')).alg !== 'HS256') return null;
    const want = Buffer.from(hmac(`${head}.${body}`, secret)), got = Buffer.from(sig);
    if (want.length !== got.length || !timingSafeEqual(want, got)) return null;
    const payload = JSON.parse(Buffer.from(body, 'base64url'));
    if (typeof payload.exp !== 'number' || payload.exp < now) return null;
    if (!Array.isArray(payload.tags)) payload.tags = [];
    return payload;
  } catch {
    return null;
  }
}

export function readCookie(req, name) {
  for (const part of (req.headers.cookie || '').split(';')) {
    const i = part.indexOf('=');
    if (i > 0 && part.slice(0, i).trim() === name) return decodeURIComponent(part.slice(i + 1).trim());
  }
  return null;
}

// `secure` should only be false for plain-http local testing: Safari refuses to keep a Secure cookie from
// http://localhost (Chrome makes an exception), which would bounce you back to the login forever.
export const sessionCookie = (token, maxAge, secure = true) => `session=${token}; Path=/; Max-Age=${maxAge}; HttpOnly;${secure ? ' Secure;' : ''} SameSite=Lax`;
