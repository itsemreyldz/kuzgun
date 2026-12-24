// Where a site rule wants an address, seen from a tab or from the space on screen.
import { tx } from '../lib/lang';
import { containerOf, type ContainerId } from '../lib/containers';
import { hostKey } from '../lib/site';
import { fits, ruleFor } from '../lib/siteRules';
import { spaceOf, type SpaceId } from '../lib/spaces';
import { isolationContainer } from '../lib/workspaces';
import type { Tab } from '../lib/types';
import type { UIState } from './types';
import { memo } from './memo';

export interface Place {
  space: SpaceId;
  container: ContainerId | undefined;
}

export const stayKey = (id: string, url: string) => `${id} ${hostKey(url)}`;

/** The place an address belongs in when that is not here; `null` = it may open here. Private tabs never move. */
export function elsewhere(s: Pick<UIState, 'vault' | 'space'>, url: string, tab: Pick<Tab, 'isPrivate' | 'container'> & { id?: string }): Place | null {
  const settings = s.vault?.data.settings;
  if (!settings || tab.isPrivate || s.space === 'ghost') return null;
  const rule = ruleFor(settings.site_rules, url);
  if (!rule || fits(rule, s.space, tab.container || isolationContainer(settings, s.space))) return null;
  if (tab.id && memo.stay.has(stayKey(tab.id, url))) return null;
  // The tab's own account goes along unless the rule names another one.
  return { space: (rule.space || s.space) as SpaceId, container: (rule.container || (rule.space && rule.space !== s.space ? undefined : tab.container) || undefined) as ContainerId | undefined };
}

/** "İş" or "Kişisel hesabı": what a notice calls the place. */
export function placeName(place: Place, from: SpaceId): string {
  const account = containerOf(place.container);
  const space = place.space === from ? '' : spaceOf(place.space).label;
  if (!account) return space || spaceOf(place.space).label;
  return space ? `${space} · ${tx('{0} hesabı', account.label)}` : tx('{0} hesabı', account.label);
}
