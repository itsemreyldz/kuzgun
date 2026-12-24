// Which work space or account container a site opens in. The same rules as core-vault/src/site_rules.rs:
// the shell checks every page load again, so a redirect cannot get around what is decided here.

import { hostKey } from './site';
import type { SiteRule } from './types';

const covers = (rule: SiteRule, host: string) => host === rule.host || (rule.subdomains && host.endsWith(`.${rule.host}`));

/** The rule for an address: the longest host wins, and an exemption stops every wider rule. */
export function ruleFor(rules: readonly SiteRule[] | undefined, url: string): SiteRule | null {
  const host = rules?.length ? hostKey(url) : '';
  if (!host) return null;
  let best: SiteRule | null = null;
  for (const rule of rules!) if (covers(rule, host) && (!best || rule.host.length >= best.host.length)) best = rule;
  return best && !best.exempt ? best : null;
}

/** Whether a page in this space and container is where the rule wants it. */
export const fits = (rule: SiteRule, space: string, container: string): boolean =>
  (!rule.space || rule.space === space) && (!rule.container || rule.container === container);

/** A host as it is stored, from what was typed: a whole address is fine. '' when there is none. */
export function hostFrom(input: string): string {
  const text = input.trim();
  if (!text || /\s/.test(text)) return '';
  const host = hostKey(/^https?:\/\//i.test(text) ? text : `http://${text}`);
  // A single word is a search, not a site, except for this computer.
  return host.includes('.') || host === 'localhost' ? host.replace(/\.+$/, '') : '';
}
