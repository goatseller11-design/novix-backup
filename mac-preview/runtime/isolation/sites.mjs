import {getPublicSuffix} from 'tough-cookie';
import {validHostname} from '../security.mjs';

// Host-only cookies are one layer. Use distinct sites as well, so content
// origins cannot issue same-site requests to the account interface.
export function distinctSites(shell,content) {
  if(!validHostname(shell)||!validHostname(content))return false;
  try {
    const a=getPublicSuffix(shell),b=getPublicSuffix(content);
    return Boolean(a&&b&&a!==b);
  }catch{return false}
}
