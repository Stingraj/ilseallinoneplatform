/** Notifications on this phone. Runs in the browser only. */

export type PushState = 'on' | 'off' | 'blocked' | 'install' | 'none';

const bytes = (key: string) => Uint8Array.from(atob(key.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0));
export const isInstalled = () => window.matchMedia('(display-mode: standalone)').matches || (navigator as { standalone?: boolean }).standalone === true;
export const isApple = () => /iPhone|iPad|iPod/.test(navigator.userAgent) || (/Macintosh/.test(navigator.userAgent) && navigator.maxTouchPoints > 1);

const same = (subscription: PushSubscription, key: string) => {
  const used = subscription.options.applicationServerKey;
  const wanted = bytes(key);
  return Boolean(used) && new Uint8Array(used!).every((b, i) => b === wanted[i]);
};
const register = (subscription: PushSubscription) => {
  const { endpoint, keys } = subscription.toJSON();
  return fetch('/api/app/device', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ endpoint, keys, timezone: Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC' }) });
};

/** Where notifications stand. A phone that already allowed them is signed up again when its time zone or the key changed. */
export async function pushState(key: string | null): Promise<PushState> {
  if (!('serviceWorker' in navigator) || !('PushManager' in window) || !('Notification' in window)) return isApple() && !isInstalled() ? 'install' : 'none';
  if (Notification.permission === 'denied') return 'blocked';
  const subscription = await (await navigator.serviceWorker.getRegistration('/app'))?.pushManager.getSubscription();
  if (!subscription || !key) return 'off';
  if (!same(subscription, key)) { await subscription.unsubscribe(); if (Notification.permission === 'granted') await turnOn(key); }
  else await register(subscription).catch(() => undefined);
  return 'on';
}

/** Has to be called from a tap, because the phone asks for permission here. Throws a message a person can read. */
export async function turnOn(key: string): Promise<void> {
  if ((await Notification.requestPermission()) !== 'granted') throw new Error('Notifications are blocked. Allow them for this app in the settings of your phone.');
  const registration = await navigator.serviceWorker.ready;
  let subscription: PushSubscription;
  try { subscription = await registration.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: bytes(key) }); } catch { throw new Error('This phone could not switch notifications on. Try again when you have a signal.'); }
  const response = await register(subscription).catch(() => null);
  if (!response?.ok) { await subscription.unsubscribe(); throw new Error('The studio could not be reached. Try again when you have a signal.'); }
}

export async function turnOff(): Promise<void> {
  const subscription = await (await navigator.serviceWorker.getRegistration('/app'))?.pushManager.getSubscription();
  if (!subscription) return;
  await fetch('/api/app/device', { method: 'DELETE', body: JSON.stringify({ endpoint: subscription.endpoint }) }).catch(() => undefined);
  await subscription.unsubscribe();
}
