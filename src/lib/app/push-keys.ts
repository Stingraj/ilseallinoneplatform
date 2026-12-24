import { createECDH } from 'node:crypto';
import { derive, masterSecret } from '../marketing/tokens.ts';

/**
 * The key pair that signs notifications to the owner's phone. It is worked out from MARKETING_SECRET, so there is nothing
 * extra to set up or to store. When that secret changes the app notices the new public key and signs up again.
 */
export function appPushKeys(): { publicKey: string; privateKey: string } | null {
  if (!masterSecret()) return null;
  for (let attempt = 0; ; attempt++) {
    const secret = derive(`app-push-${attempt}`);
    try {
      const pair = createECDH('prime256v1');
      pair.setPrivateKey(secret); // refuses the one in four billion numbers that are not a valid key
      return { publicKey: pair.getPublicKey().toString('base64url'), privateKey: secret.toString('base64url') };
    } catch { /* the next number */ }
  }
}

/** The push services of the browser makers. The server calls the address a phone gives it, so nothing else is accepted. */
const PUSH_HOSTS = /(^|\.)(googleapis\.com|push\.services\.mozilla\.com|notify\.windows\.com|push\.apple\.com)$/;
export function isPushAddress(address: unknown): address is string {
  try {
    const url = new URL(String(address));
    return url.protocol === 'https:' && !url.port && !url.username && String(address).length <= 1000 && PUSH_HOSTS.test(url.hostname);
  } catch { return false; }
}
