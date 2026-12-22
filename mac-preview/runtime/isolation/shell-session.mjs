import {createHmac, randomBytes, timingSafeEqual} from 'node:crypto';

// Bind route ownership to the shell browser. A separate admission policy is
// still needed to control how many anonymous sessions a visitor can acquire.
export function createShellSessions(shellOrigin, now = Date.now) {
  const origin = new URL(shellOrigin);
  const secure = origin.protocol === 'https:';
  if (!secure && (origin.protocol !== 'http:' || origin.hostname !== '127.0.0.1')) {
    throw Error('Shell sessions require HTTPS or the private loopback preview');
  }
  const name = secure ? '__Host-novix_session' : 'novix_trial_' + origin.port;
  const secret = randomBytes(32);
  const lifetime = 86400;
  const sign = payload => createHmac('sha256', secret).update(payload).digest('base64url');

  function owner(cookieHeader = '') {
    const values = cookieHeader.split(';').map(item => item.trim())
      .filter(item => item.startsWith(name + '='));
    if (values.length !== 1) return null;
    const value = values[0].slice(name.length + 1);
    const match = /^([a-f0-9]{48})\.(\d{1,13})\.([a-zA-Z0-9_-]{43})$/.exec(value);
    if (!match || Number(match[2]) <= now()) return null;
    const expected = sign(match[1] + '.' + match[2]);
    return timingSafeEqual(Buffer.from(expected), Buffer.from(match[3])) ? match[1] : null;
  }
  function issue() {
    const payload = randomBytes(24).toString('hex') + '.' + (now() + lifetime * 1000);
    return name + '=' + payload + '.' + sign(payload) + '; Path=/; HttpOnly; SameSite=Strict; Max-Age=' + lifetime +
      (secure ? '; Secure' : '');
  }
  return {issue, owner};
}
