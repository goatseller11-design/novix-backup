import {validHostname, resolvePublicHost} from '../runtime/security.mjs';
import {relayOptions} from './policy.mjs';

export function publicDestination(host) {
  if (!validHostname(host) || !/[a-z]/i.test(host.split('.').at(-1))) return false;
  const reserved = ['home.arpa', 'onion', 'alt', 'example', 'localdomain'];
  for (const value of [process.env.NOVIX_CONTENT_DOMAIN, process.env.NOVIX_HTTPS_SHELL && new URL(process.env.NOVIX_HTTPS_SHELL).hostname, ...reserved]) {
    if (value && (host === value || host.endsWith('.' + value))) return false;
  }
  return true;
}

// Share only concurrent validated DNS answers. Wisp owns its existing TTL cache.
export function coalesceLookups(resolve) {
  const pending = new Map();
  return host => {
    const key = host.toLowerCase();
    if (pending.has(key)) return pending.get(key);
    if (pending.size >= 256) return resolve(key);
    const lookup = resolve(key).finally(() => pending.delete(key));
    pending.set(key, lookup);
    return lookup;
  };
}

export function browsingOptions() {
  const lookup = process.env.NOVIX_DNS_COALESCE === '1'
    ? coalesceLookups(resolvePublicHost) : resolvePublicHost;
  return {...relayOptions(), hostname_whitelist: null, dns_method: async host => {
    if (!publicDestination(host.toLowerCase())) throw Error('Destination denied');
    return lookup(host);
  }};
}
