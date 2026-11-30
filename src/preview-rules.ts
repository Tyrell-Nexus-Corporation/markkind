// A rule changes the toolbar action, never authorizes a read on navigation.
import { hostPattern } from './policy';
export const prefix = 'preview:';
export const allSites = 'all';
// Shared across reader pages and the restartable background. A revocation queued
// during an enable cannot finish its cleanup before the pending storage write.
export function changeRules<T>(change: () => Promise<T>): Promise<T> {
  return navigator.locks.request('markkind-preview-rules', change);
}
export function siteOrigin(value: string): string {
  hostPattern(value); // Reject credentials and non-web schemes before normalizing.
  const url = new URL(value);
  if (url.hostname.includes('*')) throw new Error('Enter one site, not a wildcard');
  return url.origin;
}
export function originsFor(rule: string): string[] { return rule === allSites ? ['http://*/*','https://*/*'] : [hostPattern(rule)]; }
export async function matchingRule(url: string): Promise<string | undefined> {
  const site = siteOrigin(url);
  const stored = await chrome.storage.local.get([prefix + site,prefix + allSites]);
  for (const rule of [site, allSites]) {
    if (stored[prefix + rule] === true && await chrome.permissions.contains({origins:originsFor(rule)})) return rule;
  }
}
// Forget removed authority, so an unrelated future asset grant cannot revive it.
export async function forgetRemoved(removed: string[]): Promise<void> {
  const keys = Object.keys(await chrome.storage.local.get(null)).filter(k => k.startsWith(prefix));
  for (const key of keys) {
    const origins = originsFor(key.slice(prefix.length));
    if (origins.some(p => removed.includes(p)) || !await chrome.permissions.contains({origins})) await chrome.storage.local.remove(key);
  }
}
