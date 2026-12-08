// What the agent and the workflows can do in this window: ask the local model,
// look into tabs and open an address.

import { bridge } from '../../lib/bridge';
import type { Message } from '../../lib/ai';
import { activeTab, useUI } from '../../store';
import type { AgentTab } from './agent';

const WAIT_MS = 250;
const LOAD_LIMIT_MS = 20_000;

export const askModel = (messages: Message[]) => bridge.aiChat(messages);

export const lookInto = <T,>(pane: string, op: string, args: object = {}) => bridge.agentPage<T>(pane, op, args);

/** Tabs that can be read now. A private tab is offered only while it is the one in front. */
export function readableTabs(): AgentTab[] {
  const s = useUI.getState();
  const front = activeTab(s)?.id;
  return s.tabs
    .filter((t) => /^https?:/.test(t.url) && !t.asleep && !t.suspended && !t.error && (!t.isPrivate || t.id === front))
    .sort((a, b) => Number(b.id === front) - Number(a.id === front))
    .map((t) => ({ id: t.id, title: t.title, url: t.url }));
}

type Loaded = { title: string; url: string; ready: boolean };

/** Wait until the tab's page has loaded, or give up waiting. */
export async function settle(id: string): Promise<Loaded | null> {
  const until = Date.now() + LOAD_LIMIT_MS;
  while (Date.now() < until) {
    await new Promise((done) => setTimeout(done, WAIT_MS));
    const page = await lookInto<Loaded>(id, 'read').catch(() => null);
    if (page?.ready && page.url !== 'about:blank') return page;
  }
  return null;
}

/** Open `url` in a new tab and wait until its page has loaded. */
export async function openAndWait(url: string): Promise<AgentTab> {
  const id = useUI.getState().newTab({ url });
  const page = await settle(id);
  return { id, title: page?.title || url, url };
}
